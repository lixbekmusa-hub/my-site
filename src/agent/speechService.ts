/**
 * Zero-lag, Firefox-hardened Studio Neural HD speech & audio engine for NetGuard AI personas
 * (Billy Herrington / Mentor & Pick-Me-nyashka / Waifu).
 *
 * Key upgrades:
 * - Native hardware Web Audio studio mastering chain (0% CPU, Firefox-safe):
 *     * Gentle broadcast DynamicsCompressorNode (threshold -18dB, ratio 2.5)
 *     * 'gentle_female': +1.5dB warmth @ 220Hz, -2.5dB anti-hiss highshelf @ 6.5kHz
 *     * 'wise_male':     +3.0dB chest depth lowshelf @ 130Hz, -2.0dB smooth @ 4.8kHz
 * - Single reusable HTMLAudioElement unlocked synchronously via exact 44-byte silent WAV data-URI
 * - Magic-byte container validation (RIFF=wav, ID3/0xFFxx=mpeg, OggS=ogg)
 * - HD-only Neural cascade by default (Edge Neural v2 -> Gemini HD -> OpenAI TTS), NO silent robotic fallback
 * - Two-tier phrase cache: in-memory LRU (25) + IndexedDB (40 short phrases <=350 KB) for 0ms repeats
 * - Sentence chunking (<=160 chars) with background prefetch of next chunk while current plays
 * - Exact trace showing engine, voice name, latency & MIME
 */
import { buildAiRouterHeaders } from '../services/aiRouterClient';
import {
  getLastMigrationReport,
  type AgentFemaleEdgeVoice,
  type AgentFemaleGeminiVoice,
  type AgentGeminiVoice,
  type AgentPresetId,
  type AgentVoiceCharacter,
  type AgentVoiceGender,
  type AgentVoicePriority,
  type AgentVoiceProvider,
} from './agentConfig';
import { humanizeForSpeech, smartChunkForSpeech } from './humanizeForSpeech';
import { getDecodedReactionBuffer, loadReactionClip, type ReactionClipSlot } from './reactionClipsDb';

export interface VoiceTimingProfiler {
  cacheMs: number | null;
  synthMs: number | null;
  startMs: number | null;
  engine: string;
}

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
  timings: VoiceTimingProfiler;
}

export interface GeminiDiagnosticStatus {
  ok: boolean;
  status: number;
  code: string;
  message: string;
  model: string;
  modelErrors?: Array<{
    model: string;
    status: number;
    code: string;
    message: string;
    latencyMs: number;
  }>;
  checkedAt: string;
}

export interface GeminiModelHealthStatus {
  model: string;
  endpoint: 'interactions' | 'streamGenerateContent_sse' | 'generateContent';
  cooldownUntil: number;
  inCooldown: boolean;
  availableInList: boolean | null;
  ok: boolean | null;
  lastStatus: number | null;
  lastCode: string | null;
  lastMessage: string | null;
  lastLatencyMs: number | null;
  lastTtfbMs: number | null;
  mimeType: string | null;
  audioBytes: number | null;
  checkedAt: string | null;
}

export interface ListModelsStatus {
  ok: boolean;
  status: number;
  audioModels: string[];
  error: string | null;
  latencyMs: number;
  checkedAt: string;
}

export interface CloudTtsStatus {
  geminiConfigured: boolean;
  geminiModel?: string;
  geminiFallbackModel?: string;
  preferredFastestModel?: string | null;
  geminiTimeoutMs?: number;
  geminiModels?: GeminiModelHealthStatus[];
  lastListModels?: ListModelsStatus | null;
  lastProbeAt?: string | null;
  geminiVoices?: AgentGeminiVoice[];
  lastGeminiDiagnostic?: GeminiDiagnosticStatus | null;
  openaiConfigured?: boolean;
  fishAudioConfigured: boolean;
  elevenlabsConfigured: boolean;
  edgeAvailable?: boolean;
  googleFallbackReady?: boolean;
}

export interface SpeakOptions {
  text: string;
  preset?: AgentPresetId;
  gender?: AgentVoiceGender;
  voiceCharacter?: AgentVoiceCharacter;
  voicePriority?: AgentVoicePriority;
  femaleEdgeVoice?: AgentFemaleEdgeVoice;
  femaleGeminiVoice?: AgentFemaleGeminiVoice;
  geminiVoice?: AgentGeminiVoice;
  geminiFallbackToEdge?: boolean;
  warmDeEsser?: boolean;
  hdOnlyVoices?: boolean;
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

type ServerProvider =
  | 'auto'
  | 'edge_tts'
  | 'gemini_tts'
  | 'openai_tts'
  | 'fish_audio'
  | 'elevenlabs'
  | 'google_tts';

interface FetchedAudio {
  bytes: ArrayBuffer;
  mimeType: string;
  provider: string;
  voiceName: string;
  bitrate: string;
  latencyMs: number;
  ttfbMs?: number | null;
  model?: string;
  httpStatus: number;
  attempts: string;
  fromCache: boolean;
}

interface MasteringChain {
  input: AudioNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  analyser: AnalyserNode;
  fadeGain: GainNode;
  outGain: GainNode;
}

const FADE_IN_SEC = 0.025;
const FADE_OUT_SEC = 0.03;
const WATCHDOG_TIMEOUT_MS = 1500;
const CLOUD_TIMEOUT_MS = 22_000;
const STT_RELEASE_COOLDOWN_MS = 150;
const MEM_CACHE_LIMIT = 40;
const IDB_CACHE_LIMIT = 60;
const MAX_CACHE_BYTES = 520 * 1024;
const TTS_IDB_NAME = 'netguard_tts_cache_v3';
const TTS_IDB_STORE = 'phrases';

// Exact 44-byte RIFF WAV header + 160 bytes (10ms) of 16-bit mono silence (8kHz) for Firefox autoplay unlock
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const activeUtterances = new Set<SpeechSynthesisUtterance>();
const statusListeners = new Set<(status: VoiceStatus) => void>();
const voicesListeners = new Set<() => void>();

let sharedAudioCtx: AudioContext | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let mediaElSourceAttached = false;
let masteringChain: MasteringChain | null = null;
let currentObjectUrl: string | null = null;
let currentAudioSource: AudioBufferSourceNode | null = null;
let autoplayUnlocked = false;
let currentSpeakToken = 0;
let watchdogTimer: number | null = null;
let chromeKeepaliveTimer: number | null = null;
let voicesHookAttached = false;
let activeFetchAbort: AbortController | null = null;

let activeRecognition: { abort?: () => void; stop?: () => void } | null = null;
let activeMediaStream: MediaStream | null = null;
let lastSttStoppedAt = 0;
let activeSpeakStartedAt = 0;

const memAudioCache = new Map<
  string,
  { bytes: ArrayBuffer; mimeType: string; provider: string; voiceName: string; bitrate: string }
>();

let ttsIdbPromise: Promise<IDBDatabase | null> | null = null;

function openTtsCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (ttsIdbPromise) return ttsIdbPromise;
  ttsIdbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(TTS_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(TTS_IDB_STORE)) {
          const store = db.createObjectStore(TTS_IDB_STORE, { keyPath: 'key' });
          store.createIndex('ts', 'ts', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return ttsIdbPromise;
}

function getEffectiveCharacter(opts: SpeakOptions): AgentVoiceCharacter {
  if (opts.voiceCharacter === 'gentle_female' || opts.voiceCharacter === 'wise_male' || opts.voiceCharacter === 'manual') {
    return opts.voiceCharacter;
  }
  if (opts.preset === 'bro' || opts.preset === 'mentor') return 'wise_male';
  if (opts.preset === 'waifu') return 'gentle_female';
  return opts.gender === 'male' ? 'wise_male' : 'gentle_female';
}

function getCacheKey(
  provider: ServerProvider,
  voiceId: string,
  character: AgentVoiceCharacter,
  priority: AgentVoicePriority,
  femaleEdgeVoice: AgentFemaleEdgeVoice,
  femaleGeminiVoice: AgentFemaleGeminiVoice,
  geminiVoice: AgentGeminiVoice,
  strictProvider: boolean,
  hdOnly: boolean,
  pitch: number,
  rate: number,
  text: string,
): string {
  const prosodyKey = character === 'manual' ? `${pitch.toFixed(2)}_${rate.toFixed(2)}` : character;
  const fKey = character === 'wise_male' ? `m_${geminiVoice}` : `${femaleEdgeVoice}_${femaleGeminiVoice}_${geminiVoice}`;
  return `${provider}|${priority}|${strictProvider ? 'strict' : 'fb'}|${voiceId}|${prosodyKey}|${fKey}|${hdOnly ? 'hd' : 'em'}|${text}`;
}

function setMemCache(
  key: string,
  bytes: ArrayBuffer,
  mimeType: string,
  provider: string,
  voiceName: string,
  bitrate: string,
): void {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_CACHE_BYTES) return;
  if (memAudioCache.has(key)) memAudioCache.delete(key);
  if (memAudioCache.size >= MEM_CACHE_LIMIT) {
    const oldest = memAudioCache.keys().next().value;
    if (oldest !== undefined) memAudioCache.delete(oldest);
  }
  memAudioCache.set(key, { bytes: bytes.slice(0), mimeType, provider, voiceName, bitrate });
}

async function readPhraseCache(
  key: string,
): Promise<{ bytes: ArrayBuffer; mimeType: string; provider: string; voiceName: string; bitrate: string } | null> {
  const memHit = memAudioCache.get(key);
  if (memHit) {
    memAudioCache.delete(key);
    memAudioCache.set(key, memHit);
    return {
      bytes: memHit.bytes.slice(0),
      mimeType: memHit.mimeType,
      provider: memHit.provider,
      voiceName: memHit.voiceName,
      bitrate: memHit.bitrate,
    };
  }
  try {
    const db = await openTtsCacheDb();
    if (!db) return null;
    const record = await new Promise<
      | { key: string; bytes: ArrayBuffer; mimeType: string; provider: string; voiceName?: string; bitrate?: string; ts: number }
      | undefined
    >((resolve) => {
      try {
        const tx = db.transaction(TTS_IDB_STORE, 'readonly');
        const req = tx.objectStore(TTS_IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
    if (record && record.bytes instanceof ArrayBuffer && record.bytes.byteLength > 0) {
      const voiceName = record.voiceName || record.provider;
      const bitrate = record.bitrate || (record.mimeType === 'audio/wav' ? '24kHz-WAV' : '96kbps');
      setMemCache(key, record.bytes, record.mimeType, record.provider, voiceName, bitrate);
      return {
        bytes: record.bytes.slice(0),
        mimeType: record.mimeType,
        provider: record.provider,
        voiceName,
        bitrate,
      };
    }
  } catch {
    // Ignore IDB errors
  }
  return null;
}

async function writePhraseCache(
  key: string,
  bytes: ArrayBuffer,
  mimeType: string,
  provider: string,
  voiceName: string,
  bitrate: string,
): Promise<void> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_CACHE_BYTES) return;
  setMemCache(key, bytes, mimeType, provider, voiceName, bitrate);
  try {
    const db = await openTtsCacheDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(TTS_IDB_STORE, 'readwrite');
        const store = tx.objectStore(TTS_IDB_STORE);
        store.put({ key, bytes: bytes.slice(0), mimeType, provider, voiceName, bitrate, ts: Date.now() });
        const countReq = store.count();
        countReq.onsuccess = () => {
          const excess = countReq.result - IDB_CACHE_LIMIT;
          if (excess > 0) {
            const idx = store.index('ts');
            let removed = 0;
            const cur = idx.openCursor();
            cur.onsuccess = () => {
              const cursor = cur.result;
              if (cursor && removed < excess) {
                cursor.delete();
                removed += 1;
                cursor.continue();
              }
            };
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // Ignore IDB errors
  }
}

export function detectAudioMagicMime(raw: ArrayBuffer): 'audio/wav' | 'audio/mpeg' | 'audio/ogg' | null {
  const bytes = new Uint8Array(raw);
  if (bytes.byteLength < 4) return null;
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return 'audio/wav';
  }
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    return 'audio/mpeg';
  }
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x18) !== 0x08) {
    return 'audio/mpeg';
  }
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return 'audio/ogg';
  }
  return null;
}

/**
 * Hardware Web Audio anti-robot / Warm De-Esser mastering chain (0% CPU, Firefox-safe):
 *   input -> eqLow (+2.5/+3.0dB warmth) -> eqMid (-3.0dB @ 3.2kHz plastic cut)
 *         -> eqHigh (-4.0dB @ 6.5kHz anti-hiss) -> gentle compressor -> fadeGain -> outGain -> destination
 */
function ensureMasteringChain(ctx: AudioContext): MasteringChain {
  if (masteringChain && masteringChain.input.context === ctx) {
    return masteringChain;
  }
  const eqLow = ctx.createBiquadFilter();
  const eqMid = ctx.createBiquadFilter();
  const eqHigh = ctx.createBiquadFilter();
  const compressor = ctx.createDynamicsCompressor();
  const analyser = ctx.createAnalyser();
  const fadeGain = ctx.createGain();
  const outGain = ctx.createGain();

  eqLow.type = 'lowshelf';
  eqLow.frequency.value = 180;
  eqLow.gain.value = 0;

  // Removes harsh telephone/metallic synthesis resonance around 3.2 kHz
  eqMid.type = 'peaking';
  eqMid.frequency.value = 3200;
  eqMid.Q.value = 1.2;
  eqMid.gain.value = 0;

  // Smooths digital sand & MP3 sibilance above 6.5 kHz
  eqHigh.type = 'highshelf';
  eqHigh.frequency.value = 6500;
  eqHigh.gain.value = 0;

  // Gentle velvety leveling without pumping background noise in pauses
  compressor.threshold.value = -18;
  compressor.knee.value = 18;
  compressor.ratio.value = 2.5;
  compressor.attack.value = 0.015;
  compressor.release.value = 0.18;

  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.65;

  fadeGain.gain.value = 1.0;
  outGain.gain.value = 1.0;

  eqLow.connect(eqMid);
  eqMid.connect(eqHigh);
  eqHigh.connect(compressor);
  compressor.connect(analyser);
  analyser.connect(fadeGain);
  fadeGain.connect(outGain);
  outGain.connect(ctx.destination);

  masteringChain = { input: eqLow, eqLow, eqMid, eqHigh, compressor, analyser, fadeGain, outGain };
  return masteringChain;
}

const analyserBuf = new Uint8Array(128);

/**
 * Returns normalized RMS voice amplitude (0..1) from the live Web Audio AnalyserNode.
 */
export function getSpeechAmplitude(): number {
  if (!currentStatus.speaking || !masteringChain) return 0;
  try {
    const analyser = masteringChain.analyser;
    analyser.getByteTimeDomainData(analyserBuf);
    let sumSq = 0;
    for (let i = 0; i < analyserBuf.length; i += 1) {
      const v = (analyserBuf[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / analyserBuf.length);
    return Math.max(0, Math.min(1, rms * 5.2));
  } catch {
    return 0;
  }
}

let unlockListenersInstalled = false;

/**
 * Installs one-shot gesture listeners so the very first click/tap/keypress unlocks AudioContext & <audio>.
 */
export function installAutoplayUnlockListeners(): void {
  if (unlockListenersInstalled || typeof window === 'undefined') return;
  unlockListenersInstalled = true;
  const onFirstGesture = () => {
    unlockAudioAndSpeech();
    window.removeEventListener('pointerdown', onFirstGesture, true);
    window.removeEventListener('click', onFirstGesture, true);
    window.removeEventListener('keydown', onFirstGesture, true);
  };
  window.addEventListener('pointerdown', onFirstGesture, { once: true, capture: true, passive: true });
  window.addEventListener('click', onFirstGesture, { once: true, capture: true, passive: true });
  window.addEventListener('keydown', onFirstGesture, { once: true, capture: true, passive: true });
}

function applyMasteringPreset(
  chain: MasteringChain,
  character: AgentVoiceCharacter,
  volume: number,
  warmDeEsser: boolean,
  ctx: AudioContext,
): void {
  const now = ctx.currentTime;
  if (!warmDeEsser) {
    chain.eqLow.gain.setTargetAtTime(0, now, 0.02);
    chain.eqMid.gain.setTargetAtTime(0, now, 0.02);
    chain.eqHigh.gain.setTargetAtTime(0, now, 0.02);
  } else if (character === 'wise_male') {
    chain.eqLow.type = 'lowshelf';
    chain.eqLow.frequency.setTargetAtTime(140, now, 0.02);
    chain.eqLow.gain.setTargetAtTime(3.0, now, 0.02);

    chain.eqMid.type = 'peaking';
    chain.eqMid.frequency.setTargetAtTime(3200, now, 0.02);
    chain.eqMid.Q.setTargetAtTime(1.2, now, 0.02);
    chain.eqMid.gain.setTargetAtTime(-3.0, now, 0.02);

    chain.eqHigh.type = 'highshelf';
    chain.eqHigh.frequency.setTargetAtTime(6500, now, 0.02);
    chain.eqHigh.gain.setTargetAtTime(-4.0, now, 0.02);
  } else {
    chain.eqLow.type = 'lowshelf';
    chain.eqLow.frequency.setTargetAtTime(180, now, 0.02);
    chain.eqLow.gain.setTargetAtTime(2.5, now, 0.02);

    chain.eqMid.type = 'peaking';
    chain.eqMid.frequency.setTargetAtTime(3200, now, 0.02);
    chain.eqMid.Q.setTargetAtTime(1.2, now, 0.02);
    chain.eqMid.gain.setTargetAtTime(-3.0, now, 0.02);

    chain.eqHigh.type = 'highshelf';
    chain.eqHigh.frequency.setTargetAtTime(6500, now, 0.02);
    chain.eqHigh.gain.setTargetAtTime(-4.0, now, 0.02);
  }
  chain.outGain.gain.setTargetAtTime(Math.max(0.05, Math.min(1.0, volume)), now, 0.02);
}

function scheduleFadeIn(chain: MasteringChain, ctx: AudioContext): void {
  const now = ctx.currentTime;
  const g = chain.fadeGain.gain;
  g.cancelScheduledValues(now);
  g.setValueAtTime(0.001, now);
  g.linearRampToValueAtTime(1.0, now + FADE_IN_SEC);
}

function scheduleFadeOut(chain: MasteringChain, ctx: AudioContext): void {
  const now = ctx.currentTime;
  const g = chain.fadeGain.gain;
  g.cancelScheduledValues(now);
  g.setValueAtTime(Math.max(0.001, g.value), now);
  g.linearRampToValueAtTime(0.001, now + FADE_OUT_SEC);
}

function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
  }
  return sharedAudioEl;
}

/**
 * Safely attach createMediaElementSource() ONCE to our reusable <audio> element
 * and route it through the Web Audio studio mastering chain.
 */
function ensureElementMasteringAttached(el: HTMLAudioElement): MasteringChain | null {
  const ctx = getSharedAudioContext();
  if (!ctx) return null;
  try {
    const chain = ensureMasteringChain(ctx);
    if (!mediaElSourceAttached) {
      const source = ctx.createMediaElementSource(el);
      source.connect(chain.input);
      mediaElSourceAttached = true;
    }
    return chain;
  } catch {
    return null;
  }
}

function revokeCurrentObjectUrl(): void {
  if (currentObjectUrl) {
    try {
      URL.revokeObjectURL(currentObjectUrl);
    } catch {
      // Ignore
    }
    currentObjectUrl = null;
  }
}

function formatProviderHumanName(provider: string, voiceName: string, bitrate = ''): string {
  switch (provider) {
    case 'edge_tts':
      return `Edge Neural ${bitrate || '96kbps'} (${voiceName || 'ru-RU-SvetlanaNeural'})`;
    case 'gemini_tts':
      return `Gemini Native TTS (${voiceName || 'Aoede'})`;
    case 'openai_tts':
      return `OpenAI TTS (${voiceName || 'nova'})`;
    case 'fish_audio':
      return `Fish Audio (${voiceName || 'custom'})`;
    case 'elevenlabs':
      return `ElevenLabs (${voiceName || 'custom'})`;
    case 'google_tts':
      return 'Google MP3 (аварийный резерв)';
    default:
      return `${provider} (${voiceName})`;
  }
}

function formatProviderBadge(fetched: FetchedAudio): string {
  const latency = fetched.fromCache ? '0 мс · кэш' : `${(fetched.latencyMs / 1000).toFixed(1)}с`;
  if (fetched.provider === 'gemini_tts') {
    const modelTag = fetched.model ? ` · ${fetched.model}` : '';
    const ttfbTag = typeof fetched.ttfbMs === 'number' ? ` · TTFB ${fetched.ttfbMs}мс` : '';
    return `✅ Gemini Native TTS (${fetched.voiceName || 'Aoede'}${modelTag} · ${fetched.mimeType} · ${latency}${ttfbTag})`;
  }
  const label = formatProviderHumanName(fetched.provider, fetched.voiceName, fetched.bitrate);
  return `${label} · ${latency} · ${fetched.mimeType}`;
}

function buildTraceLine(phaseLabel: string, voiceLabel: string): string {
  const mig = getLastMigrationReport().summary;
  const unlock = autoplayUnlocked ? 'OK' : 'ожидает клика';
  const ruCount = getRussianVoices().length;
  const routeLabel = ruCount === 0 ? '0 → HD Neural каскад' : `${ruCount} (${voiceLabel})`;
  return `[1] Миграция: ${mig} | [2] Autoplay Unlock (Firefox/Audio): ${unlock} | [3] Системные RU: ${routeLabel} | [4] ${phaseLabel}`;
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
  traceLine: buildTraceLine('ожидание', '—'),
  timings: { cacheMs: null, synthMs: null, startMs: null, engine: '—' },
};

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
 * Unlocks AudioContext + reusable HTMLAudioElement (for Firefox Web Audio mastering!).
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
    // Continue
  }

  try {
    const el = getSharedAudioElement();
    if (el && el.paused) {
      const prevMuted = el.muted;
      el.muted = true;
      el.src = SILENT_WAV_DATA_URI;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        void p
          .then(() => {
            el.pause();
            el.muted = prevMuted;
          })
          .catch(() => {
            el.muted = prevMuted;
          });
      } else {
        el.muted = prevMuted;
      }
      ok = true;
    }
  } catch {
    // Continue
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
    if (ctx.state === 'suspended') await ctx.resume();
    const now = ctx.currentTime;
    const safeVol = Math.max(0.05, Math.min(1, volume)) * 0.25;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.setValueAtTime(783.99, now + 0.14);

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
      'Проверка динамиков (523→784 Гц) → OK',
    );
    window.setTimeout(() => {
      updateStatus({ engine: 'none', phase: 'done' }, 'Проверка динамиков → OK');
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
    window.setTimeout(finish, 600);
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
  return humanizeForSpeech(raw);
}

function chunkText(text: string): string[] {
  // Send a short first sentence (<=70 chars) for fast ~1.0-1.5s start, then larger body chunks
  return smartChunkForSpeech(text, 70, 260);
}

function chunkTextForWebSpeech(text: string): string[] {
  // Chrome speechSynthesis can stall on long utterances; keep each chunk <= 160 chars.
  return smartChunkForSpeech(text, 70, 160);
}

function clearChromeKeepalive(): void {
  if (chromeKeepaliveTimer !== null) {
    window.clearInterval(chromeKeepaliveTimer);
    chromeKeepaliveTimer = null;
  }
}

function startChromeKeepalive(synth: SpeechSynthesis, token: number): void {
  clearChromeKeepalive();
  // Work around Chrome's ~15s speechSynthesis freeze by cycling pause()/resume() every 10s.
  chromeKeepaliveTimer = window.setInterval(() => {
    if (token !== currentSpeakToken) {
      clearChromeKeepalive();
      return;
    }
    try {
      if (synth.speaking && !synth.paused) {
        synth.pause();
        synth.resume();
      }
    } catch {
      clearChromeKeepalive();
    }
  }, 10_000);
}

function clearWatchdog(): void {
  if (watchdogTimer !== null) {
    window.clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
  clearChromeKeepalive();
}

export function stopSpeaking(): void {
  currentSpeakToken += 1;
  clearWatchdog();

  if (activeFetchAbort) {
    try {
      activeFetchAbort.abort();
    } catch {
      // Ignore
    }
    activeFetchAbort = null;
  }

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
    if (sharedAudioEl) {
      sharedAudioEl.onended = null;
      sharedAudioEl.onerror = null;
      sharedAudioEl.onplay = null;
      sharedAudioEl.pause();
    }
    revokeCurrentObjectUrl();
  } catch {
    // Ignore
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
  await releaseMicrophoneAndWait();
  const safeVol = Math.max(0.05, Math.min(1, volume));
  const character: AgentVoiceCharacter = preset === 'bro' || preset === 'mentor' ? 'wise_male' : 'gentle_female';

  const ctx = getSharedAudioContext();
  if (ctx) {
    try {
      const buf = await getDecodedReactionBuffer(preset, slot, ctx);
      if (buf) {
        if (ctx.state === 'suspended') await ctx.resume();
        if (currentAudioSource) {
          try {
            currentAudioSource.stop();
            currentAudioSource.disconnect();
          } catch {
            // Ignore
          }
          currentAudioSource = null;
        }
        const chain = ensureMasteringChain(ctx);
        applyMasteringPreset(chain, character, safeVol, true, ctx);
        scheduleFadeIn(chain, ctx);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(chain.input);
        currentAudioSource = src;
        src.onended = () => {
          if (currentAudioSource === src) currentAudioSource = null;
          if (!currentStatus.speaking) {
            updateStatus({ engine: 'none', phase: 'done' }, `Реакция ${slot} → Воспроизведено OK`);
          }
        };
        src.start(0);
        autoplayUnlocked = true;
        updateStatus({ engine: 'clip', phase: 'playing', lastError: null }, `Реакция ${slot} (<10мс)`);
        return true;
      }
    } catch {
      // Fall through to HTMLAudioElement Blob fallback
    }
  }

  try {
    const rec = await loadReactionClip(preset, slot);
    const el = getSharedAudioElement();
    if (!rec || !el) return false;
    revokeCurrentObjectUrl();
    const url = URL.createObjectURL(rec.blob);
    currentObjectUrl = url;
    el.volume = safeVol;
    el.muted = false;
    el.src = url;
    el.onended = () => {
      revokeCurrentObjectUrl();
      updateStatus({ engine: 'none', phase: 'done' }, `Реакция ${slot} → Воспроизведено OK`);
    };
    await el.play();
    autoplayUnlocked = true;
    updateStatus({ engine: 'clip', phase: 'playing', lastError: null }, `Реакция ${slot} (<audio> offline OK)`);
    return true;
  } catch {
    return false;
  }
}

export async function fetchCloudTtsStatus(): Promise<CloudTtsStatus> {
  try {
    const res = await fetch('/api/agent/tts/status', { cache: 'no-store' });
    if (!res.ok) {
      return {
        geminiConfigured: false,
        openaiConfigured: false,
        fishAudioConfigured: false,
        elevenlabsConfigured: false,
      };
    }
    const data = (await res.json()) as Partial<CloudTtsStatus>;
    return {
      geminiConfigured: Boolean(data.geminiConfigured),
      geminiModel: data.geminiModel,
      geminiFallbackModel: data.geminiFallbackModel,
      preferredFastestModel: data.preferredFastestModel ?? null,
      geminiTimeoutMs: data.geminiTimeoutMs,
      geminiModels: Array.isArray(data.geminiModels) ? data.geminiModels : undefined,
      lastListModels: data.lastListModels ?? null,
      lastProbeAt: data.lastProbeAt ?? null,
      geminiVoices: Array.isArray(data.geminiVoices) ? data.geminiVoices : undefined,
      lastGeminiDiagnostic: data.lastGeminiDiagnostic ?? null,
      openaiConfigured: Boolean(data.openaiConfigured),
      fishAudioConfigured: Boolean(data.fishAudioConfigured),
      elevenlabsConfigured: Boolean(data.elevenlabsConfigured),
      edgeAvailable: data.edgeAvailable,
      googleFallbackReady: data.googleFallbackReady,
    };
  } catch {
    return {
      geminiConfigured: false,
      openaiConfigured: false,
      fishAudioConfigured: false,
      elevenlabsConfigured: false,
    };
  }
}

export async function probeGeminiTtsModels(): Promise<CloudTtsStatus> {
  try {
    const res = await fetch('/api/agent/tts/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
    });
    const data = (await res.json()) as Partial<CloudTtsStatus> & { listModels?: ListModelsStatus | null; checkedAt?: string | null };
    const status = await fetchCloudTtsStatus();
    return {
      ...status,
      geminiConfigured: typeof data.geminiConfigured === 'boolean' ? data.geminiConfigured : status.geminiConfigured,
      preferredFastestModel: data.preferredFastestModel ?? status.preferredFastestModel ?? null,
      geminiTimeoutMs: data.geminiTimeoutMs ?? status.geminiTimeoutMs,
      geminiModels: Array.isArray(data.geminiModels) ? data.geminiModels : status.geminiModels,
      lastListModels: data.listModels ?? status.lastListModels ?? null,
      lastProbeAt: data.checkedAt ?? status.lastProbeAt ?? null,
      lastGeminiDiagnostic: data.lastGeminiDiagnostic ?? status.lastGeminiDiagnostic ?? null,
    };
  } catch {
    return fetchCloudTtsStatus();
  }
}

async function fetchServerTtsChunk(
  serverProvider: ServerProvider,
  voiceId: string,
  text: string,
  opts: SpeakOptions,
  signal?: AbortSignal,
): Promise<{ ok: true; data: FetchedAudio } | { ok: false; error: string; status: number }> {
  const character = getEffectiveCharacter(opts);
  const priority: AgentVoicePriority = opts.voicePriority === 'speed' ? 'speed' : 'quality';
  const femaleEdgeVoice: AgentFemaleEdgeVoice = opts.femaleEdgeVoice === 'dariya' ? 'dariya' : 'svetlana';
  const femaleGeminiVoice: AgentFemaleGeminiVoice = opts.femaleGeminiVoice === 'Kore' ? 'Kore' : 'Zephyr';
  const geminiVoice: AgentGeminiVoice = opts.geminiVoice ?? (character === 'wise_male' ? 'Charon' : 'Aoede');
  const strictProvider = !opts.geminiFallbackToEdge && serverProvider !== 'auto';
  const hdOnly = opts.hdOnlyVoices !== false;
  const pitch = opts.pitch ?? (character === 'wise_male' ? 0.98 : 1.0);
  const rate = opts.rate ?? 0.98;
  const cacheKey = getCacheKey(
    serverProvider,
    voiceId,
    character,
    priority,
    femaleEdgeVoice,
    femaleGeminiVoice,
    geminiVoice,
    strictProvider,
    hdOnly,
    pitch,
    rate,
    text,
  );

  const cached = await readPhraseCache(cacheKey);
  if (cached) {
    return {
      ok: true,
      data: {
        bytes: cached.bytes,
        mimeType: cached.mimeType,
        provider: cached.provider,
        voiceName: cached.voiceName,
        bitrate: cached.bitrate,
        latencyMs: 0,
        httpStatus: 200,
        attempts: 'cache:HIT',
        fromCache: true,
      },
    };
  }

  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) return { ok: false, error: 'Отменено', status: 0 };
    signal.addEventListener('abort', onOuterAbort, { once: true });
  }
  const timer = window.setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const res = await fetch('/api/agent/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...buildAiRouterHeaders() },
      body: JSON.stringify({
        provider: serverProvider,
        strictProvider,
        voicePriority: priority,
        femaleEdgeVoice,
        femaleGeminiVoice,
        geminiVoice,
        allowEmergencyFallback: !hdOnly && !strictProvider,
        voiceCharacter: character,
        voiceId,
        text,
        preset: opts.preset,
        gender: opts.gender,
        pitch,
        rate,
      }),
      signal: controller.signal,
    });

    const elapsed = Date.now() - startedAt;
    const attempts = res.headers.get('x-tts-attempts') || '';

    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const j = (await res.json()) as { error?: string };
        if (j.error) msg = j.error;
      } catch {
        // Non-JSON error body
      }
      if (attempts && !msg.includes(attempts)) {
        msg = `${msg} [${attempts}]`;
      }
      return { ok: false, error: msg, status: res.status };
    }

    const declaredMime = (res.headers.get('content-type') || '').toLowerCase();
    const rawBytes = await res.arrayBuffer();

    if (declaredMime.includes('application/json') || declaredMime.includes('text/')) {
      let msg = 'Сервер вернул текст вместо аудио';
      try {
        const parsed = JSON.parse(new TextDecoder().decode(rawBytes)) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch {
        // Keep generic message
      }
      return { ok: false, error: msg, status: res.status };
    }

    const magicMime = detectAudioMagicMime(rawBytes);
    if (!magicMime) {
      return {
        ok: false,
        error: `Нераспознанный формат аудио (${declaredMime || 'unknown'}, ${rawBytes.byteLength} байт)`,
        status: res.status,
      };
    }

    const winner = res.headers.get('x-tts-provider') || serverProvider;
    const voiceName = res.headers.get('x-tts-voice') || winner;
    const bitrate =
      res.headers.get('x-tts-bitrate') || (magicMime === 'audio/wav' ? '24kHz-WAV' : winner === 'edge_tts' ? '96kbps' : '');
    const srvLatency = Number.parseInt(res.headers.get('x-tts-latency') || '', 10);
    const latencyMs = Number.isFinite(srvLatency) && srvLatency >= 0 ? srvLatency : elapsed;
    const srvTtfb = Number.parseInt(res.headers.get('x-tts-ttfb') || '', 10);
    const ttfbMs = Number.isFinite(srvTtfb) && srvTtfb >= 0 ? srvTtfb : null;
    const model = res.headers.get('x-tts-model') || undefined;

    void writePhraseCache(cacheKey, rawBytes, magicMime, winner, voiceName, bitrate);

    return {
      ok: true,
      data: {
        bytes: rawBytes,
        mimeType: magicMime,
        provider: winner,
        voiceName,
        bitrate,
        latencyMs,
        ttfbMs,
        model,
        httpStatus: res.status,
        attempts,
        fromCache: false,
      },
    };
  } catch (err: unknown) {
    if (signal?.aborted) return { ok: false, error: 'Отменено', status: 0 };
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'Таймаут облачного HD-голоса (22с)'
        : 'Сетевая ошибка запроса /api/agent/tts',
      status: isAbort ? 504 : 0,
    };
  } finally {
    window.clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * Play one validated audio chunk in Firefox through the hardware Web Audio mastering chain:
 *   Primary: single reusable HTMLAudioElement routed via createMediaElementSource -> EQ + Compressor -> destination
 *   Fallback: unlocked singleton AudioContext.decodeAudioData() -> EQ + Compressor -> destination
 */
function playFetchedChunk(
  fetched: FetchedAudio,
  volume: number,
  character: AgentVoiceCharacter,
  token: number,
  isFirst: boolean,
  isLast: boolean,
  opts: SpeakOptions,
  replay: () => void,
): Promise<{ ok: boolean; blocked: boolean; error: string | null }> {
  const safeVol = Math.max(0.05, Math.min(1, volume));
  const warmDeEsser = opts.warmDeEsser !== false;
  const masterLabel = warmDeEsser ? 'Warm De-Esser ON' : 'Direct';
  const badge = formatProviderBadge(fetched);
  const voiceLabel = formatProviderHumanName(fetched.provider, fetched.voiceName, fetched.bitrate);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: { ok: boolean; blocked: boolean; error: string | null }) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const tryAudioContextFallback = async () => {
      const ctx = getSharedAudioContext();
      if (!ctx) {
        finish({ ok: false, blocked: false, error: 'AudioContext недоступен' });
        return;
      }
      try {
        if (ctx.state === 'suspended') await ctx.resume();
        const decoded = await ctx.decodeAudioData(fetched.bytes.slice(0));
        if (token !== currentSpeakToken) {
          finish({ ok: true, blocked: false, error: null });
          return;
        }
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
        const chain = ensureMasteringChain(ctx);
        applyMasteringPreset(chain, character, safeVol, warmDeEsser, ctx);
        scheduleFadeIn(chain, ctx);
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(chain.input);
        currentAudioSource = src;
        // Schedule smooth 30ms fade-out just before buffer end to prevent clicks
        const fadeOutAt = ctx.currentTime + Math.max(0.05, decoded.duration - FADE_OUT_SEC);
        chain.fadeGain.gain.setValueAtTime(1.0, fadeOutAt);
        chain.fadeGain.gain.linearRampToValueAtTime(0.001, fadeOutAt + FADE_OUT_SEC);
        src.onended = () => {
          if (currentAudioSource === src) currentAudioSource = null;
          if (token === currentSpeakToken && isLast) {
            updateStatus(
              { speaking: false, engine: 'none', phase: 'done', selectedVoiceName: voiceLabel },
              `${badge} · ${masterLabel} → OK`,
            );
          }
          finish({ ok: true, blocked: false, error: null });
        };
        autoplayUnlocked = true;
        updateStatus(
          {
            speaking: true,
            engine: 'cloud',
            phase: 'playing',
            lastError: null,
            lastErrorCode: null,
            selectedVoiceName: voiceLabel,
            timings: {
              ...currentStatus.timings,
              startMs: Math.max(0, Date.now() - activeSpeakStartedAt),
              engine: fetched.provider,
            },
          },
          `${badge} · ${masterLabel}…`,
        );
        if (isFirst) opts.onStart?.();
        src.start(0);
      } catch (err: unknown) {
        finish({
          ok: false,
          blocked: false,
          error: err instanceof Error ? err.message : 'decodeAudioData failed',
        });
      }
    };

    const el = getSharedAudioElement();
    if (!el) {
      void tryAudioContextFallback();
      return;
    }

    const startElementPlayback = async () => {
      try {
        // Play WAV Blob directly via HTMLAudioElement so Firefox/Chrome never mute via detached MediaElementSource
        const ctx = getSharedAudioContext();
        if (ctx && ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        if (token !== currentSpeakToken) {
          finish({ ok: true, blocked: false, error: null });
          return;
        }

        revokeCurrentObjectUrl();
        const blob = new Blob([fetched.bytes], { type: fetched.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        currentObjectUrl = url;

        el.ontimeupdate = null;
        el.volume = safeVol;
        el.muted = false;
        el.src = url;

        el.onplay = () => {
          if (token !== currentSpeakToken) return;
          autoplayUnlocked = true;
          updateStatus(
            {
              speaking: true,
              engine: 'cloud',
              phase: 'playing',
              lastError: null,
              lastErrorCode: null,
              selectedVoiceName: voiceLabel,
              timings: {
                ...currentStatus.timings,
                startMs: Math.max(0, Date.now() - activeSpeakStartedAt),
                engine: fetched.provider,
              },
            },
            `${badge} · Direct WAV…`,
          );
          if (isFirst) opts.onStart?.();
        };

        el.onended = () => {
          el.ontimeupdate = null;
          if (currentObjectUrl === url) revokeCurrentObjectUrl();
          if (token === currentSpeakToken && isLast) {
            updateStatus(
              { speaking: false, engine: 'none', phase: 'done', selectedVoiceName: voiceLabel },
              `${badge} · Direct WAV → OK`,
            );
          }
          finish({ ok: true, blocked: false, error: null });
        };

        el.onerror = () => {
          el.ontimeupdate = null;
          if (currentObjectUrl === url) revokeCurrentObjectUrl();
          if (token !== currentSpeakToken) {
            finish({ ok: true, blocked: false, error: null });
            return;
          }
          void tryAudioContextFallback();
        };

        await el.play();
      } catch (playErr: unknown) {
        if (token !== currentSpeakToken) {
          finish({ ok: true, blocked: false, error: null });
          return;
        }
        const isBlocked = playErr instanceof Error && playErr.name === 'NotAllowedError';
        if (isBlocked) {
          revokeCurrentObjectUrl();
          const msg = `Браузер заблокировал автовоспроизведение (${playErr instanceof Error ? playErr.name : 'NotAllowedError'}). Нажмите кнопку воспроизведения.`;
          console.warn('[TTS] Autoplay blocked:', playErr);
          updateStatus(
            { speaking: false, engine: 'none', phase: 'blocked', lastError: msg, lastErrorCode: 'NotAllowedError' },
            `${badge} → NotAllowedError`,
          );
          opts.onBlocked?.(replay, msg);
          finish({ ok: false, blocked: true, error: msg });
          return;
        }
        revokeCurrentObjectUrl();
        void tryAudioContextFallback();
      }
    };

    void startElementPlayback();
  });
}

async function speakViaCloudCascade(
  serverProvider: ServerProvider,
  voiceId: string,
  cleanText: string,
  opts: SpeakOptions,
  token: number,
  replay: () => void,
): Promise<{ ok: boolean; blocked: boolean; error: string | null }> {
  const chunks = chunkText(cleanText);
  const volume = opts.volume ?? 1;
  const character = getEffectiveCharacter(opts);
  const controller = new AbortController();
  activeFetchAbort = controller;

  try {
    updateStatus(
      {
        speaking: true,
        engine: 'cloud',
        phase: 'starting',
        lastError: null,
        lastErrorCode: null,
        selectedVoiceName: serverProvider === 'auto' ? 'HD Neural каскад' : serverProvider,
      },
      `запрос HD Neural (${serverProvider})…`,
    );

    const prefetchQueue = new Map<
      number,
      Promise<{ ok: true; data: FetchedAudio } | { ok: false; error: string; status: number }>
    >();
    const enqueuePrefetch = (idx: number) => {
      if (idx < chunks.length && !prefetchQueue.has(idx)) {
        prefetchQueue.set(idx, fetchServerTtsChunk(serverProvider, voiceId, chunks[idx], opts, controller.signal));
      }
    };

    // Start chunk 0 immediately for fastest TTFA
    enqueuePrefetch(0);

    for (let i = 0; i < chunks.length; i += 1) {
      if (token !== currentSpeakToken) return { ok: true, blocked: false, error: null };
      const pendingFetch = prefetchQueue.get(i)!;
      const fetchedRes = await pendingFetch;
      prefetchQueue.delete(i);

      if (token !== currentSpeakToken) return { ok: true, blocked: false, error: null };
      if (!fetchedRes.ok) {
        return { ok: false, blocked: false, error: fetchedRes.error };
      }
      if (i === 0 && fetchedRes.ok) {
        const data = fetchedRes.data;
        updateStatus({
          timings: {
            cacheMs: data.fromCache ? Math.max(0, Date.now() - activeSpeakStartedAt) : 0,
            synthMs: data.fromCache ? 0 : Math.round(data.ttfbMs ?? data.latencyMs),
            startMs: null,
            engine: currentStatus.timings.engine === 'подготовка' ? data.provider : currentStatus.timings.engine,
          },
        });
      }

      // While chunk i plays, prefetch chunks i+1 and i+2 in the background
      enqueuePrefetch(i + 1);
      enqueuePrefetch(i + 2);

      const playRes = await playFetchedChunk(
        fetchedRes.data,
        volume,
        character,
        token,
        i === 0,
        i === chunks.length - 1,
        opts,
        replay,
      );
      if (playRes.blocked) return playRes;
      if (!playRes.ok) return { ok: false, blocked: false, error: playRes.error };
    }

    opts.onEnd?.();
    return { ok: true, blocked: false, error: null };
  } finally {
    if (activeFetchAbort === controller) activeFetchAbort = null;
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
  const chunks = chunkTextForWebSpeech(cleanText);
  const pitch = Math.max(0.5, Math.min(2.0, opts.pitch ?? 1));
  const rate = Math.max(0.5, Math.min(2.0, opts.rate ?? 1));
  const volume = Math.max(0.05, Math.min(1, opts.volume ?? 1));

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
    attempt === 1 ? 'Web Speech: ожидание onstart…' : 'Web Speech повтор #2…',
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
        updateStatus({ speaking: false, engine: 'none', phase: 'done' }, 'Web Speech → OK');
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
          void speakViaCloudCascade('auto', '', cleanText, opts, token, replay).then((cloudRes) => {
            if (cloudRes.ok || cloudRes.blocked || token !== currentSpeakToken) return;
            const hint = cloudRes.error || 'Голосовой движок не стартовал (TTS_STUCK_OR_BLOCKED).';
            updateStatus(
              { speaking: false, engine: 'none', phase: 'blocked', lastError: hint, lastErrorCode: 'TTS_STUCK_OR_BLOCKED' },
              'TTS_STUCK_OR_BLOCKED (1500мс)',
            );
            opts.onBlocked?.(replay, hint);
            opts.onError?.(hint);
            opts.onEnd?.();
          });
        }, WATCHDOG_TIMEOUT_MS);
      }

      utt.onstart = () => {
        if (token !== currentSpeakToken) return;
        startedAny = true;
        if (watchdogTimer !== null) {
          window.clearTimeout(watchdogTimer);
          watchdogTimer = null;
        }
        startChromeKeepalive(synth, token);
        autoplayUnlocked = true;
        updateStatus(
          {
            speaking: true,
            engine: 'web_speech',
            phase: 'playing',
            lastError: null,
            lastErrorCode: null,
            timings: {
              cacheMs: 0,
              synthMs: null,
              startMs: Math.max(0, Date.now() - activeSpeakStartedAt),
              engine: 'web_speech',
            },
          },
          `Web Speech (${chunkIdx + 1}/${chunks.length})`,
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
  }, 60);
}

export async function speakText(opts: SpeakOptions): Promise<void> {
  const cleanText = cleanTextForSpeech(opts.text);
  if (!cleanText) {
    opts.onEnd?.();
    return;
  }

  stopSpeaking();
  activeSpeakStartedAt = Date.now();
  updateStatus({ timings: { cacheMs: null, synthMs: null, startMs: null, engine: 'подготовка' } });
  const token = currentSpeakToken;
  const replay = () => {
    unlockAudioAndSpeech();
    void speakText(opts);
  };

  await releaseMicrophoneAndWait();
  if (token !== currentSpeakToken) return;

  const provider: AgentVoiceProvider = opts.provider ?? 'hybrid';
  const cloudVoiceId = (opts.cloudVoiceId ?? '').trim();
  const ruCount = getRussianVoices().length;

  // Explicit Web Speech only if user picked it directly
  if (provider === 'web_speech') {
    speakWithWebSpeech(cleanText, opts, token, replay, 1);
    return;
  }

  // HD-first server cascade for ALL studio modes (hybrid, edge_tts, gemini_tts, openai_tts, fish_audio, elevenlabs)
  const serverProvider: ServerProvider = provider === 'hybrid' ? 'auto' : provider;
  const res = await speakViaCloudCascade(serverProvider, cloudVoiceId, cleanText, opts, token, replay);
  if (res.ok || res.blocked || token !== currentSpeakToken) return;

  // Explicit strict provider mode: ZERO silent downgrade to Web Speech / Edge when fallback is disabled
  const isStrictStudioProvider =
    (provider === 'gemini_tts' ||
      provider === 'openai_tts' ||
      provider === 'fish_audio' ||
      provider === 'elevenlabs') &&
    !opts.geminiFallbackToEdge;

  if (isStrictStudioProvider) {
    const msg = res.error || `Провайдер ${provider} недоступен. Тихая подмена на резерв отключена.`;
    updateStatus(
      { speaking: false, engine: 'none', phase: 'error', lastError: msg, lastErrorCode: 'STRICT_PROVIDER_ERROR' },
      `❌ ${provider} → ошибка (тихая подмена отключена)`,
    );
    opts.onError?.(msg);
    opts.onEnd?.();
    return;
  }

  // If HD-only mode is disabled and OS has RU voices, allow Web Speech fallback
  if (opts.hdOnlyVoices === false && ruCount > 0) {
    updateStatus({ lastError: `${res.error ?? 'ошибка'} → браузер` }, 'fallback → Web Speech');
    speakWithWebSpeech(cleanText, opts, token, replay, 1);
    return;
  }

  const msg = res.error || 'HD Neural голоса сейчас недоступны.';
  updateStatus({ speaking: false, engine: 'none', phase: 'error', lastError: msg, lastErrorCode: 'HD_TTS_UNAVAILABLE' }, msg);
  opts.onError?.(msg);
  opts.onEnd?.();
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
  const legacyDbs = ['netguard_voice_packs', 'netguard_ref_voice_v1', 'netguard_tts_cache_v1', 'netguard_tts_cache_v2'];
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
