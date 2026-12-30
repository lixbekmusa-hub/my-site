/**
 * Hardened Speech Service for NetGuard AI Companion:
 * - Fixes async getVoices() loading (voiceschanged + 150ms polling up to 3s)
 * - Fixes Autoplay blocking after async fetch (unlockSpeechSynthesis() in user gesture)
 * - Fixes Chrome GC bug (activeUtterances module-level Set)
 * - Fixes Chrome same-tick cancel()+speak() bug (cancel only if busy + 60ms delay + resume)
 * - Fixes Chrome >180 char hang (sentence-aware chunk queue)
 * - Fixes Android/iOS/Bluetooth STT <-> TTS audio-session conflict (stops active mic + 180ms wait)
 * - Smart Russian male/female picking + automatic pitch/rate adaptation on single-voice systems
 * - Real server-side Gemini TTS fallback (POST /api/agent/tts, audio/wav)
 * - Live real-time Voice Diagnostics stream for Settings UI
 */
import type { AgentAudioPackMode, AgentPresetId, AgentTtsEngine, AgentVoiceGender } from './agentConfig';
import {
  clampAnimeTuner,
  encodeMonoWavBuffer,
  isAnimeTunerActive,
  parseAlyaSegments,
  processPcmWithAnimeTuner,
  stripJpTags,
  tunerToSsmlProsody,
  type AnimeTunerConfig,
} from './audioDsp';
import { BUILTIN_IRINA_PACK_ID, findInstalledJapaneseVoicePack } from './builtinVoiceModels';
import {
  expandUnitsForSpeech,
  isEdgeNeuralTripped,
  isExternalEndpointTripped,
  synthesizeWithExternalEndpoint,
  synthesizeWithOnnxPack,
  tripEdgeNeural,
  validateExternalTtsUrl,
} from './onnxTtsEngine';
import {
  getVoicePackBlobUrl,
  getVoicePackById,
  hydrateVoicePacks,
  type VoicePackRecord,
  type VoiceReactionCategory,
} from './voicePackDb';

const MALE_HINTS = [
  'male', 'aleksandr', 'alexander', 'dmitry', 'dmitri', 'pavel', 'maxim', 'maksim',
  'yuri', 'yury', 'yuriy', 'boris', 'mikhail', 'sergey', 'sergei', 'ivan', 'artem',
  'artyom', 'nikolay', 'igor', 'vladimir', 'zahar', 'zakhar', 'ermil', 'filipp',
  'anton', 'mark', 'oleg', 'denis', 'viktor', 'victor', 'roman', 'andrey', 'andrei',
  'evgeny', 'georgy', 'kirill', 'puck', 'charon', 'fenrir',
  'дмитрий', 'павел', 'александр', 'максим', 'юрий', 'борис', 'сергей', 'михаил',
  'иван', 'артём', 'артем', 'владимир', 'захар', 'антон', 'олег', 'денис', 'виктор',
  'роман', 'андрей', 'кирилл', 'муж',
];

const FEMALE_HINTS = [
  'female', 'svetlana', 'irina', 'milena', 'katya', 'ekaterina', 'anna', 'elena',
  'natalia', 'natalya', 'daria', 'darya', 'dariya', 'olga', 'marina', 'maria', 'alina',
  'alena', 'alyona', 'jane', 'oksana', 'tatyana', 'tatiana', 'yulia', 'julia',
  'vera', 'nina', 'larisa', 'sofia', 'sofya', 'victoria', 'viktoria', 'polina',
  'google русский', 'yandex', 'kore', 'zephyr',
  'светлана', 'ирина', 'милена', 'катя', 'екатерина', 'анна', 'елена', 'наталья',
  'дарья', 'ольга', 'марина', 'мария', 'алина', 'оксана', 'татьяна', 'юлия', 'жен',
];

const RU_LANG_RE = /^ru([-_]|$)/i;
const MAX_CHUNK_LEN = 175;
const START_WATCHDOG_MS = 2200;
const MIC_COOLDOWN_MS = 180;
const CANCEL_DELAY_MS = 60;

// Module-level references to prevent Chrome/Safari garbage collection bugs
const activeUtterances = new Set<SpeechSynthesisUtterance>();
let playbackGeneration = 0;
let pendingTimerId: number | null = null;
let startWatchdogId: number | null = null;
let resumeKeepAliveId: number | null = null;
let speechUnlocked = false;
let audioUnlocked = false;

// Reusable HTMLAudioElement & AudioContext unlocked during user gesture for server/ZIP playback
let sharedAudioEl: HTMLAudioElement | null = null;
let sharedAudioCtx: AudioContext | null = null;
let activeAudioUrl: string | null = null;
let activeAudioUrlOwned = false;
let activeServerAbort: AbortController | null = null;

// Global STT tracking to resolve mic vs speaker audio-session conflicts
let activeRecognitionCtrl: { stop: () => void; abort: () => void } | null = null;
let lastMicReleaseAt = 0;

// Cached voice list + subscribers
let cachedVoices: SpeechSynthesisVoice[] = [];
let voiceLoadPromise: Promise<SpeechSynthesisVoice[]> | null = null;
const voiceSubscribers = new Set<(voices: SpeechSynthesisVoice[]) => void>();

export type VoiceDiagEngine = 'browser' | 'server' | 'edge_neural' | 'zip_onnx' | 'zip_audiopack' | 'external_tts' | 'none';
export type VoiceDiagStatus = 'idle' | 'loading' | 'speaking' | 'completed' | 'fallback' | 'error';

export interface VoiceDiagnostics {
  apiSupported: boolean;
  totalVoices: number;
  ruVoicesCount: number;
  activeVoiceName: string;
  activeVoiceLang: string;
  activePackName: string;
  genderMatched: boolean;
  singleVoiceAdaptation: boolean;
  volumePct: number;
  pitch: number;
  rate: number;
  prepMs: number;
  synthesisMs: number;
  dspMs: number;
  startMs: number;
  fallbackActive: boolean;
  externalTripped: boolean;
  edgeTripped: boolean;
  engineUsed: VoiceDiagEngine;
  status: VoiceDiagStatus;
  lastEvent: string;
  lastError: string | null;
  speechUnlocked: boolean;
  updatedAt: number;
}

let diagnostics: VoiceDiagnostics = {
  apiSupported: false,
  totalVoices: 0,
  ruVoicesCount: 0,
  activeVoiceName: '—',
  activeVoiceLang: '—',
  activePackName: '—',
  genderMatched: false,
  singleVoiceAdaptation: false,
  volumePct: 100,
  pitch: 1.0,
  rate: 1.0,
  prepMs: 0,
  synthesisMs: 0,
  dspMs: 0,
  startMs: 0,
  fallbackActive: false,
  externalTripped: false,
  edgeTripped: false,
  engineUsed: 'none',
  status: 'idle',
  lastEvent: 'idle',
  lastError: null,
  speechUnlocked: false,
  updatedAt: Date.now(),
};

const diagSubscribers = new Set<(d: VoiceDiagnostics) => void>();

function emitDiagnostics(patch: Partial<VoiceDiagnostics>): void {
  diagnostics = {
    ...diagnostics,
    ...patch,
    apiSupported: isTtsSupported(),
    speechUnlocked,
    updatedAt: Date.now(),
  };
  diagSubscribers.forEach((cb) => {
    try {
      cb(diagnostics);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getVoiceDiagnostics(): VoiceDiagnostics {
  return {
    ...diagnostics,
    apiSupported: isTtsSupported(),
    speechUnlocked,
  };
}

export function subscribeVoiceDiagnostics(cb: (d: VoiceDiagnostics) => void): () => void {
  diagSubscribers.add(cb);
  cb(getVoiceDiagnostics());
  return () => {
    diagSubscribers.delete(cb);
  };
}

export function isTtsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

function readSystemVoices(): SpeechSynthesisVoice[] {
  if (!isTtsSupported()) return [];
  try {
    const list = window.speechSynthesis.getVoices();
    if (Array.isArray(list) && list.length > 0) {
      cachedVoices = list;
      return list;
    }
    return cachedVoices;
  } catch {
    return cachedVoices;
  }
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  return readSystemVoices();
}

export function getRussianVoices(): SpeechSynthesisVoice[] {
  const all = readSystemVoices();
  const ru = all.filter((v) => RU_LANG_RE.test(v.lang));
  return ru.length > 0 ? ru : all;
}

export function getVoiceCounts(): { total: number; ru: number } {
  const all = readSystemVoices();
  const ru = all.filter((v) => RU_LANG_RE.test(v.lang));
  return { total: all.length, ru: ru.length };
}

function notifyVoicesUpdated(list: SpeechSynthesisVoice[]): void {
  cachedVoices = list;
  const ruCount = list.filter((v) => RU_LANG_RE.test(v.lang)).length;
  emitDiagnostics({ totalVoices: list.length, ruVoicesCount: ruCount });
  voiceSubscribers.forEach((cb) => {
    try {
      cb(list);
    } catch {
      // Ignore subscriber errors
    }
  });
}

/**
 * Reliably waits for browser voices using both `voiceschanged` and 150ms polling (up to 3s).
 */
export function waitForVoices(timeoutMs = 3000): Promise<SpeechSynthesisVoice[]> {
  if (!isTtsSupported()) return Promise.resolve([]);

  const immediate = readSystemVoices();
  if (immediate.length > 0) {
    notifyVoicesUpdated(immediate);
    return Promise.resolve(immediate);
  }

  if (voiceLoadPromise) return voiceLoadPromise;

  voiceLoadPromise = new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const finish = (list: SpeechSynthesisVoice[]) => {
      if (settled) return;
      settled = true;
      window.clearInterval(pollId);
      window.clearTimeout(timerId);
      try {
        window.speechSynthesis.removeEventListener('voiceschanged', onChanged);
      } catch {
        // Ignore listener cleanup errors
      }
      voiceLoadPromise = null;
      notifyVoicesUpdated(list);
      resolve(list);
    };

    const onChanged = () => {
      const found = readSystemVoices();
      if (found.length > 0) finish(found);
    };

    try {
      window.speechSynthesis.addEventListener('voiceschanged', onChanged);
    } catch {
      // Older Safari fallback
      window.speechSynthesis.onvoiceschanged = onChanged;
    }

    const pollId = window.setInterval(() => {
      const found = readSystemVoices();
      if (found.length > 0) finish(found);
    }, 150);

    const timerId = window.setTimeout(() => {
      finish(readSystemVoices());
    }, timeoutMs);
  });

  return voiceLoadPromise;
}

export function subscribeVoicesChange(cb: (voices: SpeechSynthesisVoice[]) => void): () => void {
  voiceSubscribers.add(cb);
  if (isTtsSupported()) {
    const sync = () => {
      const list = readSystemVoices();
      notifyVoicesUpdated(list);
    };
    try {
      window.speechSynthesis.addEventListener('voiceschanged', sync);
    } catch {
      // Ignore listener errors
    }
    void waitForVoices(3000);
    return () => {
      voiceSubscribers.delete(cb);
      try {
        window.speechSynthesis.removeEventListener('voiceschanged', sync);
      } catch {
        // Ignore cleanup errors
      }
    };
  }
  return () => {
    voiceSubscribers.delete(cb);
  };
}

export function classifyVoiceGender(voice: SpeechSynthesisVoice): AgentVoiceGender | 'unknown' {
  const hay = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  if (MALE_HINTS.some((hint) => hay.includes(hint))) return 'male';
  if (FEMALE_HINTS.some((hint) => hay.includes(hint))) return 'female';
  return 'unknown';
}

export interface VoiceSelectionResult {
  voice: SpeechSynthesisVoice | null;
  lang: string;
  genderMatched: boolean;
  singleVoiceAdaptation: boolean;
  effectivePitch: number;
  effectiveRate: number;
  label: string;
}

export function pickBestVoiceDetailed(
  gender: AgentVoiceGender,
  preferredUri?: string,
  requestedPitch?: number,
  requestedRate?: number,
): VoiceSelectionResult {
  const all = readSystemVoices();
  const ru = all.filter((v) => RU_LANG_RE.test(v.lang));
  const pool = ru.length > 0 ? ru : all;

  let chosen: SpeechSynthesisVoice | null = null;
  let genderMatched = false;

  if (preferredUri) {
    const exact = all.find((v) => v.voiceURI === preferredUri);
    if (exact) {
      chosen = exact;
      genderMatched = classifyVoiceGender(exact) === gender || classifyVoiceGender(exact) === 'unknown';
    }
  }

  if (!chosen && pool.length > 0) {
    const matched = pool.filter((v) => classifyVoiceGender(v) === gender);
    if (matched.length > 0) {
      const neural = matched.find((v) => /natural|neural|google|microsoft|yandex|enhanced/i.test(v.name));
      chosen = neural ?? matched[0];
      genderMatched = true;
    } else {
      const ruNeural = pool.find((v) => /natural|neural|google|microsoft|yandex/i.test(v.name));
      chosen = ruNeural ?? pool[0] ?? null;
      genderMatched = false;
    }
  }

  // If no explicit voice matches the requested gender (common on single-voice Android/Chrome),
  // apply safe pitch & rate differentiation so Male & Female modes sound distinct.
  const singleVoiceAdaptation = !genderMatched;
  const defaultPitch = gender === 'male' ? (singleVoiceAdaptation ? 0.78 : 0.92) : 1.12;
  const defaultRate = gender === 'male' ? (singleVoiceAdaptation ? 0.96 : 1.0) : 1.03;

  let effectivePitch = requestedPitch ?? defaultPitch;
  let effectiveRate = requestedRate ?? defaultRate;

  // If user selected Male/Female and only 1 neutral/opposite voice exists, nudge pitch if it stayed at neutral 1.0
  if (singleVoiceAdaptation) {
    if (gender === 'male' && effectivePitch >= 0.88) {
      effectivePitch = 0.78;
    } else if (gender === 'female' && effectivePitch <= 1.04) {
      effectivePitch = 1.12;
    }
  }

  effectivePitch = Math.max(0.5, Math.min(2, Number(effectivePitch.toFixed(2))));
  effectiveRate = Math.max(0.6, Math.min(1.6, Number(effectiveRate.toFixed(2))));

  return {
    voice: chosen,
    lang: chosen?.lang || 'ru-RU',
    genderMatched,
    singleVoiceAdaptation,
    effectivePitch,
    effectiveRate,
    label: chosen
      ? `${chosen.name} (${chosen.lang})`
      : 'Системный голос по умолчанию (ru-RU)',
  };
}

export function pickBestVoice(
  gender: AgentVoiceGender,
  preferredUri?: string,
): SpeechSynthesisVoice | null {
  return pickBestVoiceDetailed(gender, preferredUri).voice;
}

/**
 * Unlocks both Web Speech Synthesis and HTMLAudioElement synchronously inside a user gesture
 * (click / pointerup / submit / hold-release), preventing autoplay blocks after `await fetch()`.
 */
export function unlockSpeechSynthesis(): void {
  if (typeof window === 'undefined') return;

  if (isTtsSupported()) {
    try {
      window.speechSynthesis.resume();
      if (!speechUnlocked) {
        const primer = new SpeechSynthesisUtterance(' ');
        primer.volume = 0;
        primer.rate = 1;
        primer.lang = 'ru-RU';
        activeUtterances.add(primer);
        const cleanup = () => {
          activeUtterances.delete(primer);
        };
        primer.onend = cleanup;
        primer.onerror = cleanup;
        // Safety cleanup in case browser never fires onend for a space
        window.setTimeout(cleanup, 1200);
        window.speechSynthesis.speak(primer);
        speechUnlocked = true;
      }
      // Kick voice loading early on gesture
      void waitForVoices(3000);
    } catch {
      // Ignore unlock errors on restricted browsers
    }
  }

  // Also unlock a reusable HTMLAudioElement for server TTS WAV fallback
  if (!audioUnlocked && typeof Audio !== 'undefined') {
    try {
      if (!sharedAudioEl) {
        sharedAudioEl = new Audio();
        sharedAudioEl.preload = 'auto';
      }
      // Tiny valid silent WAV (44-byte header + 2 bytes of zero PCM)
      sharedAudioEl.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      sharedAudioEl.muted = true;
      const p = sharedAudioEl.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (sharedAudioEl) {
            sharedAudioEl.pause();
            sharedAudioEl.muted = false;
            sharedAudioEl.currentTime = 0;
          }
          audioUnlocked = true;
        }).catch(() => {
          if (sharedAudioEl) sharedAudioEl.muted = false;
        });
      } else {
        sharedAudioEl.muted = false;
        audioUnlocked = true;
      }
    } catch {
      // Ignore HTMLAudio unlock errors
    }
  }

  // Unlock shared Web AudioContext synchronously for zero-latency ZIP blob/buffer playback
  if (typeof AudioContext !== 'undefined' || typeof (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext !== 'undefined') {
    try {
      const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!sharedAudioCtx) {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === 'suspended') {
        void sharedAudioCtx.resume().catch(() => {});
      }
    } catch {
      // Ignore AudioContext restriction errors
    }
  }

  emitDiagnostics({ speechUnlocked });
}

/**
 * Strips Markdown, code blocks, links, URLs, HTML/JSON tags, and emojis before TTS,
 * and expands common NetGuard Russian units (мл, ккал, г, кг, %, etc.).
 */
export function sanitizeTextForSpeech(raw: string): string {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{[^{}]*"type"\s*:[^{}]*\}/g, ' ')
    .replace(/[*_#~>|\\]+/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\uFE0F\u200D]/g, '')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return expandUnitsForSpeech(cleaned);
}

/**
 * Splits long answers into <=175-char chunks to avoid Chrome SpeechSynthesis stall bugs.
 */
export function splitIntoSpeechChunks(text: string, maxLen = MAX_CHUNK_LEN): string[] {
  if (text.length <= maxLen) return text ? [text] : [];

  const sentences = text.match(/[^.!?\n]+[.!?\n]*/g) ?? [text];
  const chunks: string[] = [];
  let current = '';

  const pushOversized = (part: string) => {
    const words = part.trim().split(/\s+/);
    let buf = '';
    for (const w of words) {
      if (!buf) {
        buf = w;
      } else if (buf.length + 1 + w.length <= maxLen) {
        buf += ` ${w}`;
      } else {
        chunks.push(buf);
        buf = w;
      }
    }
    if (buf) chunks.push(buf);
  };

  for (const rawSentence of sentences) {
    const s = rawSentence.trim();
    if (!s) continue;
    if (s.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushOversized(s);
    } else if (!current) {
      current = s;
    } else if (current.length + 1 + s.length <= maxLen) {
      current += ` ${s}`;
    } else {
      chunks.push(current);
      current = s;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function clearTimers(): void {
  if (pendingTimerId !== null) {
    window.clearTimeout(pendingTimerId);
    pendingTimerId = null;
  }
  if (startWatchdogId !== null) {
    window.clearTimeout(startWatchdogId);
    startWatchdogId = null;
  }
  if (resumeKeepAliveId !== null) {
    window.clearInterval(resumeKeepAliveId);
    resumeKeepAliveId = null;
  }
}

function cleanupServerAudio(): void {
  if (activeServerAbort) {
    activeServerAbort.abort();
    activeServerAbort = null;
  }
  if (sharedAudioEl) {
    try {
      sharedAudioEl.pause();
      sharedAudioEl.onplay = null;
      sharedAudioEl.onended = null;
      sharedAudioEl.onerror = null;
    } catch {
      // Ignore audio pause errors
    }
  }
  if (activeAudioUrl) {
    if (activeAudioUrlOwned) {
      URL.revokeObjectURL(activeAudioUrl);
    }
    activeAudioUrl = null;
    activeAudioUrlOwned = false;
  }
}

export function releaseMicrophoneForSpeech(abort = false): boolean {
  if (!activeRecognitionCtrl) return false;
  const ctrl = activeRecognitionCtrl;
  activeRecognitionCtrl = null;
  lastMicReleaseAt = Date.now();
  try {
    if (abort) ctrl.abort();
    else ctrl.stop();
  } catch {
    // Ignore stop errors
  }
  return true;
}

export function stopSpeaking(): void {
  playbackGeneration += 1;
  clearTimers();
  cleanupServerAudio();
  activeUtterances.clear();

  if (isTtsSupported()) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore cancel errors
    }
  }

  emitDiagnostics({ status: 'idle', fallbackActive: false, lastEvent: 'stopped' });
}

export interface SpeakOptions {
  gender: AgentVoiceGender;
  preset?: AgentPresetId;
  voiceUri?: string;
  pitch?: number;
  rate?: number;
  volume?: number; // 0.1..1
  engine?: AgentTtsEngine;
  voicePackId?: string;
  audioPackMode?: AgentAudioPackMode;
  externalTtsUrl?: string;
  onnxSpeakerId?: number;
  animeTuner?: AnimeTunerConfig;
  alyaMode?: boolean;
  reactionCategory?: VoiceReactionCategory;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string, code: string) => void;
}

function getOrCreateSharedAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Decodes an audio Blob via the singleton AudioContext, applies the WSOLA tempo-preserving
 * pitch shifter + Anime Presence EQ when active, and returns a processed WAV Blob + DSP timing.
 * Falls back transparently to the original Blob if decoding fails.
 */
async function maybeApplyAnimeTunerToBlob(
  blob: Blob,
  tuner?: AnimeTunerConfig,
): Promise<{ blob: Blob; dspMs: number; tuned: boolean }> {
  if (!tuner) return { blob, dspMs: 0, tuned: false };
  const safe = clampAnimeTuner(tuner);
  if (!isAnimeTunerActive(safe)) return { blob, dspMs: 0, tuned: false };
  const ctx = getOrCreateSharedAudioCtx();
  if (!ctx) return { blob, dspMs: 0, tuned: false };

  try {
    const rawBuf = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(rawBuf.slice(0));
    const len = audioBuf.length;
    const mono = new Float32Array(len);
    if (audioBuf.numberOfChannels === 1) {
      mono.set(audioBuf.getChannelData(0));
    } else {
      const chCount = audioBuf.numberOfChannels;
      for (let ch = 0; ch < chCount; ch += 1) {
        const data = audioBuf.getChannelData(ch);
        for (let i = 0; i < len; i += 1) mono[i] += data[i] / chCount;
      }
    }
    const { samples, dspMs } = processPcmWithAnimeTuner(mono, audioBuf.sampleRate, safe);
    const wavBuf = encodeMonoWavBuffer(samples, audioBuf.sampleRate);
    return { blob: new Blob([wavBuf], { type: 'audio/wav' }), dspMs, tuned: true };
  } catch {
    return { blob, dspMs: 0, tuned: false };
  }
}

function base64ToBlob(b64: string, mimeType: string): Blob {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

// Bounded in-memory LRU cache for short server TTS clips (Tier 0 replies replay in 0–20 ms!)
const serverTtsCache = new Map<string, { blob: Blob; voice: string }>();
const MAX_SERVER_TTS_CACHE = 40;

function splitServerPrefetchChunks(text: string): string[] {
  // First chunk <= 100 chars so audio begins ASAP while chunk 2 prefetches in background
  const raw = splitIntoSpeechChunks(text, 165);
  if (raw.length === 0) return [];
  const first = raw[0];
  if (first.length <= 100) return raw;
  const softCut = first.slice(0, 100).lastIndexOf(',');
  const spaceCut = softCut > 40 ? softCut + 1 : first.slice(0, 100).lastIndexOf(' ');
  if (spaceCut > 30) {
    return [first.slice(0, spaceCut).trim(), first.slice(spaceCut).trim(), ...raw.slice(1)];
  }
  return raw;
}

async function fetchServerTtsChunk(
  chunk: string,
  options: SpeakOptions,
  signal: AbortSignal,
  extra?: { provider?: 'auto' | 'edge_neural' | 'gemini_tts'; lang?: 'ru-RU' | 'ja-JP' },
): Promise<{ blob: Blob; voice: string; synthMs: number; dspMs: number; provider: string; cached: boolean }> {
  const provider = extra?.provider ?? 'auto';
  const lang = extra?.lang ?? 'ru-RU';
  const tuner = options.animeTuner ? clampAnimeTuner(options.animeTuner) : undefined;
  const tunerSig = tuner ? `${tuner.semitones.toFixed(1)}_${tuner.tempo.toFixed(2)}_${tuner.eq}` : 'raw';
  const key = `${provider}::${lang}::${options.gender}::${options.preset ?? 'default'}::${tunerSig}::${chunk}`;
  const hit = serverTtsCache.get(key);
  if (hit) {
    serverTtsCache.delete(key);
    serverTtsCache.set(key, hit);
    return { blob: hit.blob, voice: hit.voice, synthMs: 0, dspMs: 0, provider, cached: true };
  }

  const ssml = tuner ? tunerToSsmlProsody(tuner) : undefined;
  const t0 = performance.now();
  const res = await fetch('/api/agent/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: chunk,
      gender: options.gender,
      preset: options.preset,
      provider,
      lang,
      pitchPct: ssml?.pitchPct,
      ratePct: ssml?.ratePct,
    }),
    signal,
  });

  const payload = (await res.json().catch(() => ({}))) as {
    audioBase64?: string;
    mimeType?: string;
    voice?: string;
    provider?: string;
    durationMs?: number;
    edgeFailed?: boolean;
    error?: string;
    code?: string;
  };

  if (!res.ok || !payload.audioBase64) {
    if (provider === 'edge_neural' || payload.edgeFailed || payload.code === 'EDGE_UNAVAILABLE') {
      tripEdgeNeural(payload.error || `Edge Neural HTTP ${res.status}`);
    }
    throw new Error(payload.error || `Серверный TTS вернул HTTP ${res.status}.`);
  }

  const rawBlob = base64ToBlob(payload.audioBase64, payload.mimeType || 'audio/wav');
  // For Gemini TTS (or when server didn't apply pitch shift), run real WSOLA Anime Tuner + EQ!
  const shouldTuneLocally = payload.provider !== 'edge_neural' && Boolean(tuner && isAnimeTunerActive(tuner));
  const processed = shouldTuneLocally
    ? await maybeApplyAnimeTunerToBlob(rawBlob, tuner)
    : { blob: rawBlob, dspMs: 0, tuned: false };

  const voice = payload.voice || 'auto';
  if (chunk.length <= 120) {
    if (serverTtsCache.size >= MAX_SERVER_TTS_CACHE) {
      const oldest = serverTtsCache.keys().next().value;
      if (oldest) serverTtsCache.delete(oldest);
    }
    serverTtsCache.set(key, { blob: processed.blob, voice });
  }
  return {
    blob: processed.blob,
    voice,
    synthMs: payload.durationMs ?? Math.round(performance.now() - t0),
    dspMs: processed.dspMs,
    provider: payload.provider || provider,
    cached: false,
  };
}

async function playViaServerTts(
  cleanText: string,
  options: SpeakOptions,
  gen: number,
  reasonPrefix?: string,
  provider: 'auto' | 'edge_neural' | 'gemini_tts' = 'auto',
  onHardFailFallback?: (reason: string) => void,
): Promise<boolean> {
  const overallStart = performance.now();
  const volume = Math.max(0.1, Math.min(1, options.volume ?? 1));
  const chunks = splitServerPrefetchChunks(cleanText);
  if (chunks.length === 0) {
    options.onEnd?.();
    return false;
  }

  const isEdge = provider === 'edge_neural';
  emitDiagnostics({
    engineUsed: isEdge ? 'edge_neural' : 'server',
    status: 'loading',
    volumePct: Math.round(volume * 100),
    activeVoiceName: isEdge ? 'ru-RU-SvetlanaNeural' : 'Gemini 3.8 Flash Lite TTS',
    activeVoiceLang: 'ru-RU',
    prepMs: Math.round(performance.now() - overallStart),
    synthesisMs: 0,
    dspMs: 0,
    startMs: 0,
    lastEvent: reasonPrefix ? `${reasonPrefix} → ${isEdge ? 'Edge Neural' : 'серверный TTS'}…` : `потоковый ${isEdge ? 'Edge Neural' : 'TTS'} (${chunks.length} ч.)…`,
    lastError: null,
  });

  const controller = new AbortController();
  activeServerAbort = controller;

  try {
    // Prefetch queue: kick off chunk 0 right away; chunk i+1 downloads while chunk i plays!
    let nextPromise: Promise<{ blob: Blob; voice: string; synthMs: number; dspMs: number; provider: string; cached: boolean }> | null =
      fetchServerTtsChunk(chunks[0], options, controller.signal, { provider });
    let startedAny = false;

    for (let i = 0; i < chunks.length; i += 1) {
      if (gen !== playbackGeneration) return false;
      const chunkStart = performance.now();
      const current = await nextPromise!;
      if (gen !== playbackGeneration) return false;

      // Start prefetching chunk i+1 immediately in background!
      if (i + 1 < chunks.length) {
        nextPromise = fetchServerTtsChunk(chunks[i + 1], options, controller.signal, { provider });
      } else {
        nextPromise = null;
      }

      const url = URL.createObjectURL(current.blob);
      const ok = await new Promise<boolean>((resolve) => {
        if (gen !== playbackGeneration) {
          URL.revokeObjectURL(url);
          resolve(false);
          return;
        }
        if (activeAudioUrl && activeAudioUrlOwned) {
          URL.revokeObjectURL(activeAudioUrl);
        }
        activeAudioUrl = url;
        activeAudioUrlOwned = true;
        if (!sharedAudioEl) sharedAudioEl = new Audio();
        const audio = sharedAudioEl;
        audio.src = url;
        audio.volume = volume;
        // WSOLA Anime Tuner already applies tempo without chipmunk pitch distortion!
        audio.playbackRate =
          current.provider === 'edge_neural' || (options.animeTuner && isAnimeTunerActive(options.animeTuner))
            ? 1
            : Math.max(0.7, Math.min(1.4, options.rate ?? 1));
        audio.muted = false;

        audio.onplay = () => {
          if (gen !== playbackGeneration) return;
          const startMs = Math.round(performance.now() - chunkStart);
          emitDiagnostics({
            engineUsed: current.provider === 'edge_neural' ? 'edge_neural' : 'server',
            status: 'speaking',
            activeVoiceName: `${current.provider === 'edge_neural' ? 'Edge Neural' : 'Gemini TTS'} (${current.voice})${current.cached ? ' · кэш' : ''}`,
            activePackName: '—',
            prepMs: Math.max(0, Math.round(performance.now() - overallStart) - current.synthMs - current.dspMs),
            synthesisMs: current.synthMs,
            dspMs: current.dspMs,
            startMs,
            lastEvent: `speaking (чанк ${i + 1}/${chunks.length}${current.cached ? ', кэш' : ''})`,
            lastError: null,
          });
          if (!startedAny) {
            startedAny = true;
            options.onStart?.();
          }
        };

        audio.onended = () => {
          if (activeAudioUrl === url) {
            URL.revokeObjectURL(url);
            activeAudioUrl = null;
            activeAudioUrlOwned = false;
          }
          resolve(gen === playbackGeneration);
        };

        audio.onerror = () => {
          if (activeAudioUrl === url) {
            URL.revokeObjectURL(url);
            activeAudioUrl = null;
            activeAudioUrlOwned = false;
          }
          resolve(false);
        };

        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch((err: unknown) => {
            if (activeAudioUrl === url) {
              URL.revokeObjectURL(url);
              activeAudioUrl = null;
              activeAudioUrlOwned = false;
            }
            if (err instanceof DOMException && err.name === 'NotAllowedError') {
              emitDiagnostics({
                status: 'error',
                lastEvent: 'ERROR: not-allowed',
                lastError: 'Браузер заблокировал автовоспроизведение (NotAllowedError).',
              });
              options.onError?.('Браузер заблокировал автовоспроизведение (NotAllowedError).', 'not-allowed');
            }
            resolve(false);
          });
        }
      });

      if (!ok) {
        if (gen === playbackGeneration) options.onEnd?.();
        return false;
      }
    }

    if (gen === playbackGeneration) {
      emitDiagnostics({ status: 'completed', lastEvent: 'completed (server prefetch OK)' });
      options.onEnd?.();
    }
    return true;
  } catch (err: unknown) {
    if (gen !== playbackGeneration) return false;
    if (err instanceof DOMException && err.name === 'AbortError') return false;
    const msg = err instanceof Error ? err.message : 'Ошибка запроса к серверному TTS.';
    if (onHardFailFallback) {
      onHardFailFallback(msg);
      return false;
    }
    emitDiagnostics({
      status: 'error',
      lastEvent: 'ERROR: server-tts-failed',
      lastError: msg,
    });
    options.onError?.(msg, 'server-tts-failed');
    options.onEnd?.();
    return false;
  } finally {
    if (activeServerAbort === controller) {
      activeServerAbort = null;
    }
  }
}

async function playAudioUrlOnSharedEl(
  url: string,
  ownedUrl: boolean,
  options: {
    volume: number;
    rate?: number;
    gen: number;
    engineUsed: VoiceDiagEngine;
    voiceLabel: string;
    packName: string;
    synthesisMs: number;
    onStart?: () => void;
    onEnded?: () => void;
    onError?: (err: Error) => void;
  },
): Promise<boolean> {
  if (options.gen !== playbackGeneration) return false;
  cleanupServerAudio();
  activeAudioUrl = url;
  activeAudioUrlOwned = ownedUrl;

  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
  }
  const audio = sharedAudioEl;
  audio.src = url;
  audio.volume = Math.max(0.1, Math.min(1, options.volume));
  audio.playbackRate = Math.max(0.7, Math.min(1.4, options.rate ?? 1));
  audio.muted = false;

  return new Promise<boolean>((resolve) => {
    audio.onplay = () => {
      if (options.gen !== playbackGeneration) return;
      emitDiagnostics({
        engineUsed: options.engineUsed,
        status: 'speaking',
        activeVoiceName: options.voiceLabel,
        activePackName: options.packName,
        synthesisMs: options.synthesisMs,
        volumePct: Math.round(audio.volume * 100),
        lastEvent: `playing (${options.engineUsed}${options.synthesisMs > 0 ? `, ${options.synthesisMs} мс` : ''})`,
        lastError: null,
      });
      options.onStart?.();
    };

    audio.onended = () => {
      if (options.gen !== playbackGeneration) {
        resolve(false);
        return;
      }
      cleanupServerAudio();
      emitDiagnostics({
        status: 'completed',
        lastEvent: `completed (${options.engineUsed} OK)`,
      });
      options.onEnded?.();
      resolve(true);
    };

    audio.onerror = () => {
      if (options.gen !== playbackGeneration) {
        resolve(false);
        return;
      }
      cleanupServerAudio();
      options.onError?.(new Error('Не удалось декодировать или воспроизвести аудио из голосового пакета.'));
      resolve(false);
    };

    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err: unknown) => {
        if (options.gen !== playbackGeneration) {
          resolve(false);
          return;
        }
        cleanupServerAudio();
        options.onError?.(err instanceof Error ? err : new Error('NotAllowedError'));
        resolve(false);
      });
    }
  });
}

function pickClipFromPack(pack: VoicePackRecord, preferred?: VoiceReactionCategory): string | null {
  const tryOrder: VoiceReactionCategory[] = preferred
    ? [preferred, 'confirm', 'greeting', 'proactive', 'other', 'thinking', 'error']
    : ['greeting', 'confirm', 'proactive', 'other', 'thinking', 'error'];

  for (const cat of tryOrder) {
    const list = pack.categories?.[cat];
    if (list && list.length > 0) {
      const idx = Math.floor(Math.random() * list.length);
      return list[idx];
    }
  }
  const anyAudio = pack.files.find((f) => f.kind === 'audio');
  return anyAudio?.path ?? null;
}

async function waitMicCooldown(micWasActive: boolean): Promise<void> {
  const sinceMic = Date.now() - lastMicReleaseAt;
  const micWait = micWasActive ? MIC_COOLDOWN_MS : (sinceMic < MIC_COOLDOWN_MS ? MIC_COOLDOWN_MS - sinceMic : 0);
  if (micWait > 0) {
    await new Promise<void>((r) => window.setTimeout(r, micWait));
  }
}

/**
 * Plays a short reaction clip from an audio-pack `.zip` (e.g., greeting, confirm, thinking, error, proactive).
 * Returns `true` if a clip was played, `false` if no matching pack/clip exists.
 */
export async function playVoicePackReaction(
  category: VoiceReactionCategory,
  options: {
    voicePackId?: string;
    volume?: number;
    rate?: number;
    onStart?: () => void;
    onEnd?: () => void;
  },
): Promise<boolean> {
  if (!options.voicePackId) return false;
  await hydrateVoicePacks();
  const pack = getVoicePackById(options.voicePackId);
  if (!pack || pack.audioCount === 0) return false;

  const list = pack.categories?.[category];
  if (!list || list.length === 0) return false;
  const clipPath = list[Math.floor(Math.random() * list.length)];
  const url = await getVoicePackBlobUrl(pack.id, clipPath);
  if (!url) return false;

  const micWasActive = releaseMicrophoneForSpeech(true);
  playbackGeneration += 1;
  const gen = playbackGeneration;
  await waitMicCooldown(micWasActive);
  if (gen !== playbackGeneration) return false;

  return playAudioUrlOnSharedEl(url, false, {
    volume: options.volume ?? 1,
    rate: options.rate ?? 1,
    gen,
    engineUsed: 'zip_audiopack',
    voiceLabel: clipPath.split('/').pop() ?? clipPath,
    packName: pack.name,
    synthesisMs: 0,
    onStart: options.onStart,
    onEnded: options.onEnd,
    onError: () => options.onEnd?.(),
  });
}

/**
 * Plays a preview test for any installed `.zip` voice pack card (`▶ Тест`).
 */
export async function previewVoicePack(
  packId: string,
  options: {
    gender: AgentVoiceGender;
    preset?: AgentPresetId;
    volume?: number;
    rate?: number;
    pitch?: number;
    speakerId?: number;
    externalTtsUrl?: string;
    animeTuner?: AnimeTunerConfig;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (msg: string) => void;
  },
): Promise<boolean> {
  await hydrateVoicePacks();
  const pack = getVoicePackById(packId);
  if (!pack) {
    options.onError?.('Голосовой пакет не найден в IndexedDB.');
    return false;
  }

  const samplePhrase = `Привет! Проверка голосового пакета «${pack.name}». Я готов к работе в NetGuard.`;

  if (pack.type === 'onnx') {
    return speakText(samplePhrase, {
      ...options,
      engine: 'zip_onnx',
      voicePackId: pack.id,
      onnxSpeakerId: options.speakerId,
      onError: (msg) => options.onError?.(msg),
    });
  }

  if (pack.type === 'external_required') {
    if (options.externalTtsUrl && validateExternalTtsUrl(options.externalTtsUrl)) {
      return speakText(samplePhrase, {
        ...options,
        engine: 'external_tts',
        voicePackId: pack.id,
        externalTtsUrl: options.externalTtsUrl,
        onError: (msg) => options.onError?.(msg),
      });
    }
    if (pack.audioCount > 0) {
      return speakText(samplePhrase, {
        ...options,
        engine: 'zip_audiopack',
        voicePackId: pack.id,
        audioPackMode: 'pack_only',
        onError: (msg) => options.onError?.(msg),
      });
    }
    const msg = 'Для этого RVC/PyTorch архива укажите URL внешнего TTS/RVC-сервера в расширенных настройках.';
    emitDiagnostics({
      engineUsed: 'none',
      activePackName: pack.name,
      status: 'error',
      lastEvent: 'ERROR: external-endpoint-required',
      lastError: msg,
    });
    options.onError?.(msg);
    return false;
  }

  return speakText(samplePhrase, {
    ...options,
    engine: 'zip_audiopack',
    voicePackId: pack.id,
    audioPackMode: 'pack_only',
    onError: (msg) => options.onError?.(msg),
  });
}

function formatTtsErrorCode(code: string): string {
  switch (code) {
    case 'not-allowed':
      return 'Браузер заблокировал автовоспроизведение (not-allowed). Нажмите на кнопку 🔊 вручную или проверьте права звука.';
    case 'audio-busy':
      return 'Аудиоустройство занято (audio-busy). Закройте звонки/видео или попробуйте снова.';
    case 'synthesis-unavailable':
      return 'В браузере/ОС недоступен синтезатор речи (synthesis-unavailable).';
    case 'synthesis-failed':
      return 'Движок речи дал сбой (synthesis-failed). Проверьте системные языковые пакеты или включите серверный TTS.';
    case 'network':
      return 'Сетевая ошибка облачного голоса браузера (network).';
    case 'language-unavailable':
    case 'voice-unavailable':
      return `Русский голос не установлен в системе (${code}).`;
    case 'timeout-no-start':
      return 'Браузер не запустил озвучку (onstart не пришёл за 2.2 с). Возможно, в ОС нет голосов или вкладка заглушена.';
    default:
      return `Ошибка озвучки (${code}).`;
  }
}

/**
 * Plays a short `[jp: ...]` anime interjection via Kokoro/JP pack if installed,
 * or browser `ja-JP` voice if present. Returns silently without error if unavailable.
 */
async function playJapaneseInterjection(jpText: string, options: SpeakOptions, gen: number): Promise<void> {
  if (gen !== playbackGeneration || !jpText.trim()) return;
  await hydrateVoicePacks();
  const jpPack = findInstalledJapaneseVoicePack();
  if (jpPack?.type === 'onnx' && jpPack.onnxModelPath) {
    try {
      const res = await synthesizeWithOnnxPack(jpPack, jpText, {
        speakerId: 0,
        rate: options.rate,
        animeTuner: options.animeTuner,
      });
      if (gen !== playbackGeneration) return;
      const url = URL.createObjectURL(res.blob);
      await playAudioUrlOnSharedEl(url, true, {
        volume: options.volume ?? 1,
        rate: 1,
        gen,
        engineUsed: 'zip_onnx',
        voiceLabel: `${jpPack.name} [JP]`,
        packName: jpPack.name,
        synthesisMs: res.synthesisMs,
      });
      return;
    } catch {
      // Safe silent fallback
    }
  }

  // Optional browser `ja-JP` voice fallback (no error if OS lacks JP voice)
  if (isTtsSupported()) {
    const jpVoice = readSystemVoices().find((v) => /^ja([-_]|$)/i.test(v.lang));
    if (jpVoice && gen === playbackGeneration) {
      await new Promise<void>((resolve) => {
        try {
          const u = new SpeechSynthesisUtterance(jpText);
          u.voice = jpVoice;
          u.lang = jpVoice.lang;
          u.pitch = Math.min(1.6, 1.15);
          u.rate = 1.05;
          u.volume = Math.max(0.1, Math.min(1, options.volume ?? 1));
          const done = () => {
            activeUtterances.delete(u);
            resolve();
          };
          u.onend = done;
          u.onerror = done;
          activeUtterances.add(u);
          window.setTimeout(done, 2500);
          window.speechSynthesis.speak(u);
        } catch {
          resolve();
        }
      });
    }
  }
}

/**
 * Unified Voice Provider Router (`zip_onnx` | `edge_neural` | `zip_audiopack` | `external_tts` | `server` | `browser` | `auto`)
 * with Auto-Fallback, WSOLA Anime Tuner DSP, Alya RU+JP interjection queue, STT mic release cooldown, and live diagnostics.
 */
export function speakText(text: string, options: SpeakOptions): boolean {
  // Handle Alya Mode `[jp: Ara~]` interjections seamlessly when present
  const hasJpTags = /\[jp:\s*[^\]]+\]/i.test(text);
  if (hasJpTags) {
    if (!options.alyaMode) {
      return speakText(stripJpTags(text), { ...options, alyaMode: false });
    }
    const segments = parseAlyaSegments(text);
    if (segments.length === 0) {
      options.onEnd?.();
      return false;
    }
    if (segments.some((s) => s.kind === 'jp')) {
      const parentGen = playbackGeneration + 1;
      void (async () => {
        let startedAny = false;
        for (let i = 0; i < segments.length; i += 1) {
          const seg = segments[i];
          if (seg.kind === 'jp') {
            await playJapaneseInterjection(seg.text, options, playbackGeneration);
          } else {
            await new Promise<void>((resolve) => {
              speakText(seg.text, {
                ...options,
                alyaMode: false,
                onStart: () => {
                  if (!startedAny) {
                    startedAny = true;
                    options.onStart?.();
                  }
                },
                onEnd: () => resolve(),
                onError: (msg, code) => {
                  options.onError?.(msg, code);
                  resolve();
                },
              });
            });
          }
          if (i === 0 && playbackGeneration < parentGen) break;
        }
        options.onEnd?.();
      })();
      return true;
    }
  }

  const clean = sanitizeTextForSpeech(stripJpTags(text));
  if (!clean) {
    options.onEnd?.();
    return false;
  }

  // Stop any previous playback & release microphone if it was active
  const micWasActive = releaseMicrophoneForSpeech(true);
  playbackGeneration += 1;
  const gen = playbackGeneration;
  clearTimers();
  cleanupServerAudio();
  activeUtterances.clear();

  const engine: AgentTtsEngine = options.engine ?? 'auto';
  const volume = Math.max(0.1, Math.min(1, options.volume ?? 1));

  // Helper: seamless Auto-Fallback to local Piper Irina (+ Anime Tuner) or browser/server TTS
  const fallbackToSystem = (reason: string, packName: string) => {
    if (gen !== playbackGeneration) return;
    emitDiagnostics({
      status: 'fallback',
      fallbackActive: true,
      activePackName: packName,
      lastEvent: `fallback → системный/Gemini TTS (${reason})`,
      lastError: reason,
    });
    startBrowserOrServer(clean, { ...options, engine: 'auto' }, gen, micWasActive, true);
  };

  // Route 0: Microsoft Edge Neural (`ru-RU-SvetlanaNeural`) with 3.5s fast fail & session circuit breaker
  if (engine === 'edge_neural') {
    const trip = isEdgeNeuralTripped();
    if (trip.tripped) {
      emitDiagnostics({ edgeTripped: true });
      const irina = getVoicePackById(BUILTIN_IRINA_PACK_ID);
      if (irina?.onnxModelPath) {
        return speakText(clean, { ...options, engine: 'zip_onnx', voicePackId: irina.id, alyaMode: false });
      }
      fallbackToSystem(trip.reason || 'Edge Neural временно отключён на сессию', 'Edge Neural');
      return true;
    }

    void (async () => {
      await waitMicCooldown(micWasActive);
      if (gen !== playbackGeneration) return;
      await playViaServerTts(
        clean,
        options,
        gen,
        undefined,
        'edge_neural',
        (edgeErr) => {
          emitDiagnostics({ edgeTripped: true });
          const irina = getVoicePackById(BUILTIN_IRINA_PACK_ID);
          if (irina?.onnxModelPath) {
            emitDiagnostics({
              status: 'fallback',
              fallbackActive: true,
              lastEvent: `fallback Edge → Piper Ирина (${edgeErr})`,
              lastError: edgeErr,
            });
            speakText(clean, { ...options, engine: 'zip_onnx', voicePackId: irina.id, alyaMode: false });
          } else {
            fallbackToSystem(edgeErr, 'Edge Neural');
          }
        },
      );
    })();
    return true;
  }

  // Route 1: Imported `.zip` / built-in ONNX / Piper neural voice (with in-worker WSOLA Anime Tuner!)
  if (engine === 'zip_onnx' && options.voicePackId) {
    void (async () => {
      await waitMicCooldown(micWasActive);
      await hydrateVoicePacks();
      if (gen !== playbackGeneration) return;
      const pack = getVoicePackById(options.voicePackId);
      if (!pack || !pack.onnxModelPath) {
        fallbackToSystem('ONNX-пакет не найден или не содержит .onnx', pack?.name ?? '—');
        return;
      }

      emitDiagnostics({
        engineUsed: 'zip_onnx',
        activePackName: pack.name,
        activeVoiceName: pack.name,
        status: 'loading',
        fallbackActive: false,
        dspMs: 0,
        lastEvent: 'ONNX/WASM синтез + Аниме-тюнер…',
        lastError: null,
      });

      try {
        const res = await synthesizeWithOnnxPack(pack, clean, {
          speakerId: options.onnxSpeakerId,
          rate: options.rate,
          animeTuner: options.animeTuner,
        });
        if (gen !== playbackGeneration) return;
        const url = URL.createObjectURL(res.blob);
        const startT0 = performance.now();
        await playAudioUrlOnSharedEl(url, true, {
          volume,
          rate: 1, // Tempo & pitch already applied via WSOLA inside ONNX worker!
          gen,
          engineUsed: 'zip_onnx',
          voiceLabel: `${pack.name}${res.cached ? ' (кэш)' : ''}`,
          packName: pack.name,
          synthesisMs: res.synthesisMs,
          onStart: () => {
            emitDiagnostics({
              prepMs: res.prepMs,
              synthesisMs: res.synthesisMs,
              dspMs: res.dspMs,
              startMs: Math.round(performance.now() - startT0),
            });
            options.onStart?.();
          },
          onEnded: options.onEnd,
          onError: (err) => fallbackToSystem(err.message, pack.name),
        });
      } catch (err: unknown) {
        fallbackToSystem(
          err instanceof Error ? err.message : 'Ошибка ONNX-синтеза',
          pack.name,
        );
      }
    })();
    return true;
  }

  // Route 2: Imported `.zip` Audio-Pack (reaction clip or combo clip → TTS)
  if (engine === 'zip_audiopack' && options.voicePackId) {
    void (async () => {
      const prepT0 = performance.now();
      await waitMicCooldown(micWasActive);
      await hydrateVoicePacks();
      if (gen !== playbackGeneration) return;
      const pack = getVoicePackById(options.voicePackId);
      if (!pack || pack.audioCount === 0) {
        fallbackToSystem('Аудио-пак не найден или не содержит аудиофайлов', pack?.name ?? '—');
        return;
      }

      const clipPath = pickClipFromPack(pack, options.reactionCategory);
      const url = clipPath ? await getVoicePackBlobUrl(pack.id, clipPath) : null;
      if (!url || !clipPath) {
        fallbackToSystem('Не удалось извлечь сэмпл из хранилища', pack.name);
        return;
      }

      const prepMs = Math.round(performance.now() - prepT0);
      const startT0 = performance.now();
      const mode = options.audioPackMode ?? 'combo';
      const clipLabel = clipPath.split('/').pop() ?? clipPath;
      const shouldChainTts = mode === 'combo' && clean.length > 0 && !options.reactionCategory;

      await playAudioUrlOnSharedEl(url, false, {
        volume,
        rate: options.rate ?? 1,
        gen,
        engineUsed: 'zip_audiopack',
        voiceLabel: clipLabel,
        packName: pack.name,
        synthesisMs: 0,
        onStart: () => {
          emitDiagnostics({
            prepMs,
            synthesisMs: 0,
            startMs: Math.round(performance.now() - startT0),
          });
          options.onStart?.();
        },
        onEnded: () => {
          if (shouldChainTts && gen === playbackGeneration) {
            startBrowserOrServer(clean, { ...options, engine: 'auto' }, gen, false, false);
          } else {
            options.onEnd?.();
          }
        },
        onError: (err) => fallbackToSystem(err.message, pack.name),
      });
    })();
    return true;
  }

  // Route 3: External local/cloud RVC / TTS HTTP endpoint (with fast session circuit breaker!)
  if (engine === 'external_tts') {
    const endpoint = options.externalTtsUrl ?? '';
    if (!validateExternalTtsUrl(endpoint)) {
      emitDiagnostics({ externalTripped: false });
      fallbackToSystem('URL внешнего RVC/TTS-сервера не настроен — пропуск без ожидания', 'Внешний сервер');
      return true;
    }
    const trip = isExternalEndpointTripped(endpoint);
    if (trip.tripped) {
      emitDiagnostics({ externalTripped: true });
      fallbackToSystem(trip.reason || 'Внешний сервер отключён на эту сессию (fast-fallback)', 'Внешний сервер');
      return true;
    }

    void (async () => {
      const prepT0 = performance.now();
      await waitMicCooldown(micWasActive);
      await hydrateVoicePacks();
      if (gen !== playbackGeneration) return;
      const pack = getVoicePackById(options.voicePackId);
      const controller = new AbortController();
      activeServerAbort = controller;

      emitDiagnostics({
        engineUsed: 'external_tts',
        activePackName: pack?.name ?? 'Внешний сервер',
        activeVoiceName: 'Внешний RVC/TTS',
        status: 'loading',
        fallbackActive: false,
        externalTripped: false,
        lastEvent: 'запрос внешнего TTS/RVC…',
        lastError: null,
      });

      try {
        const res = await synthesizeWithExternalEndpoint(endpoint, clean, {
          packId: pack?.id,
          packName: pack?.name,
          speakerId: options.onnxSpeakerId,
          rate: options.rate,
          pitch: options.pitch,
          signal: controller.signal,
        });
        if (gen !== playbackGeneration) return;
        const url = URL.createObjectURL(res.blob);
        const startT0 = performance.now();
        await playAudioUrlOnSharedEl(url, true, {
          volume,
          rate: 1,
          gen,
          engineUsed: 'external_tts',
          voiceLabel: pack?.name ?? 'Внешний RVC/TTS',
          packName: pack?.name ?? 'Внешний сервер',
          synthesisMs: res.synthesisMs,
          onStart: () => {
            emitDiagnostics({
              prepMs: Math.max(0, Math.round(performance.now() - prepT0) - res.synthesisMs),
              synthesisMs: res.synthesisMs,
              startMs: Math.round(performance.now() - startT0),
            });
            options.onStart?.();
          },
          onEnded: options.onEnd,
          onError: (err) => fallbackToSystem(err.message, pack?.name ?? 'Внешний сервер'),
        });
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        emitDiagnostics({ externalTripped: true });
        fallbackToSystem(err instanceof Error ? err.message : 'Ошибка внешнего TTS/RVC', pack?.name ?? 'Внешний сервер');
      } finally {
        if (activeServerAbort === controller) activeServerAbort = null;
      }
    })();
    return true;
  }

  // Routes 4 & 5: Server Gemini HD TTS or Browser SpeechSynthesis (with Auto fallback)
  startBrowserOrServer(clean, options, gen, micWasActive, false);
  return true;
}

function startBrowserOrServer(
  clean: string,
  options: SpeakOptions,
  gen: number,
  micWasActive: boolean,
  isFallback: boolean,
): void {
  const engine: AgentTtsEngine = options.engine ?? 'auto';
  const volume = Math.max(0.1, Math.min(1, options.volume ?? 1));

  if (!isFallback) {
    emitDiagnostics({ activePackName: '—', fallbackActive: false, synthesisMs: 0 });
  }

  // If user explicitly picked Server HD TTS
  if (engine === 'server') {
    void playViaServerTts(clean, options, gen);
    return;
  }

  // If SpeechSynthesis API is completely missing
  if (!isTtsSupported()) {
    if (engine === 'auto') {
      void playViaServerTts(clean, options, gen, 'SpeechSynthesis отсутствует');
      return;
    }
    const msg = 'SpeechSynthesis API не поддерживается этим браузером.';
    emitDiagnostics({
      engineUsed: 'none',
      status: 'error',
      lastEvent: 'ERROR: api-unsupported',
      lastError: msg,
    });
    options.onError?.(msg, 'api-unsupported');
    options.onEnd?.();
    return;
  }

  const synth = window.speechSynthesis;
  const wasBusy = synth.speaking || synth.pending;
  if (wasBusy) {
    try {
      synth.cancel();
    } catch {
      // Ignore cancel errors
    }
  }

  // Calculate delay: mic release cooldown (180ms) or cancel settle delay (60ms)
  const sinceMic = Date.now() - lastMicReleaseAt;
  const micWait = micWasActive ? MIC_COOLDOWN_MS : (sinceMic < MIC_COOLDOWN_MS ? MIC_COOLDOWN_MS - sinceMic : 0);
  const delayMs = Math.max(wasBusy ? CANCEL_DELAY_MS : 0, micWait);

  emitDiagnostics({
    engineUsed: 'browser',
    status: 'loading',
    volumePct: Math.round(volume * 100),
    lastEvent: delayMs > 0 ? `ожидание аудиоканала (${delayMs} мс)…` : 'подготовка голоса…',
    lastError: null,
  });

  const startBrowserQueue = async () => {
    if (gen !== playbackGeneration) return;

    // Wait briefly for voices if empty (never blocks speaking even if 0 returned!)
    const voices = readSystemVoices().length > 0 ? readSystemVoices() : await waitForVoices(1200);
    if (gen !== playbackGeneration) return;

    const counts = getVoiceCounts();
    const sel = pickBestVoiceDetailed(
      options.gender,
      options.voiceUri,
      options.pitch,
      options.rate,
    );

    emitDiagnostics({
      totalVoices: counts.total,
      ruVoicesCount: counts.ru,
      activeVoiceName: sel.voice ? sel.voice.name : 'Системный (по умолчанию)',
      activeVoiceLang: sel.lang,
      genderMatched: sel.genderMatched,
      singleVoiceAdaptation: sel.singleVoiceAdaptation,
      volumePct: Math.round(volume * 100),
      pitch: sel.effectivePitch,
      rate: sel.effectiveRate,
      engineUsed: 'browser',
    });

    // If literally 0 voices in OS/browser and engine === 'auto', fall back straight to Gemini TTS
    if (voices.length === 0 && engine === 'auto') {
      void playViaServerTts(clean, options, gen, '0 голосов в браузере');
      return;
    }

    const chunks = splitIntoSpeechChunks(clean, MAX_CHUNK_LEN);
    let chunkIndex = 0;
    let startedAny = false;
    let failed = false;

    const clearWatchdog = () => {
      if (startWatchdogId !== null) {
        window.clearTimeout(startWatchdogId);
        startWatchdogId = null;
      }
    };

    const failAndMaybeFallback = (code: string) => {
      if (failed || gen !== playbackGeneration) return;
      failed = true;
      clearWatchdog();
      if (resumeKeepAliveId !== null) {
        window.clearInterval(resumeKeepAliveId);
        resumeKeepAliveId = null;
      }
      activeUtterances.clear();

      // Cancel stuck synth queue safely
      try {
        if (synth.speaking || synth.pending) synth.cancel();
      } catch {
        // Ignore
      }

      const humanMsg = formatTtsErrorCode(code);
      if (engine === 'auto') {
        void playViaServerTts(clean, options, gen, `ERROR ${code}`);
        return;
      }

      emitDiagnostics({
        status: 'error',
        lastEvent: `ERROR: ${code}`,
        lastError: humanMsg,
      });
      options.onError?.(humanMsg, code);
      options.onEnd?.();
    };

    // Chrome/Edge keep-alive: every 10s briefly pause()/resume() to prevent mid-sentence silence bug
    resumeKeepAliveId = window.setInterval(() => {
      if (gen !== playbackGeneration) {
        if (resumeKeepAliveId !== null) {
          window.clearInterval(resumeKeepAliveId);
          resumeKeepAliveId = null;
        }
        return;
      }
      try {
        if (synth.speaking) {
          synth.pause();
          synth.resume();
        }
      } catch {
        // Ignore
      }
    }, 10000);

    const speakNextChunk = () => {
      if (gen !== playbackGeneration || failed) return;
      if (chunkIndex >= chunks.length) {
        clearWatchdog();
        if (resumeKeepAliveId !== null) {
          window.clearInterval(resumeKeepAliveId);
          resumeKeepAliveId = null;
        }
        emitDiagnostics({
          status: 'completed',
          lastEvent: 'completed (onend OK)',
          lastError: null,
        });
        options.onEnd?.();
        return;
      }

      const chunk = chunks[chunkIndex];
      chunkIndex += 1;

      try {
        const utter = new SpeechSynthesisUtterance(chunk);
        if (sel.voice) {
          utter.voice = sel.voice;
        }
        utter.lang = sel.lang;
        utter.pitch = sel.effectivePitch;
        utter.rate = sel.effectiveRate;
        utter.volume = volume;

        // CRITICAL: keep strong reference so Chrome GC cannot kill the utterance
        activeUtterances.add(utter);

        utter.onstart = () => {
          if (gen !== playbackGeneration) {
            activeUtterances.delete(utter);
            return;
          }
          clearWatchdog();
          if (!startedAny) {
            startedAny = true;
            emitDiagnostics({
              status: 'speaking',
              lastEvent: `speaking (onstart OK, чанк ${chunkIndex}/${chunks.length})`,
              lastError: null,
            });
            options.onStart?.();
          } else {
            emitDiagnostics({
              status: 'speaking',
              lastEvent: `speaking (чанк ${chunkIndex}/${chunks.length})`,
            });
          }
        };

        utter.onend = () => {
          activeUtterances.delete(utter);
          if (gen !== playbackGeneration || failed) return;
          speakNextChunk();
        };

        utter.onerror = (event) => {
          activeUtterances.delete(utter);
          if (gen !== playbackGeneration || failed) return;
          const code = event.error || 'unknown';
          if (code === 'canceled' || code === 'interrupted') {
            return;
          }
          failAndMaybeFallback(code);
        };

        if (chunkIndex === 1) {
          startWatchdogId = window.setTimeout(() => {
            if (!startedAny && !failed && gen === playbackGeneration) {
              failAndMaybeFallback('timeout-no-start');
            }
          }, START_WATCHDOG_MS);
        }

        synth.resume();
        synth.speak(utter);
      } catch {
        failAndMaybeFallback('speak-exception');
      }
    };

    speakNextChunk();
  };

  if (delayMs > 0) {
    pendingTimerId = window.setTimeout(() => {
      pendingTimerId = null;
      void startBrowserQueue();
    }, delayMs);
  } else {
    void startBrowserQueue();
  }
}

// ---------- Streaming TTS Sentence Queue ----------

const streamingQueue: string[] = [];
let streamingActive = false;
let streamingOptions: SpeakOptions | null = null;
let streamingCursor = 0;

export function resetStreamingSpeech(): void {
  streamingQueue.length = 0;
  streamingActive = false;
  streamingOptions = null;
  streamingCursor = 0;
}

function drainStreamingQueue(): void {
  if (streamingActive || streamingQueue.length === 0 || !streamingOptions) return;
  const nextSentence = streamingQueue.shift()!;
  const opts = streamingOptions;
  streamingActive = true;
  speakText(nextSentence, {
    ...opts,
    onStart: () => opts.onStart?.(),
    onEnd: () => {
      streamingActive = false;
      if (streamingQueue.length > 0) {
        drainStreamingQueue();
      } else {
        opts.onEnd?.();
      }
    },
    onError: (msg, code) => {
      streamingActive = false;
      streamingQueue.length = 0;
      opts.onError?.(msg, code);
    },
  });
}

/**
 * Feeds growing `reply_delta` text from SSE into TTS: speaks each completed sentence
 * immediately while the rest of the JSON response is still generating!
 */
export function feedStreamingSpeechDelta(fullReplyPrefix: string, options: SpeakOptions): void {
  if (!options) return;
  streamingOptions = options;
  const unseen = fullReplyPrefix.slice(streamingCursor);
  // Look for complete sentence boundary (. ! ? followed by space)
  const boundaryRe = /^(.*?[.!?])(?:\s+|$)/;
  let remaining = unseen;
  while (remaining.length > 0) {
    const m = remaining.match(boundaryRe);
    if (!m) break;
    const sentence = m[1].trim();
    const consumed = m[0].length;
    // Wait until a real chunk (>= 12 chars) is complete
    if (sentence.length >= 12) {
      streamingCursor += consumed;
      remaining = remaining.slice(consumed);
      streamingQueue.push(sentence);
      drainStreamingQueue();
    } else {
      break;
    }
  }
}

export function finishStreamingSpeech(finalText: string, options: SpeakOptions): void {
  streamingOptions = options;
  const tail = finalText.slice(streamingCursor).trim();
  if (tail.length > 0) {
    streamingCursor = finalText.length;
    streamingQueue.push(tail);
    drainStreamingQueue();
  } else if (!streamingActive && streamingQueue.length === 0 && streamingCursor === 0) {
    // Nothing was streamed yet; speak the whole final text normally
    speakText(finalText, options);
  }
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

  // Stop TTS before opening the mic so the mic does not record the agent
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
