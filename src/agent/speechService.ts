/**
 * Zero-Lag Hybrid Audio & Speech Service for NetGuard AI Companion:
 * - Singleton global AudioContext with synchronous gesture unlock (audioCtx.resume + 1-sample silent buffer)
 * - Speaker self-test chime (playSpeakerTestChime) independent of SpeechSynthesis
 * - Instant <10ms local reaction clips (IndexedDB AudioBuffer cache)
 * - Hardened window.speechSynthesis with:
 *   - stuck queue reset (cancel + 75ms delay + resume + speak)
 *   - Chrome GC protection (module-level Set)
 *   - 1500ms onstart watchdog detector with 1 automatic retry + explicit error diagnostics
 *   - full STT release (recognition.abort() + MediaStream tracks + 150ms cooldown)
 *   - safe fallback when getVoices() returns []
 * - Optional cloud TTS (Fish Audio / ElevenLabs) via /api/agent/tts with 2.5s timeout + 2-min Circuit Breaker
 * - Full step-by-step live trace for Settings diagnostics
 */
import {
  getLastMigrationReport,
  type AgentPresetId,
  type AgentVoiceGender,
  type AgentVoiceProvider,
} from './agentConfig';
import {
  getCachedAudioBuffer,
  loadReactionClipBlob,
  setCachedAudioBuffer,
  type ReactionClipSlot,
} from './reactionClipsDb';

const MAX_CHUNK_LEN = 160;
const MIC_COOLDOWN_MS = 150;
const CANCEL_DELAY_MS = 75;
const WATCHDOG_MS = 1500;
const CLOUD_TIMEOUT_MS = 2500;
const CIRCUIT_BREAKER_TTL_MS = 120_000;
const RU_LANG_RE = /^ru([-_]|$)/i;

const MALE_HINTS = [
  'male', 'aleksandr', 'alexander', 'dmitry', 'dmitri', 'pavel', 'maxim', 'maksim',
  'yuri', 'yury', 'yuriy', 'boris', 'mikhail', 'sergey', 'sergei', 'ivan', 'artem',
  'artyom', 'nikolay', 'igor', 'vladimir', 'zahar', 'zakhar', 'ermil', 'filipp',
  'anton', 'mark', 'oleg', 'denis', 'viktor', 'victor', 'roman', 'andrey', 'andrei',
  'evgeny', 'georgy', 'kirill',
  'дмитрий', 'павел', 'александр', 'максим', 'юрий', 'борис', 'сергей', 'михаил',
  'иван', 'артём', 'артем', 'владимир', 'захар', 'антон', 'олег', 'денис', 'виктор',
  'роман', 'андрей', 'кирилл', 'муж',
];

const FEMALE_HINTS = [
  'female', 'svetlana', 'irina', 'milena', 'katya', 'ekaterina', 'anna', 'elena',
  'natalia', 'natalya', 'daria', 'darya', 'dariya', 'olga', 'marina', 'maria', 'alina',
  'yulia', 'julia', 'veronika', 'anastasia', 'tatiana', 'tatyana', 'oksana', 'lada',
  'polina', 'sofia', 'sofya', 'alice', 'alisa', 'zoya', 'valentina', 'galina',
  'светлана', 'ирина', 'милена', 'катя', 'екатерина', 'анна', 'елена', 'наталья',
  'дарья', 'ольга', 'марина', 'мария', 'алина', 'юлия', 'вероника', 'анастасия',
  'татьяна', 'оксана', 'лада', 'полина', 'софия', 'алиса', 'жен',
];

// ---------- Singleton AudioContext & Global State ----------

let sharedAudioCtx: AudioContext | null = null;
let autoplayUnlocked = false;
let lastUnlockError: string | null = null;

const activeUtterances = new Set<SpeechSynthesisUtterance>();
let pendingTimers: number[] = [];
let watchdogTimer: number | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;
let activeCloudAbort: AbortController | null = null;
let speechGen = 0;
let lastMicReleaseAt = 0;
let activeRecognitionCtrl: SttController | null = null;
let activeMediaStream: MediaStream | null = null;

// Circuit Breakers (2-minute TTL) for optional cloud providers
const cloudBreakers = new Map<string, { trippedAt: number; reason: string }>();

function getCloudBreakerStatus(provider: 'fish_audio' | 'elevenlabs'): {
  tripped: boolean;
  reason: string;
  remainingSec: number;
} {
  const rec = cloudBreakers.get(provider);
  if (!rec) return { tripped: false, reason: '', remainingSec: 0 };
  const elapsed = Date.now() - rec.trippedAt;
  if (elapsed >= CIRCUIT_BREAKER_TTL_MS) {
    cloudBreakers.delete(provider);
    return { tripped: false, reason: '', remainingSec: 0 };
  }
  return {
    tripped: true,
    reason: rec.reason,
    remainingSec: Math.ceil((CIRCUIT_BREAKER_TTL_MS - elapsed) / 1000),
  };
}

function tripCloudBreaker(provider: 'fish_audio' | 'elevenlabs', reason: string): void {
  cloudBreakers.set(provider, { trippedAt: Date.now(), reason });
}

export function resetCloudCircuitBreakers(): void {
  cloudBreakers.clear();
}

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch (err: unknown) {
      lastUnlockError = err instanceof Error ? err.message : 'AudioContext error';
      return null;
    }
  }
  return sharedAudioCtx;
}

// ---------- Legacy Cache Cleanup ----------

const LEGACY_VOICE_DBS = ['netguard_voice_packs', 'netguard_ref_voice_v1'];
const LEGACY_OPFS_DIR = 'netguard_voice_packs';
let cleanupStarted = false;

export function cleanupLegacyVoiceCaches(): void {
  if (cleanupStarted || typeof window === 'undefined') return;
  cleanupStarted = true;

  if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
    for (const dbName of LEGACY_VOICE_DBS) {
      try {
        indexedDB.deleteDatabase(dbName);
      } catch {
        // Ignore restricted storage contexts
      }
    }
  }

  try {
    const storage = navigator.storage as (StorageManager & {
      getDirectory?: () => Promise<FileSystemDirectoryHandle>;
    }) | undefined;
    if (storage && typeof storage.getDirectory === 'function') {
      void storage
        .getDirectory()
        .then((root) => root.removeEntry(LEGACY_OPFS_DIR, { recursive: true }))
        .catch(() => {
          // Directory does not exist
        });
    }
  } catch {
    // Ignore OPFS errors
  }
}

// ---------- Live Step-by-Step Voice Diagnostics ----------

export type VoiceStatusState = 'idle' | 'speaking' | 'blocked' | 'error';

export interface VoiceStatus {
  state: VoiceStatusState;
  engine: 'web_speech' | 'clip' | 'fish_audio' | 'elevenlabs' | 'chime';
  activeVoiceName: string;
  ruCount: number;
  totalCount: number;
  autoplayUnlocked: boolean;
  startLatencyMs: number | null;
  traceLine: string;
  error: string | null;
  errorCode: string | null;
}

function buildTraceLine(parts: {
  unlock?: string;
  voices?: string;
  event?: string;
}): string {
  const mig = getLastMigrationReport();
  const step1 = `[1] Миграция/настройки: ${mig.migrated ? mig.summary : 'OK'}`;
  const step2 = `[2] Autoplay Unlock: ${parts.unlock ?? (autoplayUnlocked ? 'OK' : 'ожидание клика')}`;
  const step3 = `[3] ${parts.voices ?? 'Найдено RU голосов: —'}`;
  const step4 = parts.event ? `[4] ${parts.event}` : '[4] Готов к проверке';
  return `${step1} | ${step2} | ${step3} | ${step4}`;
}

let currentStatus: VoiceStatus = {
  state: 'idle',
  engine: 'web_speech',
  activeVoiceName: '',
  ruCount: 0,
  totalCount: 0,
  autoplayUnlocked: false,
  startLatencyMs: null,
  traceLine: buildTraceLine({}),
  error: null,
  errorCode: null,
};

const statusListeners = new Set<(status: VoiceStatus) => void>();

function emitStatus(patch: Partial<VoiceStatus>): void {
  currentStatus = { ...currentStatus, ...patch };
  statusListeners.forEach((cb) => {
    try {
      cb(currentStatus);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getVoiceStatus(): VoiceStatus {
  return currentStatus;
}

export function subscribeVoiceStatus(cb: (status: VoiceStatus) => void): () => void {
  statusListeners.add(cb);
  cb(currentStatus);
  return () => statusListeners.delete(cb);
}

// ---------- Synchronous Autoplay Unlock ----------

/**
 * MUST be called synchronously inside user pointer/click/submit events (before any setTimeout or await).
 */
export function unlockAudioAndSpeech(): void {
  if (typeof window === 'undefined') return;
  let audioOk = false;

  const ctx = getSharedAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch((err: unknown) => {
          lastUnlockError = err instanceof Error ? err.message : 'NotAllowedError';
        });
      }
      // Play 1-sample silent buffer (reliable iOS Safari / Android Chrome unlock)
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      audioOk = true;
    } catch (err: unknown) {
      lastUnlockError = err instanceof Error ? err.message : 'AudioContext unlock failed';
    }
  }

  let speechOk = false;
  if (isTtsSupported()) {
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      speechOk = true;
    } catch (err: unknown) {
      lastUnlockError = err instanceof Error ? err.message : 'speechSynthesis resume failed';
    }
  }

  autoplayUnlocked = audioOk || speechOk;
  const counts = getVoiceCounts();
  emitStatus({
    autoplayUnlocked,
    ruCount: counts.ru,
    totalCount: counts.total,
    traceLine: buildTraceLine({
      unlock: autoplayUnlocked ? 'OK' : `ОШИБКА (${lastUnlockError || 'заблокировано'})`,
      voices: `Найдено RU голосов: ${counts.ru} (всего: ${counts.total})`,
    }),
  });
}

// Alias for existing callers
export const unlockSpeechSynthesis = unlockAudioAndSpeech;

// ---------- Speaker Self-Test Chime (Web Audio) ----------

export async function playSpeakerTestChime(volume = 0.8): Promise<{ ok: boolean; detail: string }> {
  unlockAudioAndSpeech();
  const ctx = getSharedAudioContext();
  if (!ctx) {
    const msg = 'Web Audio API не поддерживается браузером.';
    emitStatus({ state: 'error', engine: 'chime', error: msg, errorCode: 'NO_AUDIO_CTX' });
    return { ok: false, detail: msg };
  }

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    const safeVol = clamp(volume, 0.15, 1.0) * 0.22;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(safeVol, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    gain.connect(ctx.destination);

    // Clean cyber two-tone chime (C5 -> G5)
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(523.25, now);
    osc1.frequency.setValueAtTime(783.99, now + 0.13);
    osc1.connect(gain);
    osc1.start(now);
    osc1.stop(now + 0.4);

    autoplayUnlocked = true;
    const msg = `Динамики работают (AudioContext: ${ctx.state}, 523→784 Гц)`;
    const counts = getVoiceCounts();
    emitStatus({
      state: 'idle',
      engine: 'chime',
      autoplayUnlocked: true,
      error: null,
      errorCode: null,
      traceLine: buildTraceLine({
        unlock: 'OK (звук проверен)',
        voices: `Найдено RU голосов: ${counts.ru} (всего: ${counts.total})`,
        event: 'Сигнал динамиков: OK',
      }),
    });
    return { ok: true, detail: msg };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Браузер заблокировал Web Audio';
    emitStatus({
      state: 'error',
      engine: 'chime',
      error: `Ошибка динамиков: ${msg}`,
      errorCode: 'AUDIO_BLOCKED',
      traceLine: buildTraceLine({
        unlock: `ОШИБКА (${msg})`,
        event: 'Сигнал динамиков: НЕ ПРОШЁЛ',
      }),
    });
    return { ok: false, detail: msg };
  }
}

// ---------- Web Speech Support & Voices ----------

export function isTtsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (!isTtsSupported()) return [];
  try {
    return window.speechSynthesis.getVoices() ?? [];
  } catch {
    return [];
  }
}

export function getRussianVoices(): SpeechSynthesisVoice[] {
  const all = getAvailableVoices();
  const ru = all.filter((v) => RU_LANG_RE.test(v.lang));
  return ru.length > 0 ? ru : all;
}

export function getVoiceCounts(): { total: number; ru: number } {
  const all = getAvailableVoices();
  const ru = all.filter((v) => RU_LANG_RE.test(v.lang));
  return { total: all.length, ru: ru.length };
}

export function waitForVoices(timeoutMs = 2000): Promise<SpeechSynthesisVoice[]> {
  if (!isTtsSupported()) return Promise.resolve([]);
  const existing = getAvailableVoices();
  if (existing.length > 0) {
    const ru = existing.filter((v) => RU_LANG_RE.test(v.lang)).length;
    emitStatus({ totalCount: existing.length, ruCount: ru });
    return Promise.resolve(existing);
  }

  return new Promise((resolve) => {
    let settled = false;
    const synth = window.speechSynthesis;

    const finish = (list: SpeechSynthesisVoice[]) => {
      if (settled) return;
      settled = true;
      window.clearInterval(pollId);
      window.clearTimeout(timerId);
      try {
        synth.removeEventListener('voiceschanged', onChanged);
      } catch {
        // Older browsers
      }
      const ru = list.filter((v) => RU_LANG_RE.test(v.lang)).length;
      emitStatus({ totalCount: list.length, ruCount: ru });
      resolve(list);
    };

    const onChanged = () => {
      const list = getAvailableVoices();
      if (list.length > 0) finish(list);
    };

    try {
      synth.addEventListener('voiceschanged', onChanged);
    } catch {
      // Fallback to polling
    }

    const pollId = window.setInterval(() => {
      const list = getAvailableVoices();
      if (list.length > 0) finish(list);
    }, 150);

    const timerId = window.setTimeout(() => {
      finish(getAvailableVoices());
    }, timeoutMs);
  });
}

export function subscribeVoicesChange(cb: (voices: SpeechSynthesisVoice[]) => void): () => void {
  if (!isTtsSupported()) return () => {};
  const synth = window.speechSynthesis;
  const notify = () => cb(getAvailableVoices());
  try {
    synth.addEventListener('voiceschanged', notify);
  } catch {
    // Ignore
  }
  const timer = window.setTimeout(notify, 400);
  return () => {
    window.clearTimeout(timer);
    try {
      synth.removeEventListener('voiceschanged', notify);
    } catch {
      // Ignore
    }
  };
}

export function classifyVoiceGender(voice: SpeechSynthesisVoice): AgentVoiceGender | 'unknown' {
  const hay = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  if (MALE_HINTS.some((h) => hay.includes(h))) return 'male';
  if (FEMALE_HINTS.some((h) => hay.includes(h))) return 'female';
  return 'unknown';
}

export interface VoiceSelectionResult {
  voice: SpeechSynthesisVoice | null;
  label: string;
  effectivePitch: number;
  effectiveRate: number;
  singleVoiceAdaptation: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function pickBestVoiceDetailed(
  gender: AgentVoiceGender,
  preferredUri?: string,
  requestedPitch = 1,
  requestedRate = 1,
): VoiceSelectionResult {
  const safeRate = Number(clamp(requestedRate, 0.8, 1.3).toFixed(2));
  const safePitch = Number(clamp(requestedPitch, 0.7, 1.3).toFixed(2));
  const all = getAvailableVoices();
  const ru = all.filter((v) => RU_LANG_RE.test(v.lang));
  const pool = ru.length > 0 ? ru : all;

  if (preferredUri) {
    const exact = all.find((v) => v.voiceURI === preferredUri || v.name === preferredUri);
    if (exact) {
      return {
        voice: exact,
        label: exact.name,
        effectivePitch: safePitch,
        effectiveRate: safeRate,
        singleVoiceAdaptation: false,
      };
    }
  }

  if (pool.length === 0) {
    return {
      voice: null,
      label: 'системный ru-RU (список пуст)',
      effectivePitch: safePitch,
      effectiveRate: safeRate,
      singleVoiceAdaptation: false,
    };
  }

  const matchedGender = pool.filter((v) => classifyVoiceGender(v) === gender);
  const rank = (v: SpeechSynthesisVoice) => {
    const name = v.name.toLowerCase();
    let score = 0;
    if (RU_LANG_RE.test(v.lang)) score += 10;
    if (name.includes('google') || name.includes('microsoft') || name.includes('natural')) score += 4;
    if (v.default) score += 2;
    return score;
  };

  if (matchedGender.length > 0) {
    matchedGender.sort((a, b) => rank(b) - rank(a));
    const chosen = matchedGender[0];
    return {
      voice: chosen,
      label: chosen.name,
      effectivePitch: safePitch,
      effectiveRate: safeRate,
      singleVoiceAdaptation: false,
    };
  }

  // Fallback: pick best available voice with gender-tuned pitch
  const sorted = [...pool].sort((a, b) => rank(b) - rank(a));
  const chosen = sorted[0];
  const adaptedPitch =
    gender === 'male' ? clamp(safePitch * 0.88, 0.72, 0.96) : clamp(safePitch * 1.05, 1.04, 1.24);
  return {
    voice: chosen,
    label: chosen.name,
    effectivePitch: Number(adaptedPitch.toFixed(2)),
    effectiveRate: safeRate,
    singleVoiceAdaptation: true,
  };
}

// ---------- Stop & Cleanup Helpers ----------

function clearPendingTimers(): void {
  for (const id of pendingTimers) {
    window.clearTimeout(id);
  }
  pendingTimers = [];
  if (watchdogTimer !== null) {
    window.clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
}

export function releaseMicrophoneForSpeech(abort = true): boolean {
  let released = false;
  if (activeRecognitionCtrl) {
    const ctrl = activeRecognitionCtrl;
    activeRecognitionCtrl = null;
    lastMicReleaseAt = Date.now();
    released = true;
    try {
      if (abort) ctrl.abort();
      else ctrl.stop();
    } catch (err) {
      lastUnlockError = err instanceof Error ? err.message : lastUnlockError;
    }
  }
  if (activeMediaStream) {
    try {
      activeMediaStream.getTracks().forEach((t) => t.stop());
      released = true;
      lastMicReleaseAt = Date.now();
    } catch (err) {
      lastUnlockError = err instanceof Error ? err.message : lastUnlockError;
    }
    activeMediaStream = null;
  }
  return released;
}

export function stopSpeaking(): void {
  speechGen += 1;
  clearPendingTimers();
  activeUtterances.clear();

  if (activeCloudAbort) {
    activeCloudAbort.abort();
    activeCloudAbort = null;
  }

  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.src = '';
    } catch {
      // Ignore audio element cleanup error
    }
    activeHtmlAudio = null;
  }

  if (isTtsSupported()) {
    try {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending || synth.paused) {
        synth.cancel();
      }
    } catch (err) {
      lastUnlockError = err instanceof Error ? err.message : lastUnlockError;
    }
  }

  if (currentStatus.state === 'speaking') {
    emitStatus({ state: 'idle' });
  }
}

// ---------- Text Sanitization & Chunking ----------

export function sanitizeTextForSpeech(raw: string): string {
  return raw
    .replace(/^\|.*\|$/gm, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[jp:\s*[^\]]+\]/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[*_~#>|]+/g, ' ')
    .replace(/^\s*[-+•]\s+/gm, '')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitIntoSpeechChunks(text: string, maxLen = MAX_CHUNK_LEN): string[] {
  const clean = sanitizeTextForSpeech(text);
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const sentences = clean.match(/[^.!?…;]+[.!?…;]*/g) ?? [clean];
  const chunks: string[] = [];
  let buf = '';

  const pushBuf = () => {
    const trimmed = buf.trim();
    if (trimmed) chunks.push(trimmed);
    buf = '';
  };

  for (const rawSentence of sentences) {
    const s = rawSentence.trim();
    if (!s) continue;
    if (buf && buf.length + 1 + s.length <= maxLen) {
      buf = `${buf} ${s}`;
      continue;
    }
    pushBuf();
    if (s.length <= maxLen) {
      buf = s;
      continue;
    }
    const words = s.split(/\s+/);
    let line = '';
    for (const w of words) {
      if (!line) line = w;
      else if (line.length + 1 + w.length <= maxLen) line = `${line} ${w}`;
      else {
        chunks.push(line);
        line = w;
      }
    }
    if (line) chunks.push(line);
  }
  pushBuf();
  return chunks;
}

// ---------- Instant Local Reaction Clips (<10ms via AudioContext) ----------

export async function playReactionClip(
  preset: AgentPresetId,
  slot: ReactionClipSlot,
  volume = 1.0,
): Promise<boolean> {
  const ctx = getSharedAudioContext();
  if (!ctx) return false;

  let buffer = getCachedAudioBuffer(preset, slot);
  if (!buffer) {
    const blob = await loadReactionClipBlob(preset, slot);
    if (!blob) return false;
    try {
      const arrayBuf = await blob.arrayBuffer();
      buffer = await ctx.decodeAudioData(arrayBuf.slice(0));
      setCachedAudioBuffer(preset, slot, buffer);
    } catch (err: unknown) {
      emitStatus({
        state: 'error',
        engine: 'clip',
        error: `Не удалось декодировать клип: ${err instanceof Error ? err.message : 'ошибка формата'}`,
        errorCode: 'CLIP_DECODE_ERROR',
      });
      return false;
    }
  }

  // Release STT microphone before playing clip
  const micWasActive = releaseMicrophoneForSpeech(true);
  if (micWasActive) {
    await new Promise((r) => window.setTimeout(r, MIC_COOLDOWN_MS));
  }

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = clamp(volume, 0.1, 1.0);
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);
    emitStatus({
      engine: 'clip',
      autoplayUnlocked: true,
      error: null,
      errorCode: null,
      traceLine: buildTraceLine({
        unlock: 'OK',
        voices: `Клип реакции (${slot})`,
        event: 'Воспроизведён мгновенно (<10 мс)',
      }),
    });
    return true;
  } catch (err: unknown) {
    emitStatus({
      state: 'blocked',
      engine: 'clip',
      error: `Автовоспроизведение клипа заблокировано: ${err instanceof Error ? err.message : 'NotAllowedError'}`,
      errorCode: 'NOT_ALLOWED',
    });
    return false;
  }
}

// ---------- Cloud TTS (Fish Audio / ElevenLabs via /api/agent/tts) ----------

export interface CloudTtsStatus {
  fishAudioConfigured: boolean;
  elevenlabsConfigured: boolean;
}

export async function fetchCloudTtsStatus(): Promise<CloudTtsStatus> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), CLOUD_TIMEOUT_MS);
  try {
    const res = await fetch('/api/agent/tts/status', { signal: ctrl.signal });
    if (!res.ok) return { fishAudioConfigured: false, elevenlabsConfigured: false };
    const json = (await res.json()) as Partial<CloudTtsStatus>;
    return {
      fishAudioConfigured: Boolean(json.fishAudioConfigured),
      elevenlabsConfigured: Boolean(json.elevenlabsConfigured),
    };
  } catch {
    return { fishAudioConfigured: false, elevenlabsConfigured: false };
  } finally {
    window.clearTimeout(timer);
  }
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function tryCloudTts(
  cleanText: string,
  provider: 'fish_audio' | 'elevenlabs',
  voiceId: string,
  options: SpeakOptions,
  gen: number,
): Promise<'played' | 'blocked' | 'fallback'> {
  const breaker = getCloudBreakerStatus(provider);
  if (breaker.tripped || !voiceId.trim()) return 'fallback';

  const ctrl = new AbortController();
  activeCloudAbort = ctrl;
  const timer = window.setTimeout(() => ctrl.abort(), CLOUD_TIMEOUT_MS);
  const startedAt = performance.now();

  try {
    const res = await fetch('/api/agent/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: cleanText.slice(0, 480),
        provider,
        voiceId: voiceId.trim(),
      }),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as {
      audioBase64?: string;
      mimeType?: string;
      error?: string;
      code?: string;
      durationMs?: number;
    };
    if (gen !== speechGen) return 'fallback';

    if (!res.ok || !json.audioBase64) {
      if (json.code === 'NO_API_KEY' || res.status >= 500) {
        tripCloudBreaker(provider, json.error || `HTTP ${res.status}`);
      }
      return 'fallback';
    }

    const blob = base64ToBlob(json.audioBase64, json.mimeType || 'audio/mpeg');
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = clamp(options.volume ?? 1.0, 0.1, 1.0);
    activeHtmlAudio = audio;

    const cleanup = () => {
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
      URL.revokeObjectURL(url);
    };

    const startMs = Math.round(performance.now() - startedAt);
    audio.onended = () => {
      cleanup();
      if (gen !== speechGen) return;
      emitStatus({
        state: 'idle',
        engine: provider,
        traceLine: buildTraceLine({
          unlock: 'OK',
          voices: `Облако: ${provider}`,
          event: `onstart: OK (${startMs} мс) → onend: OK`,
        }),
      });
      options.onEnd?.();
    };
    audio.onerror = () => {
      cleanup();
      if (gen !== speechGen) return;
      emitStatus({ state: 'error', engine: provider, error: 'Ошибка воспроизведения облачного MP3.', errorCode: 'CLOUD_AUDIO_ERR' });
      options.onError?.('Ошибка воспроизведения облачного аудио.');
      options.onEnd?.();
    };

    try {
      await audio.play();
      emitStatus({
        state: 'speaking',
        engine: provider,
        activeVoiceName: `${provider} (${voiceId.slice(0, 8)}…)`,
        startLatencyMs: startMs,
        error: null,
        errorCode: null,
        traceLine: buildTraceLine({
          unlock: 'OK',
          voices: `Облако: ${provider}`,
          event: `onstart: OK (${startMs} мс)`,
        }),
      });
      options.onStart?.();
      return 'played';
    } catch (playErr: unknown) {
      const isBlocked = playErr instanceof DOMException && playErr.name === 'NotAllowedError';
      if (isBlocked) {
        const replay = () => {
          unlockAudioAndSpeech();
          void audio.play().then(() => {
            emitStatus({ state: 'speaking', engine: provider, error: null, errorCode: null });
            options.onStart?.();
          }).catch(() => {
            cleanup();
          });
        };
        emitStatus({
          state: 'blocked',
          engine: provider,
          error: 'Браузер заблокировал автовоспроизведение (NotAllowedError) — нажмите кнопку воспроизведения на сообщении.',
          errorCode: 'NOT_ALLOWED',
          traceLine: buildTraceLine({
            unlock: 'ЗАБЛОКИРОВАНО (NotAllowedError)',
            voices: `Облако: ${provider}`,
            event: 'Требуется нажатие для воспроизведения',
          }),
        });
        options.onBlocked?.(replay);
        options.onEnd?.();
        return 'blocked';
      }
      cleanup();
      return 'fallback';
    }
  } catch (err: unknown) {
    const reason = err instanceof DOMException && err.name === 'AbortError'
      ? `Таймаут ${CLOUD_TIMEOUT_MS / 1000} с`
      : err instanceof Error
        ? err.message
        : 'Сетевая ошибка';
    tripCloudBreaker(provider, reason);
    return 'fallback';
  } finally {
    window.clearTimeout(timer);
    if (activeCloudAbort === ctrl) activeCloudAbort = null;
  }
}

// ---------- Hardened Web Speech Synthesis Engine + Watchdog ----------

export interface SpeakOptions {
  gender: AgentVoiceGender;
  provider?: AgentVoiceProvider;
  cloudVoiceId?: string;
  voiceUri?: string;
  pitch?: number;
  rate?: number;
  volume?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string, code?: string) => void;
  onBlocked?: (replay: () => void) => void;
}

function speakChunksWithWatchdog(
  chunks: string[],
  options: SpeakOptions,
  gen: number,
  isRetry = false,
): void {
  if (gen !== speechGen) return;
  if (!isTtsSupported()) {
    const msg = 'Браузер не поддерживает Web Speech API.';
    emitStatus({
      state: 'error',
      engine: 'web_speech',
      error: msg,
      errorCode: 'NO_TTS_API',
      traceLine: buildTraceLine({ voices: 'Web Speech API: НЕТ', event: `ОШИБКА: ${msg}` }),
    });
    options.onError?.(msg, 'NO_TTS_API');
    options.onEnd?.();
    return;
  }

  const synth = window.speechSynthesis;
  const volume = clamp(options.volume ?? 1.0, 0.1, 1.0);
  const sel = pickBestVoiceDetailed(
    options.gender,
    options.voiceUri,
    options.pitch ?? (options.gender === 'male' ? 0.78 : 1.12),
    options.rate ?? 1.0,
  );
  const counts = getVoiceCounts();
  const voiceSummary = `Найдено RU голосов: ${counts.ru} (${sel.label})`;
  const callStartedAt = performance.now();

  emitStatus({
    state: 'speaking',
    engine: 'web_speech',
    activeVoiceName: sel.label,
    ruCount: counts.ru,
    totalCount: counts.total,
    error: null,
    errorCode: null,
    traceLine: buildTraceLine({
      voices: voiceSummary,
      event: isRetry ? 'Повторный запуск после watchdog…' : 'Ожидание onstart…',
    }),
  });

  let idx = 0;
  let startedNotified = false;
  let firstChunkStarted = false;

  const playNext = () => {
    if (gen !== speechGen) return;
    if (idx >= chunks.length) {
      if (watchdogTimer !== null) {
        window.clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
      emitStatus({
        state: 'idle',
        engine: 'web_speech',
        error: null,
        errorCode: null,
        traceLine: buildTraceLine({
          voices: voiceSummary,
          event: `onstart: OK (${currentStatus.startLatencyMs ?? 0} мс) → onend: OK`,
        }),
      });
      options.onEnd?.();
      return;
    }

    const chunkText = chunks[idx];
    idx += 1;

    const utter = new SpeechSynthesisUtterance(chunkText);
    utter.lang = sel.voice?.lang || 'ru-RU';
    if (sel.voice) utter.voice = sel.voice;
    utter.rate = sel.effectiveRate;
    utter.pitch = sel.effectivePitch;
    utter.volume = volume;

    // Keep reference in module Set to defeat Chrome GC bug
    activeUtterances.add(utter);

    let settled = false;
    const clearWatchdog = () => {
      if (watchdogTimer !== null) {
        window.clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
    };

    // 1500 ms Watchdog: detects silently stuck/blocked speechSynthesis queues
    if (idx === 1) {
      clearWatchdog();
      watchdogTimer = window.setTimeout(() => {
        if (gen !== speechGen || firstChunkStarted || settled) return;
        settled = true;
        activeUtterances.delete(utter);
        try {
          synth.cancel();
        } catch {
          // Ignore
        }

        if (!isRetry) {
          emitStatus({
            state: 'error',
            engine: 'web_speech',
            errorCode: 'TTS_STUCK_OR_BLOCKED',
            error: 'Очередь речи зависла — выполняю жёсткий сброс и повтор…',
            traceLine: buildTraceLine({
              voices: voiceSummary,
              event: 'WATCHDOG 1500 мс: TTS_STUCK_OR_BLOCKED → повтор',
            }),
          });
          const t = window.setTimeout(() => {
            if (gen !== speechGen) return;
            try {
              synth.resume();
            } catch {
              // Ignore
            }
            speakChunksWithWatchdog(chunks, options, gen, true);
          }, CANCEL_DELAY_MS);
          pendingTimers.push(t);
          return;
        }

        const hint =
          counts.ru === 0
            ? 'Браузер заблокировал звук или в системе нет установленных RU-голосов (установите пакет русской речи в ОС / проверьте звук вкладки).'
            : 'Браузер заблокировал озвучку (TTS_STUCK_OR_BLOCKED) — нажмите на страницу или кнопку «Воспроизвести».';
        emitStatus({
          state: 'blocked',
          engine: 'web_speech',
          error: hint,
          errorCode: 'TTS_STUCK_OR_BLOCKED',
          traceLine: buildTraceLine({
            voices: voiceSummary,
            event: 'ОШИБКА: TTS_STUCK_OR_BLOCKED (onstart не пришёл за 1500 мс)',
          }),
        });
        options.onBlocked?.(() => {
          unlockAudioAndSpeech();
          speakText(chunks.join(' '), options);
        });
        options.onError?.(hint, 'TTS_STUCK_OR_BLOCKED');
        options.onEnd?.();
      }, WATCHDOG_MS);
    }

    utter.onstart = () => {
      if (gen !== speechGen) return;
      clearWatchdog();
      firstChunkStarted = true;
      const latencyMs = Math.round(performance.now() - callStartedAt);
      emitStatus({
        state: 'speaking',
        engine: 'web_speech',
        startLatencyMs: latencyMs,
        error: null,
        errorCode: null,
        traceLine: buildTraceLine({
          voices: voiceSummary,
          event: `onstart: OK (${latencyMs} мс)`,
        }),
      });
      if (!startedNotified) {
        startedNotified = true;
        options.onStart?.();
      }
    };

    utter.onend = () => {
      if (settled) return;
      settled = true;
      clearWatchdog();
      activeUtterances.delete(utter);
      if (gen !== speechGen) return;
      const t = window.setTimeout(playNext, 30);
      pendingTimers.push(t);
    };

    utter.onerror = (ev) => {
      if (settled) return;
      settled = true;
      clearWatchdog();
      activeUtterances.delete(utter);
      if (gen !== speechGen) return;
      const errCode = ev.error || 'synthesis-failed';
      if (errCode === 'interrupted' || errCode === 'canceled') {
        emitStatus({ state: 'idle' });
        options.onEnd?.();
        return;
      }
      const msg =
        errCode === 'not-allowed'
          ? 'Браузер заблокировал автовоспроизведение (not-allowed) — нажмите на кнопку воспроизведения.'
          : errCode === 'synthesis-failed' || errCode === 'voice-unavailable'
            ? `Голос «${sel.label}» недоступен в ОС (${errCode}). Выберите другой голос в списке.`
            : `Ошибка озвучки: ${errCode}`;
      emitStatus({
        state: errCode === 'not-allowed' ? 'blocked' : 'error',
        engine: 'web_speech',
        error: msg,
        errorCode: errCode,
        traceLine: buildTraceLine({
          voices: voiceSummary,
          event: `ОШИБКА: ${errCode}`,
        }),
      });
      if (errCode === 'not-allowed') {
        options.onBlocked?.(() => {
          unlockAudioAndSpeech();
          speakText(chunks.join(' '), options);
        });
      }
      options.onError?.(msg, errCode);
      options.onEnd?.();
    };

    try {
      if (synth.paused) synth.resume();
      synth.speak(utter);
    } catch (err: unknown) {
      settled = true;
      clearWatchdog();
      activeUtterances.delete(utter);
      const msg = err instanceof Error ? err.message : 'Не удалось вызвать speechSynthesis.speak()';
      emitStatus({
        state: 'error',
        engine: 'web_speech',
        error: msg,
        errorCode: 'SPEAK_THROW',
        traceLine: buildTraceLine({ voices: voiceSummary, event: `ОШИБКА: ${msg}` }),
      });
      options.onError?.(msg, 'SPEAK_THROW');
      options.onEnd?.();
    }
  };

  playNext();
}

export function speakText(text: string, options: SpeakOptions): boolean {
  const cleanText = sanitizeTextForSpeech(text);
  const chunks = splitIntoSpeechChunks(cleanText);
  if (chunks.length === 0) {
    options.onEnd?.();
    return false;
  }

  // Stop active STT mic & MediaStream before playing any audio
  const micWasActive = releaseMicrophoneForSpeech(true);
  const sinceMicMs = Date.now() - lastMicReleaseAt;
  const micWaitMs = micWasActive
    ? MIC_COOLDOWN_MS
    : sinceMicMs < MIC_COOLDOWN_MS
      ? MIC_COOLDOWN_MS - sinceMicMs
      : 0;

  stopSpeaking();
  const gen = speechGen;

  const provider = options.provider ?? 'hybrid';
  const cloudProvider: 'fish_audio' | 'elevenlabs' | null =
    (provider === 'fish_audio' || provider === 'elevenlabs')
      ? provider
      : null;

  const runWebSpeech = () => {
    if (gen !== speechGen) return;
    if (!isTtsSupported()) {
      const msg = 'Браузер не поддерживает озвучку (Web Speech API).';
      emitStatus({ state: 'error', engine: 'web_speech', error: msg, errorCode: 'NO_TTS_API' });
      options.onError?.(msg, 'NO_TTS_API');
      options.onEnd?.();
      return;
    }

    const synth = window.speechSynthesis;
    const wasBusy = synth.speaking || synth.pending || synth.paused;
    if (wasBusy) {
      try {
        synth.cancel();
      } catch {
        // Ignore
      }
    }

    const launch = () => {
      if (gen !== speechGen) return;
      try {
        synth.resume();
      } catch {
        // Ignore
      }
      // Never abort when getVoices() is empty — wait briefly, then ALWAYS speak with ru-RU
      if (getAvailableVoices().length > 0) {
        speakChunksWithWatchdog(chunks, options, gen, false);
      } else {
        void waitForVoices(600).then(() => {
          if (gen !== speechGen) return;
          speakChunksWithWatchdog(chunks, options, gen, false);
        });
      }
    };

    const delayMs = Math.max(micWaitMs, wasBusy ? CANCEL_DELAY_MS : 0);
    if (delayMs > 0) {
      const t = window.setTimeout(launch, delayMs);
      pendingTimers.push(t);
    } else {
      launch();
    }
  };

  if (cloudProvider && options.cloudVoiceId?.trim() && !getCloudBreakerStatus(cloudProvider).tripped) {
    const startCloud = () => {
      if (gen !== speechGen) return;
      void tryCloudTts(cleanText, cloudProvider, options.cloudVoiceId!, options, gen).then((outcome) => {
        if (outcome === 'fallback' && gen === speechGen) {
          runWebSpeech();
        }
      });
    };
    if (micWaitMs > 0) {
      const t = window.setTimeout(startCloud, micWaitMs);
      pendingTimers.push(t);
    } else {
      startCloud();
    }
    return true;
  }

  runWebSpeech();
  return true;
}

// ---------- Streaming Sentence Helpers (Tier 1) ----------

let streamCursor = 0;
let streamStarted = false;

export function resetStreamingSpeech(): void {
  streamCursor = 0;
  streamStarted = false;
}

export function feedStreamingSpeechDelta(fullReplyPrefix: string, options: SpeakOptions): void {
  if (!isTtsSupported()) return;
  // When using an explicit cloud voice, wait for full text so we make 1 cloud call instead of N
  if (
    (options.provider === 'fish_audio' || options.provider === 'elevenlabs') &&
    options.cloudVoiceId?.trim()
  ) {
    return;
  }
  const clean = sanitizeTextForSpeech(fullReplyPrefix);
  if (clean.length <= streamCursor) return;

  const remaining = clean.slice(streamCursor);
  const match = remaining.match(/^([\s\S]{18,}?[.!?…])\s+/);
  if (!match) return;

  const sentence = match[1].trim();
  streamCursor += match[0].length;
  if (!sentence) return;

  if (!streamStarted) {
    streamStarted = true;
    speakText(sentence, options);
  } else if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
    speakText(sentence, options);
  } else {
    const sel = pickBestVoiceDetailed(
      options.gender,
      options.voiceUri,
      options.pitch ?? (options.gender === 'male' ? 0.78 : 1.12),
      options.rate ?? 1.0,
    );
    const utter = new SpeechSynthesisUtterance(sentence);
    utter.lang = sel.voice?.lang || 'ru-RU';
    if (sel.voice) utter.voice = sel.voice;
    utter.rate = sel.effectiveRate;
    utter.pitch = sel.effectivePitch;
    utter.volume = clamp(options.volume ?? 1.0, 0.1, 1.0);
    activeUtterances.add(utter);
    const release = () => activeUtterances.delete(utter);
    utter.onend = release;
    utter.onerror = release;
    try {
      window.speechSynthesis.speak(utter);
    } catch {
      release();
    }
  }
}

export function finishStreamingSpeech(finalText: string, options: SpeakOptions): void {
  const clean = sanitizeTextForSpeech(finalText);
  if (!streamStarted) {
    resetStreamingSpeech();
    if (clean) speakText(clean, options);
    return;
  }

  const tail = clean.slice(streamCursor).trim();
  resetStreamingSpeech();
  if (!tail) return;

  if (!isTtsSupported() || (!window.speechSynthesis.speaking && !window.speechSynthesis.pending)) {
    speakText(tail, options);
    return;
  }

  const chunks = splitIntoSpeechChunks(tail);
  const sel = pickBestVoiceDetailed(
    options.gender,
    options.voiceUri,
    options.pitch ?? (options.gender === 'male' ? 0.78 : 1.12),
    options.rate ?? 1.0,
  );
  chunks.forEach((chunk, idx) => {
    const utter = new SpeechSynthesisUtterance(chunk);
    utter.lang = sel.voice?.lang || 'ru-RU';
    if (sel.voice) utter.voice = sel.voice;
    utter.rate = sel.effectiveRate;
    utter.pitch = sel.effectivePitch;
    utter.volume = clamp(options.volume ?? 1.0, 0.1, 1.0);
    activeUtterances.add(utter);
    const release = () => {
      activeUtterances.delete(utter);
      if (idx === chunks.length - 1) {
        emitStatus({ state: 'idle' });
        options.onEnd?.();
      }
    };
    utter.onend = release;
    utter.onerror = release;
    try {
      window.speechSynthesis.speak(utter);
    } catch {
      release();
    }
  });
}

// ---------- STT (Web Speech API) ----------

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSttSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export interface SttController {
  stop: () => void;
  abort: () => void;
}

export function startSpeechRecognition(callbacks: {
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}): SttController | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.('Ваш браузер не поддерживает голосовой ввод (Web Speech API). Используйте текст.');
    callbacks.onEnd?.();
    return null;
  }

  stopSpeaking();
  releaseMicrophoneForSpeech(true);

  let finalTranscript = '';
  const recognition = new Ctor();
  recognition.lang = 'ru-RU';
  recognition.interimResults = true;
  recognition.continuous = false;

  const ctrl: SttController = {
    stop: () => {
      if (activeRecognitionCtrl === ctrl) {
        activeRecognitionCtrl = null;
        lastMicReleaseAt = Date.now();
      }
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
    },
    abort: () => {
      if (activeRecognitionCtrl === ctrl) {
        activeRecognitionCtrl = null;
        lastMicReleaseAt = Date.now();
      }
      try {
        recognition.abort();
      } catch {
        // Ignore abort errors
      }
    },
  };

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const res = event.results[i];
      const chunk = res[0]?.transcript ?? '';
      if (res.isFinal) finalTranscript += chunk;
      else interim += chunk;
    }
    const combined = `${finalTranscript}${interim}`.trim();
    if (combined) callbacks.onInterim?.(combined);
  };

  recognition.onerror = (event) => {
    const code = event.error ?? '';
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      callbacks.onError?.('Доступ к микрофону запрещён. Разрешите микрофон в браузере или напишите текстом.');
    } else if (code === 'no-speech') {
      callbacks.onError?.('Речь не распознана — попробуйте ещё раз.');
    } else if (code !== 'aborted') {
      callbacks.onError?.('Ошибка распознавания речи. Попробуйте текстовый ввод.');
    }
  };

  recognition.onend = () => {
    if (activeRecognitionCtrl === ctrl) {
      activeRecognitionCtrl = null;
      lastMicReleaseAt = Date.now();
    }
    const clean = finalTranscript.trim();
    if (clean) callbacks.onFinal?.(clean);
    callbacks.onEnd?.();
  };

  activeRecognitionCtrl = ctrl;

  try {
    recognition.start();
  } catch {
    activeRecognitionCtrl = null;
    callbacks.onError?.('Не удалось запустить микрофон.');
    callbacks.onEnd?.();
    return null;
  }

  return ctrl;
}
