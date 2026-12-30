/**
 * Cloudflare Worker endpoint: POST /api/agent/tts
 * Real server-side Text-to-Speech fallback using Gemini 3.8 Flash Lite TTS (v1beta).
 * Returns a complete WAV clip (audio/wav, 24kHz mono 16-bit) as base64.
 */
import { GoogleGenAI } from '@google/genai';
import { extractGeminiError } from '../health/auditSchemas.ts';
import { synthesizeEdgeNeural } from './edgeTts.ts';

export const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const MAX_TTS_CHARS = 500;

interface WorkerEnv {
  GEMINI_API_KEY?: string;
}

export interface AgentTtsRequestPayload {
  text?: unknown;
  gender?: unknown;
  preset?: unknown;
  provider?: unknown; // 'auto' | 'edge_neural' | 'gemini_tts'
  pitchPct?: unknown;
  ratePct?: unknown;
  lang?: unknown; // 'ru-RU' | 'ja-JP'
}

export function sanitizeTtsText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_#~>|\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TTS_CHARS);
}

export function pickGeminiTtsVoice(gender: unknown, preset: unknown): {
  voice: 'Puck' | 'Charon' | 'Kore' | 'Zephyr' | 'Fenrir';
  style: string;
} {
  const isMale = gender === 'male';
  if (isMale) {
    if (preset === 'mentor') {
      return { voice: 'Charon', style: 'Calm, confident, clear Russian male coach voice' };
    }
    return { voice: 'Puck', style: 'Friendly, natural, warm Russian male companion voice' };
  }
  if (preset === 'chibi') {
    return { voice: 'Zephyr', style: 'Bright, cheerful, friendly Russian female voice' };
  }
  return { voice: 'Kore', style: 'Warm, caring, natural Russian female companion voice' };
}

let cachedKey = '';
let cachedAudioAi: GoogleGenAI | null = null;

function getWorkerAudioAi(apiKey: string): GoogleGenAI {
  if (cachedAudioAi && cachedKey === apiKey) return cachedAudioAi;
  cachedKey = apiKey;
  cachedAudioAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
  return cachedAudioAi;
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

export async function onRequestPost(context: {
  request: Request;
  env: WorkerEnv;
}): Promise<Response> {
  let body: AgentTtsRequestPayload = {};
  try {
    body = (await context.request.json()) as AgentTtsRequestPayload;
  } catch {
    return jsonResponse({ error: 'Некорректное JSON-тело запроса.' }, 400);
  }

  const text = sanitizeTtsText(body.text);
  if (!text) {
    return jsonResponse({ error: 'Передайте непустой текст для озвучки.' }, 400);
  }

  const provider =
    body.provider === 'edge_neural' || body.provider === 'gemini_tts' ? body.provider : 'auto';
  const lang: 'ru-RU' | 'ja-JP' = body.lang === 'ja-JP' ? 'ja-JP' : 'ru-RU';

  // Fast optional Microsoft Edge Neural (`ru-RU-SvetlanaNeural` / `ja-JP-NanamiNeural`) attempt
  let edgeErrorMsg: string | null = null;
  if (provider === 'edge_neural') {
    try {
      const edgeRes = await synthesizeEdgeNeural({
        text,
        gender: body.gender,
        pitchPct: body.pitchPct,
        ratePct: body.ratePct,
        lang,
      });
      return jsonResponse({
        audioBase64: edgeRes.audioBase64,
        mimeType: edgeRes.mimeType,
        model: 'edge-neural',
        provider: 'edge_neural',
        voice: edgeRes.voice,
        durationMs: edgeRes.durationMs,
      });
    } catch (err: unknown) {
      edgeErrorMsg = err instanceof Error ? err.message : 'Edge Neural недоступен.';
      return jsonResponse(
        {
          error: edgeErrorMsg,
          code: 'EDGE_UNAVAILABLE',
          edgeFailed: true,
        },
        503,
      );
    }
  }

  const apiKey = context.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      {
        error: edgeErrorMsg || 'Серверный TTS недоступен: переменная GEMINI_API_KEY не задана на сервере.',
        code: 'NO_API_KEY',
      },
      503,
    );
  }

  const { voice, style } = pickGeminiTtsVoice(body.gender, body.preset);
  const startedAt = Date.now();

  try {
    const audioAi = getWorkerAudioAi(apiKey);
    const interaction = await audioAi.interactions.create({
      model: TTS_MODEL,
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
            language: lang,
            voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      return jsonResponse(
        {
          error: 'Модель озвучки не вернула аудиоданные.',
          code: 'EMPTY_AUDIO',
        },
        502,
      );
    }

    return jsonResponse({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      model: TTS_MODEL,
      provider: 'gemini_tts',
      voice,
      durationMs: Date.now() - startedAt,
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
