/**
 * Server-side Voice API proxy for NetGuard AI personas (Billy Herrington & Pick-Me-nyashka).
 * Supports:
 *   - Gemini HD TTS (gemini-3.8-flash-lite-tts via GEMINI_API_KEY) — works in every browser without OS voices
 *   - Optional Fish Audio / ElevenLabs via FISH_AUDIO_API_KEY / ELEVENLABS_API_KEY
 *
 * API keys are strictly server-side environment variables and are never sent to the browser.
 *
 * Endpoints:
 *   GET  /api/agent/tts/status -> { geminiConfigured, fishAudioConfigured, elevenlabsConfigured }
 *   POST /api/agent/tts        -> raw audio bytes (audio/wav or audio/mpeg) or JSON error
 */
import { GoogleGenAI } from '@google/genai';
import { extractGeminiError } from '../health/auditSchemas.ts';

export interface CloudTtsEnv {
  GEMINI_API_KEY?: string;
  FISH_AUDIO_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
}

export type CloudTtsProvider = 'gemini_tts' | 'fish_audio' | 'elevenlabs';

export const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const MAX_TTS_TEXT_LEN = 480;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const CLOUD_TIMEOUT_MS = 2500;
const VOICE_ID_RE = /^[a-zA-Z0-9_-]{6,80}$/;

const FISH_AUDIO_ENDPOINT = 'https://api.fish.audio/v1/tts';
const ELEVENLABS_ORIGIN = 'https://api.elevenlabs.io';

let cachedGeminiKey = '';
let cachedGeminiAudioAi: GoogleGenAI | null = null;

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

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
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

function pickGeminiTtsVoice(gender: unknown, preset: unknown): {
  voice: 'Puck' | 'Charon' | 'Kore' | 'Zephyr' | 'Fenrir';
  style: string;
} {
  if (preset === 'bro') {
    return {
      voice: 'Fenrir',
      style: 'Warm, deep, confident, friendly Russian male gym-bro mentor voice, natural and upbeat',
    };
  }
  if (preset === 'mentor') {
    return {
      voice: 'Charon',
      style: 'Calm, confident, clear Russian male coach voice',
    };
  }
  if (preset === 'waifu') {
    return {
      voice: 'Zephyr',
      style: 'Sweet, warm, caring, cheerful young Russian female companion voice, natural pure Russian',
    };
  }
  if (preset === 'chibi') {
    return {
      voice: 'Zephyr',
      style: 'Bright, cheerful, friendly Russian female voice',
    };
  }
  if (gender === 'male') {
    return {
      voice: 'Puck',
      style: 'Friendly, natural, warm Russian male companion voice',
    };
  }
  return {
    voice: 'Kore',
    style: 'Warm, caring, natural Russian female companion voice',
  };
}

export async function handleCloudTtsStatusRequest(env: CloudTtsEnv): Promise<Response> {
  return jsonResponse({
    geminiConfigured: Boolean(env.GEMINI_API_KEY?.trim()),
    fishAudioConfigured: Boolean(env.FISH_AUDIO_API_KEY?.trim()),
    elevenlabsConfigured: Boolean(env.ELEVENLABS_API_KEY?.trim()),
  });
}

export async function handleCloudTtsSynthesize(
  rawBody: unknown,
  env: CloudTtsEnv,
): Promise<Response> {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
  const providerRaw = body.provider;
  if (
    providerRaw !== 'gemini_tts' &&
    providerRaw !== 'fish_audio' &&
    providerRaw !== 'elevenlabs'
  ) {
    return jsonResponse(
      { error: 'Неизвестный облачный провайдер озвучки.', code: 'INVALID_PROVIDER' },
      400,
    );
  }
  const provider: CloudTtsProvider = providerRaw;

  const text = sanitizeCloudTtsText(body.text);
  if (!text) {
    return jsonResponse({ error: 'Передайте непустой текст для озвучки.', code: 'EMPTY_TEXT' }, 400);
  }

  // ---- Built-in Gemini HD TTS (no OS voices or external voice ID required) ----
  if (provider === 'gemini_tts') {
    const apiKey = env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return jsonResponse(
        {
          error: 'На сервере не задан GEMINI_API_KEY для Gemini HD TTS.',
          code: 'NO_API_KEY',
        },
        503,
      );
    }
    const { voice, style } = pickGeminiTtsVoice(body.gender, body.preset);
    try {
      const audioAi = getGeminiAudioClient(apiKey);
      const interaction = await audioAi.interactions.create({
        model: GEMINI_TTS_MODEL,
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'ru-RU',
              voice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        return jsonResponse(
          { error: 'Модель озвучки не вернула аудиоданные.', code: 'EMPTY_AUDIO' },
          502,
        );
      }

      const bytes = decodeBase64ToBytes(audio.data);
      if (bytes.byteLength === 0) {
        return jsonResponse({ error: 'Получен пустой аудиофайл.', code: 'EMPTY_AUDIO' }, 502);
      }
      if (bytes.byteLength > MAX_AUDIO_BYTES) {
        return jsonResponse(
          { error: 'Аудиоответ превышает допустимый лимит 4 МБ.', code: 'AUDIO_TOO_LARGE' },
          502,
        );
      }

      const mimeType = audio.mime_type || 'audio/wav';
      return new Response(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
        status: 200,
        headers: {
          'content-type': mimeType.startsWith('audio/') ? mimeType : 'audio/wav',
          'cache-control': 'no-store',
        },
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      return jsonResponse(
        {
          error: info.message,
          code: info.code || 'TTS_ERROR',
        },
        info.status,
      );
    }
  }

  // ---- Optional Fish Audio / ElevenLabs proxy ----
  const voiceId = sanitizeVoiceId(body.voiceId);
  if (!voiceId) {
    return jsonResponse({ error: 'Некорректный или пустой Voice ID.', code: 'INVALID_VOICE_ID' }, 400);
  }

  const apiKey =
    provider === 'fish_audio'
      ? env.FISH_AUDIO_API_KEY?.trim()
      : env.ELEVENLABS_API_KEY?.trim();
  const envName = provider === 'fish_audio' ? 'FISH_AUDIO_API_KEY' : 'ELEVENLABS_API_KEY';

  if (!apiKey) {
    return jsonResponse(
      {
        error: `На сервере не задан ${envName}.`,
        code: 'NO_API_KEY',
      },
      503,
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);

  try {
    let upstream: Response;
    if (provider === 'fish_audio') {
      upstream = await fetch(FISH_AUDIO_ENDPOINT, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          reference_id: voiceId,
          format: 'mp3',
          latency: 'balanced',
        }),
        signal: controller.signal,
      });
    } else {
      const targetUrl = `${ELEVENLABS_ORIGIN}/v1/text-to-speech/${encodeURIComponent(voiceId)}`;
      upstream = await fetch(targetUrl, {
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
          voice_settings: {
            stability: 0.45,
            similarity_boost: 0.78,
          },
        }),
        signal: controller.signal,
      });
    }

    if (!upstream.ok) {
      return jsonResponse(
        {
          error:
            upstream.status === 401 || upstream.status === 403
              ? `Ошибка авторизации ${provider} (${upstream.status}).`
              : `Ошибка провайдера ${provider}: HTTP ${upstream.status}.`,
          code: 'UPSTREAM_ERROR',
        },
        upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
      );
    }

    const contentLengthHeader = upstream.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredLen = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredLen) && declaredLen > MAX_AUDIO_BYTES) {
        return jsonResponse(
          { error: 'Аудиоответ превышает допустимый лимит 4 МБ.', code: 'AUDIO_TOO_LARGE' },
          502,
        );
      }
    }

    const buf = await upstream.arrayBuffer();
    if (buf.byteLength === 0) {
      return jsonResponse({ error: 'Провайдер вернул пустое аудио.', code: 'EMPTY_AUDIO' }, 502);
    }
    if (buf.byteLength > MAX_AUDIO_BYTES) {
      return jsonResponse(
        { error: 'Аудиоответ превышает допустимый лимит 4 МБ.', code: 'AUDIO_TOO_LARGE' },
        502,
      );
    }

    const mimeType = upstream.headers.get('content-type') || 'audio/mpeg';
    return new Response(buf, {
      status: 200,
      headers: {
        'content-type': mimeType.startsWith('audio/') ? mimeType : 'audio/mpeg',
        'cache-control': 'no-store',
      },
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return jsonResponse(
      {
        error: isAbort
          ? 'Превышено время ожидания облачного голоса (2.5 сек).'
          : 'Не удалось связаться с облачным провайдером озвучки.',
        code: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
      },
      isAbort ? 504 : 502,
    );
  } finally {
    clearTimeout(timer);
  }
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
