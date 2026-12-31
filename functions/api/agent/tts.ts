/**
 * Server-side Studio Neural HD Russian Voice API proxy for NetGuard AI personas
 * (Billy Herrington / Mentor & Pick-Me-nyashka / Waifu).
 *
 * HD-first natural prosody cascade (Cloudflare Workers + Node.js compatible, ZERO silent robotic downgrade):
 *   - voicePriority = 'quality' (default): Gemini Native Audio HD (WAV 24kHz) -> Edge Neural 96kbps -> OpenAI TTS
 *   - voicePriority = 'speed':             Edge Neural 96kbps -> Gemini Native Audio HD (WAV 24kHz) -> OpenAI TTS
 *   - Edge Neural 96kbps uses clean natural prosody (pitch 0%..-2%, rate -2%..0%) — NO metallic pitch artifacts!
 *   - Optional emergency Google Translate MP3 backup ONLY when caller explicitly sends allowEmergencyFallback: true.
 *
 * All API keys remain strictly server-side. Diagnostic headers returned on every response:
 *   X-TTS-Provider, X-TTS-Voice, X-TTS-Bitrate, X-TTS-Latency, X-TTS-Mime, X-TTS-Attempts
 */
import { GoogleGenAI } from '@google/genai';
import { extractGeminiError } from '../health/auditSchemas.ts';
import {
  EDGE_HTTPS_UPGRADE_URL,
  EDGE_ORIGIN,
  EDGE_SEC_MS_GEC_VERSION,
  EDGE_TRUSTED_CLIENT_TOKEN,
  EDGE_USER_AGENT,
  adjustEdgeClockSkew,
  generateEdgeHexId,
  generateEdgeMuid,
  generateSecMsGecV2,
} from './edgeGec.ts';

export type EdgeNodeSynthesizeFn = (params: {
  voiceName: string;
  xmlLang: string;
  pitch: string;
  rate: string;
  text: string;
  timeoutMs: number;
}) => Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; reason: string }>;

export interface CloudTtsEnv {
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  FISH_AUDIO_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
  /** Optional Node.js https-Upgrade hook injected exclusively by server.ts (Cloudflare uses fetch Upgrade) */
  edgeSynthesizeNode?: EdgeNodeSynthesizeFn;
}

export type CloudTtsProvider =
  | 'auto'
  | 'edge_tts'
  | 'gemini_tts'
  | 'openai_tts'
  | 'fish_audio'
  | 'elevenlabs'
  | 'google_tts';

export type VoiceCharacterMode = 'gentle_female' | 'wise_male' | 'manual';
export type VoicePriorityMode = 'quality' | 'speed';
export type FemaleEdgeVoiceChoice = 'svetlana' | 'dariya';
export type FemaleGeminiVoiceChoice = 'Zephyr' | 'Kore';
export type GeminiNativeVoiceName =
  | 'Aoede'
  | 'Leda'
  | 'Zephyr'
  | 'Kore'
  | 'Charon'
  | 'Orus'
  | 'Fenrir';

export const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const GEMINI_TTS_LEGACY_MODEL = 'gemini-2.5-flash-preview-tts';
export const EDGE_OUTPUT_FORMAT = 'audio-24khz-96kbitrate-mono-mp3';
const GEMINI_LEGACY_REST_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_TTS_TEXT_LEN = 540;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const EXTERNAL_TIMEOUT_MS = 4500;
const EDGE_TIMEOUT_MS = 10_000;
const EDGE_OPTIONAL_VOICE_TIMEOUT_MS = 3200;
const GEMINI_TIMEOUT_MS = 8000;
const OPENAI_TIMEOUT_MS = 5500;
const GOOGLE_TIMEOUT_MS = 2500;
const GOOGLE_MAX_CHUNK_CHARS = 180;
const GOOGLE_MAX_CHUNKS = 3;
const PROVIDER_UNAVAILABLE_TTL_MS = 2 * 60_000;
const VOICE_ID_RE = /^[a-zA-Z0-9_-]{6,80}$/;

const FISH_AUDIO_ENDPOINT = 'https://api.fish.audio/v1/tts';
const ELEVENLABS_ORIGIN = 'https://api.elevenlabs.io';
const OPENAI_TTS_ENDPOINT = 'https://api.openai.com/v1/audio/speech';
const GOOGLE_TTS_ORIGIN = 'https://translate.google.com/translate_tts';
const FIREFOX_UA =
  'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0';

let cachedGeminiKey = '';
let cachedGeminiAudioAi: GoogleGenAI | null = null;

const unavailableUntil = new Map<string, { until: number; reason: string }>();

interface GeminiDiagnostic {
  ok: boolean;
  status: number;
  code: string;
  message: string;
  model: string;
  checkedAt: string;
}

let lastGeminiDiagnostic: GeminiDiagnostic | null = null;

function setGeminiDiagnostic(diag: Omit<GeminiDiagnostic, 'checkedAt'>): void {
  lastGeminiDiagnostic = { ...diag, checkedAt: new Date().toISOString() };
}

function getUnavailableReason(key: string): string | null {
  const entry = unavailableUntil.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.until) {
    unavailableUntil.delete(key);
    return null;
  }
  return entry.reason;
}

function markUnavailable(key: string, reason: string, ttlMs = PROVIDER_UNAVAILABLE_TTL_MS): void {
  unavailableUntil.set(key, { until: Date.now() + ttlMs, reason });
}

function clearUnavailable(key: string): void {
  unavailableUntil.delete(key);
}

function getGeminiAudioClient(apiKey: string): GoogleGenAI {
  if (cachedGeminiAudioAi && cachedGeminiKey === apiKey) return cachedGeminiAudioAi;
  cachedGeminiKey = apiKey;
  cachedGeminiAudioAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
  return cachedGeminiAudioAi;
}

function sanitizeHeaderValue(raw: string): string {
  return raw.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 360);
}

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(extraHeaders ?? {}),
    },
  });
}

function audioResponse(
  bytes: Uint8Array,
  mimeType: string,
  provider: string,
  voiceName: string,
  bitrate: string,
  latencyMs: number,
  attempts: string[],
): Response {
  const safeSlice = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Response(safeSlice, {
    status: 200,
    headers: {
      'content-type': mimeType,
      'cache-control': 'no-store',
      'x-tts-provider': provider,
      'x-tts-voice': sanitizeHeaderValue(voiceName),
      'x-tts-bitrate': sanitizeHeaderValue(bitrate),
      'x-tts-latency': String(Math.max(0, Math.round(latencyMs))),
      'x-tts-mime': mimeType,
      'x-tts-attempts': sanitizeHeaderValue(attempts.join(' | ')),
    },
  });
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function detectAudioMagicMime(bytes: Uint8Array): 'audio/wav' | 'audio/mpeg' | 'audio/ogg' | null {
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

export function wrapPcm16ToWav(pcm: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const bitsPerSample = 16;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const wav = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(wav.buffer);

  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) {
      wav[offset + i] = s.charCodeAt(i);
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, pcm.byteLength, true);
  wav.set(pcm, 44);
  return wav;
}

function parseSampleRateFromMime(mimeType: string, fallback = 24000): number {
  const m = /rate=(\d{4,6})/i.exec(mimeType);
  if (!m) return fallback;
  const parsed = Number.parseInt(m[1], 10);
  return Number.isFinite(parsed) && parsed >= 8000 && parsed <= 48000 ? parsed : fallback;
}

function normalizePlayableAudio(
  rawBytes: Uint8Array,
  declaredMime: string,
  allowPcmWrap = false,
): { bytes: Uint8Array; mimeType: string } | null {
  if (rawBytes.byteLength === 0) return null;
  const magicMime = detectAudioMagicMime(rawBytes);
  if (magicMime) {
    return { bytes: rawBytes, mimeType: magicMime };
  }
  const lower = declaredMime.toLowerCase();
  if (/audio\/(pcm|l16|raw)/i.test(lower) || allowPcmWrap) {
    const rate = parseSampleRateFromMime(declaredMime, 24000);
    return { bytes: wrapPcm16ToWav(rawBytes, rate, 1), mimeType: 'audio/wav' };
  }
  return null;
}

export function sanitizeCloudTtsText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[jp:\s*[^\]]*\]/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_#~>|\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TTS_TEXT_LEN);
}

export function sanitizeVoiceId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!VOICE_ID_RE.test(trimmed)) return '';
  return trimmed;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveCharacter(rawChar: unknown, gender: unknown, preset: unknown): VoiceCharacterMode {
  if (rawChar === 'gentle_female' || rawChar === 'wise_male' || rawChar === 'manual') {
    return rawChar;
  }
  if (preset === 'bro' || preset === 'mentor') return 'wise_male';
  if (preset === 'waifu' || preset === 'chibi') return 'gentle_female';
  return gender === 'male' ? 'wise_male' : 'gentle_female';
}

interface EdgeProsodyCandidate {
  voiceName: string;
  xmlLang: string;
  pitch: string;
  rate: string;
  timeoutMs: number;
}

function resolveFemaleEdgeVoice(raw: unknown): FemaleEdgeVoiceChoice {
  return raw === 'dariya' ? 'dariya' : 'svetlana';
}

function resolveFemaleGeminiVoice(raw: unknown): FemaleGeminiVoiceChoice {
  if (typeof raw !== 'string') return 'Zephyr';
  const lower = raw.toLowerCase();
  if (lower === 'kore' || lower === 'aoede') return 'Kore';
  return 'Zephyr';
}

function resolveEdgeCandidates(
  character: VoiceCharacterMode,
  gender: unknown,
  pitchHint: unknown,
  rateHint: unknown,
  femaleEdgeVoice: FemaleEdgeVoiceChoice,
): EdgeProsodyCandidate[] {
  // Natural timbre: keep pitch at 0%..-2% and rate at -2%..0% to eliminate metallic vocoder artifacts!
  if (character === 'wise_male') {
    return [
      {
        voiceName: 'en-US-BrianMultilingualNeural',
        xmlLang: 'en-US',
        pitch: '-2%',
        rate: '-2%',
        timeoutMs: EDGE_TIMEOUT_MS,
      },
      {
        voiceName: 'ru-RU-DmitryNeural',
        xmlLang: 'ru-RU',
        pitch: '-2%',
        rate: '-2%',
        timeoutMs: EDGE_OPTIONAL_VOICE_TIMEOUT_MS,
      },
    ];
  }
  if (character === 'gentle_female') {
    if (femaleEdgeVoice === 'dariya') {
      return [
        {
          voiceName: 'ru-RU-DariyaNeural',
          xmlLang: 'ru-RU',
          pitch: '+0%',
          rate: '-2%',
          timeoutMs: EDGE_OPTIONAL_VOICE_TIMEOUT_MS,
        },
        {
          voiceName: 'ru-RU-SvetlanaNeural',
          xmlLang: 'ru-RU',
          pitch: '+0%',
          rate: '-2%',
          timeoutMs: EDGE_TIMEOUT_MS,
        },
      ];
    }
    return [
      {
        voiceName: 'ru-RU-SvetlanaNeural',
        xmlLang: 'ru-RU',
        pitch: '+0%',
        rate: '-2%',
        timeoutMs: EDGE_TIMEOUT_MS,
      },
    ];
  }
  const isMale = gender === 'male';
  const pitchNum =
    typeof pitchHint === 'number' && Number.isFinite(pitchHint)
      ? Math.max(0.94, Math.min(1.04, pitchHint))
      : isMale
        ? 0.98
        : 1.0;
  const rateNum =
    typeof rateHint === 'number' && Number.isFinite(rateHint)
      ? Math.max(0.9, Math.min(1.12, rateHint))
      : 0.98;
  // Softly clamp SSML shift so manual sliders never introduce harsh metallic vocoder noise
  const pitchPct = Math.max(-2, Math.min(2, Math.round((pitchNum - 1) * 50)));
  const ratePct = Math.max(-8, Math.min(8, Math.round((rateNum - 1) * 80)));
  const pitch = `${pitchPct >= 0 ? '+' : ''}${pitchPct}%`;
  const rate = `${ratePct >= 0 ? '+' : ''}${ratePct}%`;
  if (isMale) {
    return [
      { voiceName: 'en-US-BrianMultilingualNeural', xmlLang: 'en-US', pitch, rate, timeoutMs: EDGE_TIMEOUT_MS },
      { voiceName: 'ru-RU-DmitryNeural', xmlLang: 'ru-RU', pitch, rate, timeoutMs: EDGE_OPTIONAL_VOICE_TIMEOUT_MS },
    ];
  }
  if (femaleEdgeVoice === 'dariya') {
    return [
      { voiceName: 'ru-RU-DariyaNeural', xmlLang: 'ru-RU', pitch, rate, timeoutMs: EDGE_OPTIONAL_VOICE_TIMEOUT_MS },
      { voiceName: 'ru-RU-SvetlanaNeural', xmlLang: 'ru-RU', pitch, rate, timeoutMs: EDGE_TIMEOUT_MS },
    ];
  }
  return [{ voiceName: 'ru-RU-SvetlanaNeural', xmlLang: 'ru-RU', pitch, rate, timeoutMs: EDGE_TIMEOUT_MS }];
}

const GEMINI_VALID_VOICES = new Set<GeminiNativeVoiceName>([
  'Aoede',
  'Leda',
  'Zephyr',
  'Kore',
  'Charon',
  'Orus',
  'Fenrir',
]);

function resolveGeminiNativeVoice(
  rawVoice: unknown,
  character: VoiceCharacterMode,
  gender: unknown,
  femaleGeminiVoice: FemaleGeminiVoiceChoice,
): GeminiNativeVoiceName {
  if (typeof rawVoice === 'string' && GEMINI_VALID_VOICES.has(rawVoice as GeminiNativeVoiceName)) {
    return rawVoice as GeminiNativeVoiceName;
  }
  if (character === 'wise_male' || (character === 'manual' && gender === 'male')) {
    return 'Charon';
  }
  return femaleGeminiVoice;
}

function mapVoiceToInteractionsApi(voice: GeminiNativeVoiceName): 'Zephyr' | 'Kore' | 'Charon' | 'Fenrir' | 'Puck' {
  switch (voice) {
    case 'Aoede':
    case 'Leda':
    case 'Zephyr':
      return 'Zephyr';
    case 'Kore':
      return 'Kore';
    case 'Charon':
    case 'Orus':
      return 'Charon';
    case 'Fenrir':
      return 'Fenrir';
  }
}

function buildGeminiDirectorStyle(voice: GeminiNativeVoiceName): string {
  switch (voice) {
    case 'Aoede':
    case 'Leda':
    case 'Zephyr':
    case 'Kore':
      return 'Say the following Russian text in a very warm, gentle, affectionate, slightly playful and completely natural human voice (like a close caring friend chatting casually, with soft natural pauses and smooth Russian pronunciation, no robotic announcer tone).';
    case 'Charon':
    case 'Orus':
    case 'Fenrir':
      return 'Say the following Russian text in a deep, calm, wise, warm and charismatic male voice (natural relaxed pacing, confident gentle tone, smooth Russian pronunciation, like a thoughtful mentor speaking from the heart).';
  }
}

function pickGeminiVoiceProfile(
  character: VoiceCharacterMode,
  gender: unknown,
  femaleGeminiVoice: FemaleGeminiVoiceChoice,
  requestedVoice?: unknown,
): {
  nativeVoice: GeminiNativeVoiceName;
  interactionsVoice: 'Zephyr' | 'Kore' | 'Charon' | 'Fenrir' | 'Puck';
  style: string;
} {
  const nativeVoice = resolveGeminiNativeVoice(requestedVoice, character, gender, femaleGeminiVoice);
  return {
    nativeVoice,
    interactionsVoice: mapVoiceToInteractionsApi(nativeVoice),
    style: buildGeminiDirectorStyle(nativeVoice),
  };
}

function pickOpenAiVoice(character: VoiceCharacterMode, gender: unknown): 'onyx' | 'nova' | 'shimmer' {
  if (character === 'wise_male' || (character === 'manual' && gender === 'male')) {
    return 'onyx';
  }
  return 'nova';
}

function splitForGoogleTts(text: string, maxLen = GOOGLE_MAX_CHUNK_CHARS): string[] {
  if (text.length <= maxLen) return [text];
  const sentences = text.match(/[^.!?…]+[.!?…]*/g) ?? [text];
  const chunks: string[] = [];
  let cur = '';
  for (const sRaw of sentences) {
    const s = sRaw.trim();
    if (!s) continue;
    if (s.length > maxLen) {
      if (cur) {
        chunks.push(cur);
        cur = '';
      }
      const words = s.split(' ');
      let part = '';
      for (const w of words) {
        if ((part + ' ' + w).trim().length > maxLen) {
          if (part) chunks.push(part);
          part = w.slice(0, maxLen);
        } else {
          part = (part + ' ' + w).trim();
        }
      }
      if (part) chunks.push(part);
    } else if ((cur + ' ' + s).trim().length > maxLen) {
      if (cur) chunks.push(cur);
      cur = s;
    } else {
      cur = (cur + ' ' + s).trim();
    }
    if (chunks.length >= GOOGLE_MAX_CHUNKS) break;
  }
  if (cur && chunks.length < GOOGLE_MAX_CHUNKS) chunks.push(cur);
  return chunks.slice(0, GOOGLE_MAX_CHUNKS);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

type StepResult =
  | {
      ok: true;
      provider: string;
      voiceName: string;
      bitrate: string;
      bytes: Uint8Array;
      mimeType: string;
      latencyMs: number;
    }
  | { ok: false; provider: string; status: number; reason: string; latencyMs: number };

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`TIMEOUT_${label}`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Cloudflare Workers native fetch({ Upgrade: 'websocket' }) implementation for Edge Neural TTS v2.
 */
async function synthesizeEdgeCloudflare(
  voiceName: string,
  xmlLang: string,
  pitch: string,
  rate: string,
  text: string,
  timeoutMs = EDGE_TIMEOUT_MS,
  retryOn403 = true,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; reason: string }> {
  const gec = generateSecMsGecV2();
  const connId = generateEdgeHexId();
  const url =
    `${EDGE_HTTPS_UPGRADE_URL}?TrustedClientToken=${EDGE_TRUSTED_CLIENT_TOKEN}` +
    `&ConnectionId=${connId}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=${EDGE_SEC_MS_GEC_VERSION}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = (await fetch(url, {
      method: 'GET',
      headers: {
        Upgrade: 'websocket',
        Origin: EDGE_ORIGIN,
        'User-Agent': EDGE_USER_AGENT,
        Pragma: 'no-cache',
        'Cache-Control': 'no-cache',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: `muid=${generateEdgeMuid()};`,
      },
      signal: controller.signal,
    })) as Response & { webSocket?: WebSocket & { accept?: () => void } };

    if (res.status === 403 && retryOn403) {
      adjustEdgeClockSkew(res.headers.get('date'));
      clearTimeout(timer);
      return synthesizeEdgeCloudflare(voiceName, xmlLang, pitch, rate, text, timeoutMs, false);
    }

    const ws = res.webSocket;
    if (!ws) {
      return { ok: false, status: res.status || 502, reason: `HTTP_${res.status || 'NO_WS'}` };
    }

    ws.accept?.();

    const audioChunks = await new Promise<Uint8Array[]>((resolve, reject) => {
      let settled = false;
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(wsTimer);
        try {
          ws.close();
        } catch {
          // Ignore close errors
        }
        if (err) reject(err);
        else resolve(chunks);
      };

      const wsTimer = setTimeout(() => finish(new Error(`TIMEOUT_${Math.round(timeoutMs / 1000)}S`)), timeoutMs);

      ws.addEventListener('message', (ev: MessageEvent) => {
        if (typeof ev.data === 'string') {
          if (ev.data.includes('Path:turn.end')) finish();
          return;
        }
        const raw =
          ev.data instanceof ArrayBuffer
            ? new Uint8Array(ev.data)
            : ArrayBuffer.isView(ev.data)
              ? new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength)
              : null;
        if (!raw || raw.byteLength < 2) return;
        const headerLen = (raw[0] << 8) | raw[1];
        const audioStart = 2 + headerLen;
        if (audioStart < raw.byteLength) {
          const slice = raw.slice(audioStart);
          totalBytes += slice.byteLength;
          if (totalBytes > MAX_AUDIO_BYTES) {
            finish(new Error('AUDIO_TOO_LARGE'));
            return;
          }
          chunks.push(slice);
        }
      });

      ws.addEventListener('error', () => finish(new Error('WS_ERROR')));
      ws.addEventListener('close', () => {
        if (!settled) {
          if (chunks.length > 0) finish();
          else finish(new Error('WS_CLOSED_EARLY'));
        }
      });

      try {
        const ts = new Date().toUTCString().replace('GMT', 'GMT+0000 (Coordinated Universal Time)');
        ws.send(
          `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
            `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"${EDGE_OUTPUT_FORMAT}"}}}}\r\n`,
        );
        const ssml =
          `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${xmlLang}'>` +
          `<voice name='${voiceName}'>` +
          `<prosody pitch='${pitch}' rate='${rate}' volume='+0%'>${escapeXml(text)}</prosody>` +
          `</voice></speak>`;
        ws.send(
          `X-RequestId:${generateEdgeHexId()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n${ssml}`,
        );
      } catch {
        finish(new Error('WS_SEND_ERR'));
      }
    });

    const bytes = concatBytes(audioChunks);
    if (bytes.byteLength === 0) return { ok: false, status: 502, reason: 'EMPTY_AUDIO' };
    return { ok: true, bytes };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      reason: isAbort ? 'TIMEOUT_5S' : err instanceof Error ? err.message : 'EDGE_ERR',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeEdgeTts(
  text: string,
  character: VoiceCharacterMode,
  gender: unknown,
  pitchHint: unknown,
  rateHint: unknown,
  femaleEdgeVoice: FemaleEdgeVoiceChoice,
  env: CloudTtsEnv,
): Promise<StepResult> {
  const cachedErr = getUnavailableReason('edge_tts');
  if (cachedErr) {
    return { ok: false, provider: 'edge_tts', status: 503, reason: `cached:${cachedErr}`, latencyMs: 0 };
  }
  const startedAt = Date.now();
  const candidates = resolveEdgeCandidates(character, gender, pitchHint, rateHint, femaleEdgeVoice);
  let lastStatus = 502;
  let lastReason = 'EDGE_NO_VOICE';

  for (const cand of candidates) {
    const res = env.edgeSynthesizeNode
      ? await env.edgeSynthesizeNode({
          voiceName: cand.voiceName,
          xmlLang: cand.xmlLang,
          pitch: cand.pitch,
          rate: cand.rate,
          text,
          timeoutMs: cand.timeoutMs,
        })
      : await synthesizeEdgeCloudflare(cand.voiceName, cand.xmlLang, cand.pitch, cand.rate, text, cand.timeoutMs);

    if (res.ok) {
      const normalized = normalizePlayableAudio(res.bytes, 'audio/mpeg', false);
      if (normalized) {
        clearUnavailable('edge_tts');
        return {
          ok: true,
          provider: 'edge_tts',
          voiceName: cand.voiceName,
          bitrate: '96kbps',
          bytes: normalized.bytes,
          mimeType: normalized.mimeType,
          latencyMs: Date.now() - startedAt,
        };
      }
      lastStatus = 502;
      lastReason = 'INVALID_MP3';
      continue;
    }

    lastStatus = res.status;
    lastReason = `${cand.voiceName}:${res.reason}`;
    if (res.status === 403) {
      markUnavailable('edge_tts', res.reason, PROVIDER_UNAVAILABLE_TTL_MS);
      break;
    }
  }

  return { ok: false, provider: 'edge_tts', status: lastStatus, reason: lastReason, latencyMs: Date.now() - startedAt };
}

async function synthesizeGeminiLegacyGenerateContent(
  apiKey: string,
  text: string,
  voiceName: GeminiNativeVoiceName,
  style: string,
  startedAt: number,
): Promise<StepResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const url = `${GEMINI_LEGACY_REST_BASE}/${GEMINI_TTS_LEGACY_MODEL}:generateContent`;
    const upstream = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: `${style} "${text}"` }],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      }),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    if (!upstream.ok) {
      let apiMsg = `HTTP ${upstream.status}`;
      try {
        const errJson = (await upstream.json()) as { error?: { message?: string; status?: string } };
        if (errJson?.error?.message) {
          apiMsg = errJson.error.message.slice(0, 220);
        }
      } catch {
        // Keep HTTP status message
      }
      setGeminiDiagnostic({
        ok: false,
        status: upstream.status,
        code: `HTTP_${upstream.status}`,
        message: apiMsg,
        model: GEMINI_TTS_LEGACY_MODEL,
      });
      if (upstream.status === 401 || upstream.status === 403 || upstream.status === 429) {
        markUnavailable('gemini_tts', `HTTP_${upstream.status}`, 60_000);
      }
      return {
        ok: false,
        provider: 'gemini_tts',
        status: upstream.status,
        reason: `HTTP_${upstream.status}:${apiMsg.slice(0, 80)}`,
        latencyMs,
      };
    }

    const payload = (await upstream.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
          }>;
        };
      }>;
    };
    const inline = payload.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!inline?.data) {
      setGeminiDiagnostic({
        ok: false,
        status: 502,
        code: 'EMPTY_AUDIO',
        message: 'Gemini API вернул ответ без inlineData аудио.',
        model: GEMINI_TTS_LEGACY_MODEL,
      });
      return { ok: false, provider: 'gemini_tts', status: 502, reason: 'EMPTY_AUDIO', latencyMs };
    }

    const rawBytes = decodeBase64ToBytes(inline.data);
    if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_AUDIO_BYTES) {
      return { ok: false, provider: 'gemini_tts', status: 502, reason: 'BAD_AUDIO_SIZE', latencyMs };
    }
    const normalized = normalizePlayableAudio(rawBytes, inline.mimeType || 'audio/L16;codec=pcm;rate=24000', true);
    if (!normalized) {
      return { ok: false, provider: 'gemini_tts', status: 502, reason: 'INVALID_AUDIO', latencyMs };
    }

    clearUnavailable('gemini_tts');
    setGeminiDiagnostic({
      ok: true,
      status: 200,
      code: 'OK',
      message: `${voiceName} · ${normalized.mimeType} · ${latencyMs}ms`,
      model: GEMINI_TTS_LEGACY_MODEL,
    });
    return {
      ok: true,
      provider: 'gemini_tts',
      voiceName,
      bitrate: '24kHz-WAV',
      bytes: normalized.bytes,
      mimeType: normalized.mimeType,
      latencyMs,
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startedAt;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const reason = isAbort ? 'TIMEOUT_8S' : err instanceof Error ? err.message.slice(0, 80) : 'NETWORK_ERR';
    setGeminiDiagnostic({
      ok: false,
      status: isAbort ? 504 : 502,
      code: isAbort ? 'TIMEOUT' : 'NETWORK_ERR',
      message: isAbort
        ? `Таймаут ответа Gemini TTS (8с) для модели ${GEMINI_TTS_LEGACY_MODEL}`
        : reason,
      model: GEMINI_TTS_LEGACY_MODEL,
    });
    return {
      ok: false,
      provider: 'gemini_tts',
      status: isAbort ? 504 : 502,
      reason,
      latencyMs,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeGeminiTts(
  text: string,
  character: VoiceCharacterMode,
  gender: unknown,
  femaleGeminiVoice: FemaleGeminiVoiceChoice,
  requestedVoice: unknown,
  env: CloudTtsEnv,
): Promise<StepResult> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const msg = 'Серверный GEMINI_API_KEY не задан. Добавьте ключ Google AI Studio в секреты сервера (Settings → Secrets / wrangler secret put GEMINI_API_KEY).';
    setGeminiDiagnostic({ ok: false, status: 503, code: 'NO_GEMINI_API_KEY', message: msg, model: GEMINI_TTS_MODEL });
    return { ok: false, provider: 'gemini_tts', status: 503, reason: 'NO_GEMINI_API_KEY', latencyMs: 0 };
  }
  const cachedErr = getUnavailableReason('gemini_tts');
  if (cachedErr) {
    return { ok: false, provider: 'gemini_tts', status: 503, reason: `cached:${cachedErr}`, latencyMs: 0 };
  }

  const startedAt = Date.now();
  const { nativeVoice, interactionsVoice, style } = pickGeminiVoiceProfile(
    character,
    gender,
    femaleGeminiVoice,
    requestedVoice,
  );

  // Use gemini-2.5-flash-preview-tts REST path first when caller specifically requested Aoede/Leda/Orus
  // (voices exposed on prebuiltVoiceConfig), OR fall back to it if Interactions API returns 400/404.
  const prefersDirectPrebuilt = nativeVoice === 'Aoede' || nativeVoice === 'Leda' || nativeVoice === 'Orus';
  if (prefersDirectPrebuilt) {
    const directRes = await synthesizeGeminiLegacyGenerateContent(apiKey, text, nativeVoice, style, startedAt);
    if (directRes.ok) return directRes;
    if (directRes.status !== 400 && directRes.status !== 404) {
      return directRes;
    }
  }

  try {
    const audioAi = getGeminiAudioClient(apiKey);
    const interaction = await withTimeout(
      audioAi.interactions.create({
        model: GEMINI_TTS_MODEL,
        input: [
          {
            type: 'text',
            text,
            annotations: [{ type: 'speech_metadata', style }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'ru-RU', voice: interactionsVoice }],
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      '8S',
    );

    const latencyMs = Date.now() - startedAt;
    const audio = interaction.output_audio;
    if (!audio?.data) {
      return synthesizeGeminiLegacyGenerateContent(apiKey, text, nativeVoice, style, startedAt);
    }
    const rawBytes = decodeBase64ToBytes(audio.data);
    if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_AUDIO_BYTES) {
      return { ok: false, provider: 'gemini_tts', status: 502, reason: 'BAD_AUDIO_SIZE', latencyMs };
    }
    const normalized = normalizePlayableAudio(rawBytes, audio.mime_type || 'audio/wav', true);
    if (!normalized) {
      return { ok: false, provider: 'gemini_tts', status: 502, reason: 'INVALID_AUDIO', latencyMs };
    }
    clearUnavailable('gemini_tts');
    setGeminiDiagnostic({
      ok: true,
      status: 200,
      code: 'OK',
      message: `${nativeVoice} (${interactionsVoice}) · ${normalized.mimeType} · ${latencyMs}ms`,
      model: GEMINI_TTS_MODEL,
    });
    return {
      ok: true,
      provider: 'gemini_tts',
      voiceName: nativeVoice,
      bitrate: normalized.mimeType === 'audio/wav' ? '24kHz-WAV' : 'HD',
      bytes: normalized.bytes,
      mimeType: normalized.mimeType,
      latencyMs,
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('TIMEOUT_')) {
      markUnavailable('gemini_tts', 'TIMEOUT_8S', 45_000);
      setGeminiDiagnostic({
        ok: false,
        status: 504,
        code: 'TIMEOUT_8S',
        message: `Таймаут Gemini Native Audio (8с) на модели ${GEMINI_TTS_MODEL}.`,
        model: GEMINI_TTS_MODEL,
      });
      return { ok: false, provider: 'gemini_tts', status: 504, reason: 'TIMEOUT_8S', latencyMs };
    }
    const info = extractGeminiError(err);
    // If Interactions API rejects audio model (400/404), try generateContent REST fallback once
    if (!prefersDirectPrebuilt && (info.status === 400 || info.status === 404)) {
      return synthesizeGeminiLegacyGenerateContent(apiKey, text, nativeVoice, style, startedAt);
    }
    setGeminiDiagnostic({
      ok: false,
      status: info.status,
      code: info.code || `HTTP_${info.status}`,
      message: info.message || `HTTP ${info.status}`,
      model: GEMINI_TTS_MODEL,
    });
    if (info.status === 404 || info.status === 403 || info.status === 401 || info.status === 429) {
      markUnavailable('gemini_tts', `HTTP_${info.status}`, 60_000);
    }
    return {
      ok: false,
      provider: 'gemini_tts',
      status: info.status,
      reason: `${info.code || `HTTP_${info.status}`}:${(info.message || '').slice(0, 80)}`,
      latencyMs,
    };
  }
}

async function synthesizeOpenAiTts(
  text: string,
  character: VoiceCharacterMode,
  gender: unknown,
  env: CloudTtsEnv,
): Promise<StepResult> {
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, provider: 'openai_tts', status: 503, reason: 'NO_OPENAI_API_KEY', latencyMs: 0 };
  }
  const startedAt = Date.now();
  const voice = pickOpenAiVoice(character, gender);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OPENAI_TIMEOUT_MS);

  try {
    const upstream = await fetch(OPENAI_TTS_ENDPOINT, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini-tts',
        voice,
        input: text,
        response_format: 'mp3',
        instructions:
          character === 'wise_male'
            ? 'Speak calmly, deeply, warmly and wisely in Russian, rich baritone mentor tone.'
            : 'Speak warmly, softly, tenderly and naturally in Russian, caring friendly tone.',
      }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    if (!upstream.ok) {
      return { ok: false, provider: 'openai_tts', status: upstream.status, reason: `HTTP_${upstream.status}`, latencyMs };
    }
    const buf = new Uint8Array(await upstream.arrayBuffer());
    const normalized = normalizePlayableAudio(buf, upstream.headers.get('content-type') || 'audio/mpeg', false);
    if (!normalized) {
      return { ok: false, provider: 'openai_tts', status: 502, reason: 'INVALID_MP3', latencyMs };
    }
    return {
      ok: true,
      provider: 'openai_tts',
      voiceName: voice,
      bitrate: 'MP3-HD',
      bytes: normalized.bytes,
      mimeType: normalized.mimeType,
      latencyMs,
    };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      provider: 'openai_tts',
      status: isAbort ? 504 : 502,
      reason: isAbort ? 'TIMEOUT_5S' : 'NETWORK_ERR',
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeExternal(
  provider: 'fish_audio' | 'elevenlabs',
  voiceId: string,
  text: string,
  env: CloudTtsEnv,
): Promise<StepResult> {
  const startedAt = Date.now();
  const apiKey =
    provider === 'fish_audio' ? env.FISH_AUDIO_API_KEY?.trim() : env.ELEVENLABS_API_KEY?.trim();
  const envName = provider === 'fish_audio' ? 'FISH_AUDIO_API_KEY' : 'ELEVENLABS_API_KEY';

  if (!apiKey) {
    return { ok: false, provider, status: 503, reason: `NO_${envName}`, latencyMs: 0 };
  }
  if (!voiceId) {
    return { ok: false, provider, status: 400, reason: 'INVALID_VOICE_ID', latencyMs: 0 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXTERNAL_TIMEOUT_MS);
  try {
    const upstream =
      provider === 'fish_audio'
        ? await fetch(FISH_AUDIO_ENDPOINT, {
            method: 'POST',
            redirect: 'error',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
              Accept: 'audio/mpeg',
            },
            body: JSON.stringify({ text, reference_id: voiceId, format: 'mp3', latency: 'balanced' }),
            signal: controller.signal,
          })
        : await fetch(`${ELEVENLABS_ORIGIN}/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
            method: 'POST',
            redirect: 'error',
            headers: {
              'xi-api-key': apiKey,
              'Content-Type': 'application/json',
              Accept: 'audio/mpeg',
            },
            body: JSON.stringify({
              text,
              model_id: 'eleven_flash_v2_5',
              voice_settings: { stability: 0.5, similarity_boost: 0.8 },
            }),
            signal: controller.signal,
          });

    const latencyMs = Date.now() - startedAt;
    if (!upstream.ok) {
      return { ok: false, provider, status: upstream.status, reason: `HTTP_${upstream.status}`, latencyMs };
    }
    const buf = new Uint8Array(await upstream.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_AUDIO_BYTES) {
      return { ok: false, provider, status: 502, reason: 'BAD_AUDIO_SIZE', latencyMs };
    }
    const normalized = normalizePlayableAudio(buf, upstream.headers.get('content-type') || 'audio/mpeg', false);
    if (!normalized) {
      return { ok: false, provider, status: 502, reason: 'INVALID_AUDIO_CONTAINER', latencyMs };
    }
    return {
      ok: true,
      provider,
      voiceName: voiceId.slice(0, 16),
      bitrate: 'MP3-HD',
      bytes: normalized.bytes,
      mimeType: normalized.mimeType,
      latencyMs,
    };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      provider,
      status: isAbort ? 504 : 502,
      reason: isAbort ? 'TIMEOUT_4S' : 'NETWORK_ERR',
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeGoogleTranslateTts(text: string): Promise<StepResult> {
  const startedAt = Date.now();
  const chunks = splitForGoogleTts(text, GOOGLE_MAX_CHUNK_CHARS);
  if (chunks.length === 0) {
    return { ok: false, provider: 'google_tts', status: 400, reason: 'EMPTY_TEXT', latencyMs: 0 };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GOOGLE_TIMEOUT_MS);

  try {
    const parts: Uint8Array[] = [];
    for (const chunk of chunks) {
      const url = `${GOOGLE_TTS_ORIGIN}?ie=UTF-8&client=tw-ob&tl=ru&q=${encodeURIComponent(chunk)}`;
      const upstream = await fetch(url, {
        method: 'GET',
        redirect: 'error',
        headers: {
          'User-Agent': FIREFOX_UA,
          Accept: 'audio/mpeg,audio/*;q=0.8',
          Referer: 'https://translate.google.com/',
        },
        signal: controller.signal,
      });
      if (!upstream.ok) {
        return {
          ok: false,
          provider: 'google_tts',
          status: upstream.status,
          reason: `HTTP_${upstream.status}`,
          latencyMs: Date.now() - startedAt,
        };
      }
      const bytes = new Uint8Array(await upstream.arrayBuffer());
      const normalized = normalizePlayableAudio(bytes, upstream.headers.get('content-type') || 'audio/mpeg', false);
      if (!normalized) {
        return {
          ok: false,
          provider: 'google_tts',
          status: 502,
          reason: 'INVALID_MP3',
          latencyMs: Date.now() - startedAt,
        };
      }
      parts.push(normalized.bytes);
    }
    const merged = parts.length === 1 ? parts[0] : concatBytes(parts);
    return {
      ok: true,
      provider: 'google_tts',
      voiceName: 'translate-ru-emergency',
      bitrate: '32kbps',
      bytes: merged,
      mimeType: 'audio/mpeg',
      latencyMs: Date.now() - startedAt,
    };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      provider: 'google_tts',
      status: isAbort ? 504 : 502,
      reason: isAbort ? 'TIMEOUT_2.5S' : 'NETWORK_ERR',
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function handleCloudTtsStatusRequest(env: CloudTtsEnv): Promise<Response> {
  const geminiConfigured = Boolean(env.GEMINI_API_KEY?.trim());
  return jsonResponse({
    geminiConfigured,
    geminiModel: GEMINI_TTS_MODEL,
    geminiFallbackModel: GEMINI_TTS_LEGACY_MODEL,
    geminiVoices: ['Aoede', 'Leda', 'Zephyr', 'Kore', 'Charon', 'Orus', 'Fenrir'],
    lastGeminiDiagnostic: lastGeminiDiagnostic ?? (
      geminiConfigured
        ? null
        : {
            ok: false,
            status: 503,
            code: 'NO_GEMINI_API_KEY',
            message: 'Переменная GEMINI_API_KEY не задана на сервере.',
            model: GEMINI_TTS_MODEL,
            checkedAt: new Date().toISOString(),
          }
    ),
    openaiConfigured: Boolean(env.OPENAI_API_KEY?.trim()),
    fishAudioConfigured: Boolean(env.FISH_AUDIO_API_KEY?.trim()),
    elevenlabsConfigured: Boolean(env.ELEVENLABS_API_KEY?.trim()),
    edgeAvailable: getUnavailableReason('edge_tts') === null,
    googleFallbackReady: true,
  });
}

export async function handleCloudTtsSynthesize(
  rawBody: unknown,
  env: CloudTtsEnv,
): Promise<Response> {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
  const providerRaw = body.provider ?? 'auto';
  const allowed = new Set<string>([
    'auto',
    'edge_tts',
    'gemini_tts',
    'openai_tts',
    'fish_audio',
    'elevenlabs',
    'google_tts',
  ]);
  if (typeof providerRaw !== 'string' || !allowed.has(providerRaw)) {
    return jsonResponse(
      { error: 'Неизвестный облачный провайдер озвучки.', code: 'INVALID_PROVIDER' },
      400,
    );
  }
  const requestedProvider = providerRaw as CloudTtsProvider;
  // Default: ZERO silent downgrade to robot or announcer when explicit Gemini/studio provider is requested!
  const allowEmergencyFallback = body.allowEmergencyFallback === true;
  const strictProvider = body.strictProvider === true;
  const voicePriority: VoicePriorityMode = body.voicePriority === 'speed' ? 'speed' : 'quality';
  const femaleEdgeVoice = resolveFemaleEdgeVoice(body.femaleEdgeVoice);
  const femaleGeminiVoice = resolveFemaleGeminiVoice(body.femaleGeminiVoice);
  const requestedGeminiVoice = body.geminiVoice;
  const character = resolveCharacter(body.voiceCharacter, body.gender, body.preset);

  const text = sanitizeCloudTtsText(body.text);
  if (!text) {
    return jsonResponse({ error: 'Передайте непустой текст для озвучки.', code: 'EMPTY_TEXT' }, 400);
  }

  const voiceId = sanitizeVoiceId(body.voiceId);
  const attempts: string[] = [];
  const totalStart = Date.now();

  const tryStep = async (stepFn: () => Promise<StepResult>): Promise<{ response: Response | null; res: StepResult }> => {
    const res = await stepFn();
    if (res.ok) {
      attempts.push(`${res.provider}(${res.voiceName},${res.bitrate}):OK(${res.latencyMs}ms)`);
      return {
        res,
        response: audioResponse(
          res.bytes,
          res.mimeType,
          res.provider,
          res.voiceName,
          res.bitrate,
          Date.now() - totalStart,
          attempts,
        ),
      };
    }
    attempts.push(`${res.provider}:${res.reason}(${res.latencyMs}ms)`);
    return { res, response: null };
  };

  // Explicit preferred provider first
  if (requestedProvider === 'fish_audio' || requestedProvider === 'elevenlabs') {
    const { response, res } = await tryStep(() => synthesizeExternal(requestedProvider, voiceId, text, env));
    if (response) return response;
    if (strictProvider) {
      return jsonResponse(
        {
          error: `Провайдер ${requestedProvider} недоступен (${res.ok ? '' : res.reason}). Тихая подмена отключена.`,
          code: res.ok ? 'ERROR' : res.reason,
          status: res.ok ? 200 : res.status,
          attempts,
        },
        res.ok ? 502 : Math.max(400, Math.min(599, res.status)),
        { 'x-tts-attempts': sanitizeHeaderValue(attempts.join(' | ')) },
      );
    }
  } else if (requestedProvider === 'openai_tts') {
    const { response, res } = await tryStep(() => synthesizeOpenAiTts(text, character, body.gender, env));
    if (response) return response;
    if (strictProvider) {
      return jsonResponse(
        {
          error: `OpenAI TTS недоступен (${res.ok ? '' : res.reason}). Тихая подмена отключена.`,
          code: res.ok ? 'ERROR' : res.reason,
          status: res.ok ? 200 : res.status,
          attempts,
        },
        res.ok ? 502 : Math.max(400, Math.min(599, res.status)),
        { 'x-tts-attempts': sanitizeHeaderValue(attempts.join(' | ')) },
      );
    }
  } else if (requestedProvider === 'gemini_tts') {
    const { response, res } = await tryStep(() =>
      synthesizeGeminiTts(text, character, body.gender, femaleGeminiVoice, requestedGeminiVoice, env),
    );
    if (response) return response;
    if (strictProvider) {
      const reasonCode = res.ok ? 'ERROR' : res.reason;
      const status = res.ok ? 502 : Math.max(400, Math.min(599, res.status));
      const detail =
        !res.ok && res.reason === 'NO_GEMINI_API_KEY'
          ? 'Серверный GEMINI_API_KEY не задан — добавьте ключ Google AI Studio в секреты сервера (Settings → Secrets или wrangler secret put GEMINI_API_KEY), чтобы включить нативные голоса Aoede / Charon / Leda / Fenrir.'
          : `Gemini Native Audio недоступен (HTTP ${status} · ${reasonCode}). Тихая подмена на Edge/робота отключена.`;
      return jsonResponse(
        {
          error: detail,
          code: reasonCode,
          status,
          geminiDiagnostic: lastGeminiDiagnostic,
          attempts,
        },
        status,
        { 'x-tts-attempts': sanitizeHeaderValue(attempts.join(' | ')) },
      );
    }
  } else if (requestedProvider === 'edge_tts') {
    const { response, res } = await tryStep(() =>
      synthesizeEdgeTts(text, character, body.gender, body.pitch, body.rate, femaleEdgeVoice, env),
    );
    if (response) return response;
    if (strictProvider) {
      return jsonResponse(
        {
          error: `Edge Neural 96kbps недоступен (${res.ok ? '' : res.reason}).`,
          code: res.ok ? 'ERROR' : res.reason,
          attempts,
        },
        502,
        { 'x-tts-attempts': sanitizeHeaderValue(attempts.join(' | ')) },
      );
    }
  } else if (requestedProvider === 'google_tts') {
    const { response } = await tryStep(() => synthesizeGoogleTranslateTts(text));
    if (response) return response;
    return jsonResponse(
      { error: `Аварийный MP3 TTS недоступен: ${attempts.join(' | ')}`, code: 'GOOGLE_FAILED', attempts },
      502,
      { 'x-tts-attempts': sanitizeHeaderValue(attempts.join(' | ')) },
    );
  }

  // ---- HD Neural Cascade ordered by voicePriority (when in auto / non-strict mode) ----
  if (requestedProvider === 'auto' && voiceId) {
    if (env.FISH_AUDIO_API_KEY?.trim()) {
      const { response } = await tryStep(() => synthesizeExternal('fish_audio', voiceId, text, env));
      if (response) return response;
    } else if (env.ELEVENLABS_API_KEY?.trim()) {
      const { response } = await tryStep(() => synthesizeExternal('elevenlabs', voiceId, text, env));
      if (response) return response;
    }
  }

  const order: Array<'gemini_tts' | 'edge_tts'> =
    voicePriority === 'speed' ? ['edge_tts', 'gemini_tts'] : ['gemini_tts', 'edge_tts'];

  for (const step of order) {
    if (requestedProvider === step) continue;
    if (step === 'gemini_tts') {
      const { response } = await tryStep(() =>
        synthesizeGeminiTts(text, character, body.gender, femaleGeminiVoice, requestedGeminiVoice, env),
      );
      if (response) return response;
    } else {
      const { response } = await tryStep(() =>
        synthesizeEdgeTts(text, character, body.gender, body.pitch, body.rate, femaleEdgeVoice, env),
      );
      if (response) return response;
    }
  }

  if (requestedProvider !== 'openai_tts' && env.OPENAI_API_KEY?.trim()) {
    const { response } = await tryStep(() => synthesizeOpenAiTts(text, character, body.gender, env));
    if (response) return response;
  }

  // Emergency robotic fallback ONLY if user explicitly disabled "HD Neural Only"
  if (allowEmergencyFallback) {
    const { response } = await tryStep(() => synthesizeGoogleTranslateTts(text));
    if (response) return response;
  }

  return jsonResponse(
    {
      error: allowEmergencyFallback
        ? `Все облачные провайдеры озвучки недоступны: ${attempts.join(' | ')}`
        : `HD Neural голоса недоступны (${attempts.join(' | ')}). Роботизированный резерв отключён.`,
      code: allowEmergencyFallback ? 'ALL_TTS_FAILED' : 'HD_TTS_UNAVAILABLE',
      attempts,
    },
    502,
    { 'x-tts-attempts': sanitizeHeaderValue(attempts.join(' | ')) },
  );
}

export async function onRequestGet(context: { env: CloudTtsEnv }): Promise<Response> {
  return handleCloudTtsStatusRequest(context.env);
}

export async function onRequestPost(context: {
  request: Request;
  env: CloudTtsEnv;
}): Promise<Response> {
  let body: unknown = {};
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ error: 'Некорректное JSON-тело запроса.', code: 'INVALID_JSON' }, 400);
  }
  return handleCloudTtsSynthesize(body, context.env);
}
