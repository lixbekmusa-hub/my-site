/**
 * Cloudflare Worker entry: POST /api/health/food-scan
 * Fast multimodal food decomposition & nutrition analyzer using gemini-helium.
 * Supports SSE streaming (with 4s keep-alive heartbeats) when Accept includes text/event-stream,
 * or standard JSON otherwise.
 */
import { GoogleGenAI } from '@google/genai';
import { extractGeminiError, repairAndParseJson } from './auditSchemas.ts';
import {
  FOOD_SCAN_MODEL,
  FOOD_SCAN_SCHEMA,
  FOOD_SCAN_SYSTEM_INSTRUCTION,
  buildFoodScanPrompt,
  sanitizeFoodContext,
  type FoodScanRequestPayload,
} from './foodSchemas.ts';

interface Env {
  GEMINI_API_KEY?: string;
}

interface WorkerContext {
  request: Request;
  env: Env;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const HEARTBEAT_MS = 4000;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function onRequestPost(context: WorkerContext): Promise<Response> {
  const apiKey = context.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      { error: 'API-ключ Gemini не настроен на сервере. Добавьте GEMINI_API_KEY в настройки окружения.' },
      503,
    );
  }

  let body: FoodScanRequestPayload;
  try {
    body = (await context.request.json()) as FoodScanRequestPayload;
  } catch {
    return jsonResponse({ error: 'Некорректное тело запроса JSON.' }, 400);
  }

  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const ctx = sanitizeFoodContext(body);

  const hasImage = imageBase64.length > 0;
  if (!hasImage && !ctx.description) {
    return jsonResponse(
      { error: 'Приложите фото блюда или опишите его текстом.' },
      400,
    );
  }

  if (hasImage) {
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return jsonResponse({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' }, 400);
    }
    if (imageBase64.length > 8_500_000) {
      return jsonResponse({ error: 'Фото слишком большое (лимит ~6 МБ).' }, 413);
    }
  }

  const promptText = buildFoodScanPrompt({
    hasImage,
    description: ctx.description,
    cuisine: ctx.cuisine,
    plateSize: ctx.plateSize,
    oilLevel: ctx.oilLevel,
  });

  const inputBlocks: Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }> = [];
  if (hasImage) {
    inputBlocks.push({ type: 'image', mime_type: mimeType, data: imageBase64 });
  }
  inputBlocks.push({ type: 'text', text: promptText });

  const thinkingLevel: 'minimal' | 'medium' = body.deepMode === true ? 'medium' : 'minimal';
  const maxOutputTokens = 2200;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const wantsSse = (context.request.headers.get('accept') ?? '').includes('text/event-stream');
  if (!wantsSse) {
    const startedAt = Date.now();
    try {
      const interaction = await ai.interactions.create({
        model: FOOD_SCAN_MODEL,
        system_instruction: FOOD_SCAN_SYSTEM_INSTRUCTION,
        input: inputBlocks,
        generation_config: {
          thinking_level: thinkingLevel,
          max_output_tokens: maxOutputTokens,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: FOOD_SCAN_SCHEMA as unknown as Record<string, unknown>,
        },
        store: false,
      });

      const rawText = interaction.output_text ?? '';
      const parsed = repairAndParseJson(rawText);
      if (!parsed.ok) {
        return jsonResponse({ error: `Ошибка структуры JSON: ${parsed.error}` }, 502);
      }

      return jsonResponse({
        data: parsed.value,
        repaired: parsed.repaired,
        model: FOOD_SCAN_MODEL,
        durationMs: Date.now() - startedAt,
        analyzedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      return jsonResponse({ error: info.message, code: info.code }, info.status);
    }
  }

  const encoder = new TextEncoder();
  let cancelled = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const startedAt = Date.now();
      let accumulated = '';
      let lastDeltaEmit = 0;

      const safeEnqueue = (chunk: string) => {
        if (cancelled) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cancelled = true;
        }
      };

      const closeStream = () => {
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = undefined;
        }
        if (cancelled) return;
        cancelled = true;
        try {
          controller.close();
        } catch {
          // Ignore double-close
        }
      };

      safeEnqueue(formatSse('status', {
        stage: 'connecting',
        elapsedMs: 0,
        bytes: 0,
        approxTokens: 0,
        model: FOOD_SCAN_MODEL,
      }));

      heartbeat = setInterval(() => {
        safeEnqueue(': keepalive\n\n');
        safeEnqueue(formatSse('status', {
          stage: accumulated.length > 0 ? 'generating' : 'analyzing',
          elapsedMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
          model: FOOD_SCAN_MODEL,
        }));
      }, HEARTBEAT_MS);

      try {
        const aiStream = await ai.interactions.create({
          model: FOOD_SCAN_MODEL,
          system_instruction: FOOD_SCAN_SYSTEM_INSTRUCTION,
          input: inputBlocks,
          generation_config: {
            thinking_level: thinkingLevel,
            max_output_tokens: maxOutputTokens,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: FOOD_SCAN_SCHEMA as unknown as Record<string, unknown>,
          },
          stream: true,
          store: false,
        });

        for await (const event of aiStream) {
          if (cancelled) break;
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            accumulated += event.delta.text;
            const now = Date.now();
            if (now - lastDeltaEmit >= 200) {
              lastDeltaEmit = now;
              safeEnqueue(formatSse('delta', {
                stage: 'generating',
                elapsedMs: now - startedAt,
                bytes: accumulated.length,
                approxTokens: Math.ceil(accumulated.length / 4),
              }));
            }
          }
        }

        if (cancelled) return;
        const parsed = repairAndParseJson(accumulated);
        if (!parsed.ok) {
          safeEnqueue(formatSse('error', {
            status: 502,
            code: 'JSON_PARSE_ERROR',
            message: `Ошибка разбора ответа ИИ: ${parsed.error}`,
            retryable: true,
          }));
          closeStream();
          return;
        }

        safeEnqueue(formatSse('complete', {
          data: parsed.value,
          repaired: parsed.repaired,
          model: FOOD_SCAN_MODEL,
          durationMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
          analyzedAt: new Date().toISOString(),
        }));
      } catch (err: unknown) {
        const info = extractGeminiError(err);
        safeEnqueue(formatSse('error', {
          status: info.status,
          code: info.code,
          message: info.message,
          retryable: info.retryable,
        }));
      } finally {
        closeStream();
      }
    },
    cancel() {
      cancelled = true;
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = undefined;
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-cache, no-transform',
      'connection': 'keep-alive',
      'x-accel-buffering': 'no',
    },
  });
}
