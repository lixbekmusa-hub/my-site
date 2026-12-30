/**
 * Zero-lag speech & audio engine for NetGuard AI personas (Billy Herrington & Pick-Me-nyashka).
 * - Singleton AudioContext with synchronous gesture unlock (no silent-space utterance stalls)
 * - Hardened window.speechSynthesis: queue reset, GC guard Set, 1500ms watchdog + 1 auto-retry
 * - Instant reaction clip playback (<10ms from decoded AudioBuffer cache)
 * - Cloud Voice API proxy (Gemini HD TTS 20s / Fish Audio & ElevenLabs 4s) with AudioContext-first playback, LRU cache, and per-provider circuit breaker
 * - Full STT release (recognition.abort + MediaStream track stop + 150ms cooldown)
 * - Step-by-step Russian diagnostic trace for self-testing
 */
import {
  getLastMigrationReport,
  type AgentPresetId,
  type AgentVoiceGender,
  type AgentVoiceProvider,
} from './agentConfig';
import { getDecodedReactionBuffer, type ReactionClipSlot } from './reactionClipsDb';

export interface VoiceStatus {
  speaking: boolean;
  engine: 'none' | 'web_speech' | 'cloud' | 'clip' | 'chime';
  phase: 'idle' | 'unlocking' | 'starting' | 'playing' | 'done' | 'blocked' | 'error';
  lastError: string | null;
  lastErrorCode: string | null;
  ruVoiceCount: number;
  selectedVoiceName: string;
  autoplayUnlocked: boolean;
  traceLine: string;
}

export interface CloudTtsStatus {
  geminiConfigured: boolean;
  fishAudioConfigured: boolean;
  elevenlabsConfigured: boolean;
}

export interface SpeakOptions {
  text: string;
  preset?: AgentPresetId;
  gender?: AgentVoiceGender;
  voiceUri?: string;
  pitch?: number;
  rate?: number;
  volume?: number;
  provider?: AgentVoiceProvider;
  cloudVoiceId?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onBlocked?: (replay: () => void, reason: string) => void;
  onError?: (reason: string) => void;
}

export interface RecognitionHandle {
  stop: () => void;
}

const MAX_CHUNK_CHARS = 160;
const WATCHDOG_TIMEOUT_MS = 1500;
const STT_RELEASE_COOLDOWN_MS = 150;

const activeUtterances = new Set<SpeechSynthesisUtterance>();
const statusListeners = new Set<(status: VoiceStatus) => void>();
const voicesListeners = new Set<() => void>();

let sharedAudioCtx: AudioContext | null = null;
let autoplayUnlocked = false;
let currentAudioSource: AudioBufferSourceNode | null = null;
let currentCloudAudio: HTMLAudioElement | null = null;
let currentCloudObjectUrl: string | null = null;
let currentSpeakToken = 0;
let watchdogTimer: number | null = null;
let voicesHookAttached = false;

let activeRecognition: { abort?: () => void; stop?: () => void } | null = null;
let activeMediaStream: MediaStream | null = null;
let lastSttStoppedAt = 0;

type CloudProvider = 'gemini_tts' | 'fish_audio' | 'elevenlabs';

const CLOUD_CACHE_LIMIT = 20;
const GEMINI_TIMEOUT_MS = 20_000;
const EXTERNAL_CLOUD_TIMEOUT_MS = 4_000;
const CLOUD_ERROR_COOLDOWN_MS = 30_000;

const cloudBreakers = new Map<CloudProvider, { openUntil: number; lastError: string }>();
const cloudAudioCache = new Map<string, ArrayBuffer>();

function getCloudCacheKey(provider: CloudProvider, voiceId: string, preset: string, gender: string, text: string): string {
  return `${provider}|${voiceId}|${preset}|${gender}|${text}`;
}

function setCloudCache(key: string, buf: ArrayBuffer): void {
  if (buf.byteLength > 1024 * 1024) return;
  if (cloudAudioCache.size >= CLOUD_CACHE_LIMIT) {
    const oldest = cloudAudioCache.keys().next().value;
    if (oldest !== undefined) cloudAudioCache.delete(oldest);
  }
  cloudAudioCache.set(key, buf.slice(0));
}

function recordCloudFailure(provider: CloudProvider, error: string, cooldownMs = CLOUD_ERROR_COOLDOWN_MS): void {
  cloudBreakers.set(provider, { openUntil: Date.now() + cooldownMs, lastError: error });
}

function clearCloudFailure(provider: CloudProvider): void {
  cloudBreakers.delete(provider);
}

let currentStatus: VoiceStatus = {
  speaking: false,
  engine: 'none',
  phase: 'idle',
  lastError: null,
  lastErrorCode: null,
  ruVoiceCount: 0,
  selectedVoiceName: '—',
  autoplayUnlocked: false,
  traceLine: buildTraceLine('idle', '—'),
};

function buildTraceLine(phaseLabel: string, voiceLabel: string): string {
  const mig = getLastMigrationReport().summary;
  const unlock = autoplayUnlocked ? 'OK' : 'ожидает клика';
  const ruCount = getRussianVoices().length;
  return `[1] Миграция/настройки: ${mig} | [2] Autoplay Unlock: ${unlock} | [3] Найдено RU голосов: ${ruCount} (${voiceLabel}) | [4] ${phaseLabel}`;
}

function updateStatus(patch: Partial<VoiceStatus>, phaseLabel?: string): void {
  const ruCount = getRussianVoices().length;
  const nextVoice = patch.selectedVoiceName ?? currentStatus.selectedVoiceName;
  const nextPhase = phaseLabel ?? currentStatus.phase;
  currentStatus = {
    ...currentStatus,
    ...patch,
    ruVoiceCount: ruCount,
    autoplayUnlocked,
    traceLine: buildTraceLine(nextPhase, nextVoice),
  };
  for (const fn of statusListeners) {
    try {
      fn(currentStatus);
    } catch {
      // Ignore listener errors
    }
  }
}

export function getVoiceStatus(): VoiceStatus {
  return currentStatus;
}

export function subscribeVoiceStatus(listener: (status: VoiceStatus) => void): () => void {
  statusListeners.add(listener);
  listener(currentStatus);
  return () => {
    statusListeners.delete(listener);
  };
}

export function subscribeVoicesChange(listener: () => void): () => void {
  voicesListeners.add(listener);
  ensureVoicesListener();
  return () => {
    voicesListeners.delete(listener);
  };
}

function notifyVoicesChanged(): void {
  updateStatus({});
  for (const fn of voicesListeners) {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  }
}

function ensureVoicesListener(): void {
  if (voicesHookAttached || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  voicesHookAttached = true;
  try {
    window.speechSynthesis.addEventListener('voiceschanged', notifyVoicesChanged);
  } catch {
    window.speechSynthesis.onvoiceschanged = notifyVoicesChanged;
  }
}

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') return sharedAudioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * MUST be called synchronously inside a real user gesture (pointerdown / pointerup / click).
 * Uses a 1-sample silent Web Audio buffer instead of an empty speechSynthesis space utterance.
 */
export function unlockAudioAndSpeech(): boolean {
  let ok = false;
  try {
    const ctx = getSharedAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      src.start(0);
      ok = true;
    }
  } catch {
    // Continue to speechSynthesis resume
  }

  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      ensureVoicesListener();
      window.speechSynthesis.resume();
      ok = true;
    }
  } catch {
    // Ignore
  }

  if (ok) autoplayUnlocked = true;
  updateStatus({ autoplayUnlocked }, ok ? 'звук разблокирован' : 'ожидание жеста');
  return ok;
}

export const unlockSpeechSynthesis = unlockAudioAndSpeech;

export async function playSpeakerTestChime(volume = 0.7): Promise<{ ok: boolean; message: string }> {
  unlockAudioAndSpeech();
  const ctx = getSharedAudioContext();
  if (!ctx) {
    const msg = 'Web Audio API не поддерживается в этом браузере.';
    updateStatus({ phase: 'error', lastError: msg, lastErrorCode: 'NO_WEBAUDIO' }, `ошибка: ${msg}`);
    return { ok: false, message: msg };
  }

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const now = ctx.currentTime;
    const safeVol = Math.max(0.05, Math.min(1, volume)) * 0.25;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.setValueAtTime(783.99, now + 0.14); // G5

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(safeVol, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.38);

    autoplayUnlocked = true;
    updateStatus(
      { engine: 'chime', phase: 'playing', lastError: null, lastErrorCode: null },
      'тест динамиков: сигнал 523→784 Гц проигран',
    );
    window.setTimeout(() => {
      updateStatus({ engine: 'none', phase: 'done' }, 'тест динамиков: ok');
    }, 420);
    return { ok: true, message: 'Сигнал проигран через Web Audio (динамики работают).' };
  } catch (err: unknown) {
    const msg =
      err instanceof Error && err.name === 'NotAllowedError'
        ? 'Браузер заблокировал звук (NotAllowedError). Нажмите кнопку ещё раз.'
        : `Не удалось проиграть тестовый сигнал: ${err instanceof Error ? err.message : 'ошибка'}`;
    updateStatus({ phase: 'blocked', lastError: msg, lastErrorCode: 'CHIME_FAILED' }, msg);
    return { ok: false, message: msg };
  }
}

export function getRussianVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  ensureVoicesListener();
  const all = window.speechSynthesis.getVoices() || [];
  return all.filter((v) => /^ru\b/i.test(v.lang) || /russian|русск/i.test(v.name));
}

export function refreshVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve([]);
      return;
    }
    ensureVoicesListener();
    const immediate = getRussianVoices();
    if (immediate.length > 0) {
      notifyVoicesChanged();
      resolve(immediate);
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener('voiceschanged', finish);
      notifyVoicesChanged();
      resolve(getRussianVoices());
    };
    window.speechSynthesis.addEventListener('voiceschanged', finish);
    window.setTimeout(finish, 800);
  });
}

function pickVoice(
  voiceUri: string | undefined,
  gender: AgentVoiceGender,
): SpeechSynthesisVoice | null {
  const ru = getRussianVoices();
  const pool =
    ru.length > 0
      ? ru
      : typeof window !== 'undefined' && 'speechSynthesis' in window
        ? window.speechSynthesis.getVoices()
        : [];
  if (pool.length === 0) return null;

  if (voiceUri) {
    const exact = pool.find((v) => v.voiceURI === voiceUri);
    if (exact) return exact;
  }

  const maleRe = /dmitry|pavel|yuri|maxim|sergey|ivan|boris|oleg|male|муж/i;
  const femaleRe = /svetlana|irina|elena|anna|dariya|milena|katya|female|жен/i;
  const naturalRe = /natural|neural|online|microsoft|google/i;

  const preferred = pool.filter((v) => (gender === 'male' ? maleRe.test(v.name) : femaleRe.test(v.name)));
  const candidates = preferred.length > 0 ? preferred : pool;
  const best = candidates.find((v) => naturalRe.test(v.name));
  return best ?? candidates[0] ?? null;
}

function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[jp:\s*[^\]]*\]/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_#~>|\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function chunkText(text: string): string[] {
  if (text.length <= MAX_CHUNK_CHARS) return [text];
  const sentences = text.match(/[^.!?…]+[.!?…]*/g) ?? [text];
  const chunks: string[] = [];
  let current = '';
  for (const rawSentence of sentences) {
    const s = rawSentence.trim();
    if (!s) continue;
    if (s.length > MAX_CHUNK_CHARS) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = s.split(' ');
      let part = '';
      for (const w of words) {
        if ((part + ' ' + w).trim().length > MAX_CHUNK_CHARS) {
          if (part) chunks.push(part);
          part = w;
        } else {
          part = (part + ' ' + w).trim();
        }
      }
      if (part) chunks.push(part);
      continue;
    }
    if ((current + ' ' + s).trim().length > MAX_CHUNK_CHARS) {
      if (current) chunks.push(current);
      current = s;
    } else {
      current = (current + ' ' + s).trim();
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function clearWatchdog(): void {
  if (watchdogTimer !== null) {
    window.clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
}

export function stopSpeaking(): void {
  currentSpeakToken += 1;
  clearWatchdog();

  try {
    if (currentAudioSource) {
      currentAudioSource.onended = null;
      currentAudioSource.stop();
      currentAudioSource.disconnect();
      currentAudioSource = null;
    }
  } catch {
    currentAudioSource = null;
  }

  try {
    if (currentCloudAudio) {
      currentCloudAudio.pause();
      currentCloudAudio.src = '';
      currentCloudAudio = null;
    }
    if (currentCloudObjectUrl) {
      URL.revokeObjectURL(currentCloudObjectUrl);
      currentCloudObjectUrl = null;
    }
  } catch {
    currentCloudAudio = null;
  }

  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore
  }
  activeUtterances.clear();
  updateStatus({ speaking: false, engine: 'none', phase: 'idle' }, 'остановлено');
}

export function isSpeaking(): boolean {
  return currentStatus.speaking;
}

export async function playReactionClip(
  preset: AgentPresetId,
  slot: ReactionClipSlot,
  volume = 0.85,
): Promise<boolean> {
  const ctx = getSharedAudioContext();
  if (!ctx) return false;
  try {
    await releaseMicrophoneAndWait();
    const buf = await getDecodedReactionBuffer(preset, slot, ctx);
    if (!buf) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (currentAudioSource) {
      try {
        currentAudioSource.stop();
        currentAudioSource.disconnect();
      } catch {
        // Ignore
      }
      currentAudioSource = null;
    }
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.05, Math.min(1, volume));
    src.buffer = buf;
    src.connect(gain);
    gain.connect(ctx.destination);
    currentAudioSource = src;
    src.onended = () => {
      if (currentAudioSource === src) currentAudioSource = null;
      if (!currentStatus.speaking) {
        updateStatus({ engine: 'none', phase: 'done' }, 'реакция проиграна');
      }
    };
    src.start(0);
    autoplayUnlocked = true;
    updateStatus({ engine: 'clip', phase: 'playing', lastError: null }, `реакция ${slot} (<10мс)`);
    return true;
  } catch {
    return false;
  }
}

export async function fetchCloudTtsStatus(): Promise<CloudTtsStatus> {
  try {
    const res = await fetch('/api/agent/tts/status', { cache: 'no-store' });
    if (!res.ok) return { geminiConfigured: false, fishAudioConfigured: false, elevenlabsConfigured: false };
    const data = (await res.json()) as Partial<CloudTtsStatus>;
    return {
      geminiConfigured: Boolean(data.geminiConfigured),
      fishAudioConfigured: Boolean(data.fishAudioConfigured),
      elevenlabsConfigured: Boolean(data.elevenlabsConfigured),
    };
  } catch {
    return { geminiConfigured: false, fishAudioConfigured: false, elevenlabsConfigured: false };
  }
}

async function playAudioBufferViaContext(
  rawBytes: ArrayBuffer,
  provider: CloudProvider,
  volume: number,
  token: number,
  opts: SpeakOptions,
): Promise<boolean> {
  const ctx = getSharedAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const decoded = await ctx.decodeAudioData(rawBytes.slice(0));
    if (token !== currentSpeakToken) return true;
    if (currentAudioSource) {
      try {
        currentAudioSource.onended = null;
        currentAudioSource.stop();
        currentAudioSource.disconnect();
      } catch {
        // Ignore
      }
      currentAudioSource = null;
    }
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.05, Math.min(1, volume));
    src.buffer = decoded;
    src.connect(gain);
    gain.connect(ctx.destination);
    currentAudioSource = src;
    src.onended = () => {
      if (currentAudioSource === src) currentAudioSource = null;
      if (token !== currentSpeakToken) return;
      updateStatus({ speaking: false, engine: 'none', phase: 'done' }, `onend (${provider})`);
      opts.onEnd?.();
    };
    autoplayUnlocked = true;
    updateStatus(
      {
        speaking: true,
        engine: 'cloud',
        phase: 'playing',
        lastError: null,
        lastErrorCode: null,
        selectedVoiceName: provider === 'gemini_tts' ? 'Gemini HD TTS' : provider,
      },
      `onstart (${provider}, AudioContext)`,
    );
    src.start(0);
    opts.onStart?.();
    return true;
  } catch {
    return false;
  }
}

async function playAudioBytes(
  rawBytes: ArrayBuffer,
  mimeType: string,
  provider: CloudProvider,
  volume: number,
  token: number,
  opts: SpeakOptions,
  replay: () => void,
): Promise<{ played: boolean; blocked: boolean; error: string | null }> {
  // Primary path: unlocked singleton AudioContext (reliable in Firefox/Zen/Safari/mobile after async fetch!)
  const playedViaCtx = await playAudioBufferViaContext(rawBytes, provider, volume, token, opts);
  if (playedViaCtx) {
    return { played: true, blocked: false, error: null };
  }
  if (token !== currentSpeakToken) return { played: true, blocked: false, error: null };

  // Fallback path: HTMLAudioElement
  const blob = new Blob([rawBytes], { type: mimeType.startsWith('audio/') ? mimeType : 'audio/wav' });
  const url = URL.createObjectURL(blob);
  currentCloudObjectUrl = url;
  const audio = new Audio(url);
  audio.volume = Math.max(0.05, Math.min(1, volume));
  currentCloudAudio = audio;

  audio.onplay = () => {
    if (token !== currentSpeakToken) return;
    autoplayUnlocked = true;
    updateStatus(
      { speaking: true, engine: 'cloud', phase: 'playing', lastError: null, lastErrorCode: null, selectedVoiceName: provider },
      `onstart (${provider})`,
    );
    opts.onStart?.();
  };
  audio.onended = () => {
    if (currentCloudObjectUrl === url) {
      URL.revokeObjectURL(url);
      currentCloudObjectUrl = null;
    }
    if (currentCloudAudio === audio) currentCloudAudio = null;
    if (token !== currentSpeakToken) return;
    updateStatus({ speaking: false, engine: 'none', phase: 'done' }, `onend (${provider})`);
    opts.onEnd?.();
  };
  audio.onerror = () => {
    if (currentCloudObjectUrl === url) {
      URL.revokeObjectURL(url);
      currentCloudObjectUrl = null;
    }
    if (currentCloudAudio === audio) currentCloudAudio = null;
  };

  try {
    await audio.play();
    return { played: true, blocked: false, error: null };
  } catch (playErr: unknown) {
    const isBlocked = playErr instanceof Error && playErr.name === 'NotAllowedError';
    if (currentCloudObjectUrl === url) {
      URL.revokeObjectURL(url);
      currentCloudObjectUrl = null;
    }
    currentCloudAudio = null;
    if (isBlocked) {
      const msg = 'Браузер заблокировал автовоспроизведение (NotAllowedError). Нажмите кнопку воспроизведения.';
      updateStatus({ speaking: false, engine: 'none', phase: 'blocked', lastError: msg, lastErrorCode: 'NotAllowedError' }, msg);
      opts.onBlocked?.(replay, msg);
      return { played: false, blocked: true, error: msg };
    }
    return { played: false, blocked: false, error: playErr instanceof Error ? playErr.message : 'ошибка play()' };
  }
}

async function tryCloudTts(
  provider: CloudProvider,
  voiceId: string,
  text: string,
  volume: number,
  token: number,
  opts: SpeakOptions,
  replay: () => void,
  bypassBreaker = false,
): Promise<{ played: boolean; blocked: boolean; error: string | null }> {
  const cacheKey = getCloudCacheKey(provider, voiceId, opts.preset ?? '', opts.gender ?? '', text);
  const cachedBytes = cloudAudioCache.get(cacheKey);
  if (cachedBytes) {
    const res = await playAudioBytes(
      cachedBytes,
      provider === 'gemini_tts' ? 'audio/wav' : 'audio/mpeg',
      provider,
      volume,
      token,
      opts,
      replay,
    );
    if (res.played || res.blocked) return res;
  }

  const breaker = cloudBreakers.get(provider);
  if (!bypassBreaker && breaker && Date.now() < breaker.openUntil) {
    return { played: false, blocked: false, error: breaker.lastError || `${provider} временно на паузе` };
  }

  const controller = new AbortController();
  const timeoutMs = provider === 'gemini_tts' ? GEMINI_TIMEOUT_MS : EXTERNAL_CLOUD_TIMEOUT_MS;
  const timeoutSec = Math.round(timeoutMs / 1000);
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  updateStatus(
    {
      speaking: true,
      engine: 'cloud',
      phase: 'starting',
      lastError: null,
      lastErrorCode: null,
      selectedVoiceName: provider === 'gemini_tts' ? 'Gemini HD TTS' : provider,
    },
    provider === 'gemini_tts' ? 'запрос Gemini HD TTS…' : `запрос ${provider}…`,
  );

  try {
    const res = await fetch('/api/agent/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        provider === 'gemini_tts'
          ? { provider, text, preset: opts.preset, gender: opts.gender }
          : { provider, voiceId, text },
      ),
      signal: controller.signal,
    });

    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const j = (await res.json()) as { error?: string };
        if (j.error) msg = j.error;
      } catch {
        // Ignore non-JSON error
      }
      recordCloudFailure(provider, msg, res.status === 503 ? 15_000 : CLOUD_ERROR_COOLDOWN_MS);
      return { played: false, blocked: false, error: msg };
    }

    const mimeType = res.headers.get('content-type') || (provider === 'gemini_tts' ? 'audio/wav' : 'audio/mpeg');
    const rawBytes = await res.arrayBuffer();
    if (token !== currentSpeakToken) return { played: true, blocked: false, error: null };
    if (rawBytes.byteLength === 0) {
      recordCloudFailure(provider, 'пустое аудио');
      return { played: false, blocked: false, error: 'пустое аудио' };
    }

    clearCloudFailure(provider);
    setCloudCache(cacheKey, rawBytes);
    return playAudioBytes(rawBytes, mimeType, provider, volume, token, opts, replay);
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const msg = isAbort
      ? `Таймаут облачного голоса (${timeoutSec}с)`
      : `Сетевая ошибка облачного голоса (${provider})`;
    recordCloudFailure(provider, msg, isAbort ? 10_000 : CLOUD_ERROR_COOLDOWN_MS);
    return { played: false, blocked: false, error: msg };
  } finally {
    window.clearTimeout(timer);
  }
}

function speakWithWebSpeech(
  cleanText: string,
  opts: SpeakOptions,
  token: number,
  replay: () => void,
  attempt: 1 | 2,
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    const msg = 'Браузер не поддерживает Web Speech API (speechSynthesis).';
    updateStatus({ speaking: false, engine: 'none', phase: 'error', lastError: msg, lastErrorCode: 'NO_TTS' }, msg);
    opts.onError?.(msg);
    opts.onEnd?.();
    return;
  }

  const synth = window.speechSynthesis;
  const gender: AgentVoiceGender = opts.gender ?? 'female';
  const voice = pickVoice(opts.voiceUri, gender);
  const voiceLabel = voice ? `${voice.name} (${voice.lang})` : 'системный голос по умолчанию';
  const chunks = chunkText(cleanText);
  const pitch = Math.max(0.7, Math.min(1.3, opts.pitch ?? 1));
  const rate = Math.max(0.8, Math.min(1.3, opts.rate ?? 1));
  const volume = Math.max(0.05, Math.min(1, opts.volume ?? 1));

  // Hard reset stuck queue before queuing fresh speech
  try {
    synth.cancel();
  } catch {
    // Ignore
  }
  activeUtterances.clear();

  updateStatus(
    {
      speaking: true,
      engine: 'web_speech',
      phase: 'starting',
      lastError: null,
      lastErrorCode: null,
      selectedVoiceName: voiceLabel,
    },
    attempt === 1 ? 'ожидание onstart…' : 'повтор #2: ожидание onstart…',
  );

  window.setTimeout(() => {
    if (token !== currentSpeakToken) return;
    try {
      synth.resume();
    } catch {
      // Ignore
    }

    let chunkIdx = 0;
    let startedAny = false;

    const speakNext = () => {
      if (token !== currentSpeakToken) return;
      if (chunkIdx >= chunks.length) {
        clearWatchdog();
        activeUtterances.clear();
        updateStatus({ speaking: false, engine: 'none', phase: 'done' }, 'onstart → onend OK');
        opts.onEnd?.();
        return;
      }

      const utt = new SpeechSynthesisUtterance(chunks[chunkIdx]);
      utt.lang = voice?.lang || 'ru-RU';
      if (voice) utt.voice = voice;
      utt.pitch = pitch;
      utt.rate = rate;
      utt.volume = volume;
      activeUtterances.add(utt);

      if (chunkIdx === 0) {
        clearWatchdog();
        watchdogTimer = window.setTimeout(() => {
          if (token !== currentSpeakToken || startedAny) return;
          try {
            synth.cancel();
          } catch {
            // Ignore
          }
          activeUtterances.clear();
          if (attempt === 1) {
            speakWithWebSpeech(cleanText, opts, token, replay, 2);
            return;
          }
          const ruCount = getRussianVoices().length;
          const hint =
            ruCount === 0
              ? 'В системе нет RU-голоса и очередь TTS не запустилась (TTS_STUCK_OR_BLOCKED). Установите русский пакет речи в ОС или откройте в Chrome/Edge.'
              : 'Голосовой движок не стартовал за 1.5с (TTS_STUCK_OR_BLOCKED). Нажмите воспроизведение вручную или проверьте звук вкладки.';
          updateStatus(
            { speaking: false, engine: 'none', phase: 'blocked', lastError: hint, lastErrorCode: 'TTS_STUCK_OR_BLOCKED' },
            'TTS_STUCK_OR_BLOCKED (1500мс)',
          );
          opts.onBlocked?.(replay, hint);
          opts.onError?.(hint);
          opts.onEnd?.();
        }, WATCHDOG_TIMEOUT_MS);
      }

      utt.onstart = () => {
        if (token !== currentSpeakToken) return;
        startedAny = true;
        clearWatchdog();
        autoplayUnlocked = true;
        updateStatus(
          { speaking: true, engine: 'web_speech', phase: 'playing', lastError: null, lastErrorCode: null },
          `onstart (${chunkIdx + 1}/${chunks.length})`,
        );
        if (chunkIdx === 0) opts.onStart?.();
      };

      utt.onend = () => {
        activeUtterances.delete(utt);
        if (token !== currentSpeakToken) return;
        chunkIdx += 1;
        speakNext();
      };

      utt.onerror = (ev) => {
        activeUtterances.delete(utt);
        clearWatchdog();
        if (token !== currentSpeakToken) return;
        const code = ev.error || 'unknown';
        if (code === 'canceled' || code === 'interrupted') {
          updateStatus({ speaking: false, engine: 'none', phase: 'idle' }, `прервано (${code})`);
          return;
        }
        if (code === 'not-allowed') {
          const msg = 'Браузер заблокировал озвучку (not-allowed). Нажмите кнопку воспроизведения.';
          updateStatus({ speaking: false, engine: 'none', phase: 'blocked', lastError: msg, lastErrorCode: code }, msg);
          opts.onBlocked?.(replay, msg);
          opts.onError?.(msg);
          opts.onEnd?.();
          return;
        }
        const msg = `Ошибка синтеза речи: ${code}`;
        updateStatus({ speaking: false, engine: 'none', phase: 'error', lastError: msg, lastErrorCode: code }, msg);
        opts.onError?.(msg);
        opts.onEnd?.();
      };

      try {
        synth.speak(utt);
      } catch (err: unknown) {
        clearWatchdog();
        activeUtterances.delete(utt);
        const msg = `Не удалось запустить speechSynthesis: ${err instanceof Error ? err.message : 'ошибка'}`;
        updateStatus({ speaking: false, engine: 'none', phase: 'error', lastError: msg, lastErrorCode: 'SPEAK_THROW' }, msg);
        opts.onError?.(msg);
        opts.onEnd?.();
      }
    };

    speakNext();
  }, 75);
}

export async function speakText(opts: SpeakOptions): Promise<void> {
  const cleanText = cleanTextForSpeech(opts.text);
  if (!cleanText) {
    opts.onEnd?.();
    return;
  }

  stopSpeaking();
  const token = currentSpeakToken;
  const replay = () => {
    unlockAudioAndSpeech();
    void speakText(opts);
  };

  await releaseMicrophoneAndWait();
  if (token !== currentSpeakToken) return;

  const provider: AgentVoiceProvider = opts.provider ?? 'hybrid';
  const cloudVoiceId = (opts.cloudVoiceId ?? '').trim();
  const volume = opts.volume ?? 1;

  if (provider === 'gemini_tts') {
    const geminiRes = await tryCloudTts('gemini_tts', '', cleanText, volume, token, opts, replay, true);
    if (geminiRes.played || geminiRes.blocked || token !== currentSpeakToken) return;
    if (getRussianVoices().length === 0) {
      const msg = geminiRes.error || 'Gemini HD TTS недоступен, а RU-голосов в браузере нет.';
      updateStatus({ speaking: false, engine: 'none', phase: 'error', lastError: msg, lastErrorCode: 'GEMINI_TTS_FAILED' }, msg);
      opts.onError?.(msg);
      opts.onEnd?.();
      return;
    }
    updateStatus({ lastError: `${geminiRes.error ?? 'ошибка'} → браузер` }, 'fallback → Web Speech');
  } else if (cloudVoiceId && (provider === 'fish_audio' || provider === 'elevenlabs' || provider === 'hybrid')) {
    const cloudProvider: 'fish_audio' | 'elevenlabs' =
      provider === 'elevenlabs' ? 'elevenlabs' : 'fish_audio';
    const cloudRes = await tryCloudTts(
      cloudProvider,
      cloudVoiceId,
      cleanText,
      volume,
      token,
      opts,
      replay,
      provider !== 'hybrid',
    );
    if (cloudRes.played || cloudRes.blocked || token !== currentSpeakToken) return;
    if (provider !== 'hybrid' && cloudRes.error) {
      updateStatus({ lastError: `${cloudRes.error} → переключение на браузерный голос` }, 'fallback → Web Speech');
    }
  } else if (provider === 'hybrid' && getRussianVoices().length === 0) {
    // No OS RU voices (e.g. Firefox in preview iframe or Linux without speech-dispatcher) -> auto Gemini HD TTS
    const geminiRes = await tryCloudTts('gemini_tts', '', cleanText, volume, token, opts, replay);
    if (geminiRes.played || geminiRes.blocked || token !== currentSpeakToken) return;
    const inIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();
    const msg = inIframe
      ? `${geminiRes.error || 'Серверный голос недоступен'}. Встроенный предпросмотр (iframe) ограничивает голоса Firefox — откройте сайт в отдельной вкладке или подключите GEMINI_API_KEY.`
      : `${geminiRes.error || 'Серверный голос недоступен'}. RU-голосов в браузере нет — проверьте GEMINI_API_KEY или установите speech-dispatcher.`;
    updateStatus({ speaking: false, engine: 'none', phase: 'error', lastError: msg, lastErrorCode: 'NO_VOICE_AVAILABLE' }, msg);
    opts.onError?.(msg);
    opts.onEnd?.();
    return;
  }

  speakWithWebSpeech(cleanText, opts, token, replay, 1);
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

async function releaseMicrophoneAndWait(): Promise<void> {
  const hadActive = Boolean(activeRecognition || activeMediaStream);
  try {
    activeRecognition?.abort?.();
  } catch {
    // Ignore
  }
  activeRecognition = null;

  if (activeMediaStream) {
    try {
      for (const track of activeMediaStream.getTracks()) {
        track.stop();
      }
    } catch {
      // Ignore
    }
    activeMediaStream = null;
  }

  if (hadActive) {
    lastSttStoppedAt = Date.now();
  }

  const elapsed = Date.now() - lastSttStoppedAt;
  if (lastSttStoppedAt > 0 && elapsed < STT_RELEASE_COOLDOWN_MS) {
    await new Promise<void>((r) => window.setTimeout(r, STT_RELEASE_COOLDOWN_MS - elapsed));
  }
}

export function startListening(callbacks: {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError?: (reason: string) => void;
  onEnd?: () => void;
}): RecognitionHandle | null {
  if (!isSpeechRecognitionSupported()) {
    callbacks.onError?.('Распознавание речи не поддерживается в этом браузере.');
    return null;
  }
  stopSpeaking();
  const w = window as unknown as {
    SpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    };
    webkitSpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    };
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;

  const rec = new Ctor();
  rec.lang = 'ru-RU';
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  activeRecognition = rec;

  rec.onresult = (event) => {
    let combined = '';
    let isFinal = false;
    for (let i = 0; i < event.results.length; i += 1) {
      const res = event.results[i];
      combined += res[0]?.transcript ?? '';
      if (res.isFinal) isFinal = true;
    }
    callbacks.onTranscript(combined.trim(), isFinal);
  };

  rec.onerror = (ev) => {
    if (ev.error === 'aborted' || ev.error === 'no-speech') return;
    callbacks.onError?.(
      ev.error === 'not-allowed'
        ? 'Доступ к микрофону запрещён браузером.'
        : `Ошибка микрофона: ${ev.error || 'неизвестно'}`,
    );
  };

  rec.onend = () => {
    if (activeRecognition === rec) {
      activeRecognition = null;
      lastSttStoppedAt = Date.now();
    }
    if (activeMediaStream) {
      for (const track of activeMediaStream.getTracks()) {
        track.stop();
      }
      activeMediaStream = null;
    }
    callbacks.onEnd?.();
  };

  try {
    rec.start();
  } catch (err: unknown) {
    activeRecognition = null;
    callbacks.onError?.(err instanceof Error ? err.message : 'Не удалось запустить микрофон.');
    return null;
  }

  return {
    stop: () => {
      try {
        rec.abort();
      } catch {
        // Ignore
      }
      if (activeRecognition === rec) {
        activeRecognition = null;
        lastSttStoppedAt = Date.now();
      }
    },
  };
}

export function cleanupLegacyVoiceCaches(): void {
  if (typeof window === 'undefined') return;
  const legacyDbs = ['netguard_voice_packs', 'netguard_ref_voice_v1'];
  for (const name of legacyDbs) {
    try {
      if (typeof indexedDB !== 'undefined') {
        indexedDB.deleteDatabase(name);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
  try {
    const storage = navigator.storage as { getDirectory?: () => Promise<FileSystemDirectoryHandle> } | undefined;
    if (storage?.getDirectory) {
      void storage
        .getDirectory()
        .then(async (root) => {
          for (const dir of ['netguard_voice_packs', 'voice_packs', 'ref_voices']) {
            try {
              await root.removeEntry(dir, { recursive: true });
            } catch {
              // Entry didn't exist
            }
          }
        })
        .catch(() => {});
    }
  } catch {
    // Ignore OPFS unsupported
  }
}
