/**
 * Cloudflare Worker / Express entry: POST /api/health/food-scan
 * Multimodal food decomposition powered by the Multi-Key & Multi-Provider AI Router.
 * Automatically enforces `vision` capability filtering when an image is attached,
 * and allows full text-provider fallback when scanning text-only descriptions.
 */
import { repairAndParseJson } from './auditSchemas.ts';
import {
  buildRouteHeaders,
  getPoolNextCooldownInfo,
  maskApiKey,
  resolveKeyPool,
  selectCandidates,
  type AiRouterEnv,
} from '../_shared/aiRouter.ts';
import {
  AdapterHttpError,
  executeTextWithRouter,
  streamTextWithRouter,
  type UnifiedContentBlock,
} from '../_shared/aiAdapters.ts';
import type { AiCapability, AiProviderId } from '../_shared/aiTypes.ts';

const HEALTH_ALLOWED_PROVIDERS: AiProviderId[] = ['gemini'];
import {
  FOOD_SCAN_MODEL,
  FOOD_SCAN_SCHEMA,
  FOOD_SCAN_SYSTEM_INSTRUCTION,
  buildFoodScanPrompt,
  sanitizeFoodContext,
  type FoodScanRequestPayload,
} from './foodSchemas.ts';

interface WorkerContext {
  request: Request;
  env: AiRouterEnv;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const HEARTBEAT_MS = 4000;

function jsonResponse(payload: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(extraHeaders ?? {}),
    },
  });
}

function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function onRequestPost(context: WorkerContext): Promise<Response> {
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
    return jsonResponse({ error: 'Приложите фото блюда или опишите его текстом.' }, 400);
  }

  if (hasImage) {
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return jsonResponse({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' }, 400);
    }
    if (imageBase64.length > 8_500_000) {
      return jsonResponse({ error: 'Фото слишком большое (лимит ~6 МБ).' }, 413);
    }
  }

  const capabilities: AiCapability[] = hasImage ? ['vision'] : ['text'];
  const pool = resolveKeyPool(context.env, context.request);
  const candidates = selectCandidates(pool, {
    capabilities,
    allowedProviders: HEALTH_ALLOWED_PROVIDERS,
    strictProvider: true,
  });
  const wantsSseEarly = (context.request.headers.get('accept') ?? '').includes('text/event-stream');
  if (candidates.length === 0) {
    const cd = getPoolNextCooldownInfo(pool, capabilities, HEALTH_ALLOWED_PROVIDERS);
    if (cd.coolingCount > 0 && cd.retryAfterSec !== null && !cd.allDailyExhausted) {
      if (!wantsSseEarly || cd.retryAfterSec > 40) {
        return jsonResponse(
          {
            error: `Все ключи Google Gemini временно в RPM-паузе. Повторите через ${cd.retryAfterSec} сек (подмена провайдером отключена).`,
            retryAfterSec: cd.retryAfterSec,
          },
          429,
        );
      }
    } else if (cd.allDailyExhausted) {
      return jsonResponse(
        {
          error: 'Дневная квота исчерпана на всех активных ключах Google Gemini. Добавьте резервный AIza-ключ в «Настройки → Провайдеры ИИ» (подмена провайдером для сканера еды запрещена).',
        },
        429,
      );
    } else {
      return jsonResponse(
        {
          error: 'Нет доступных ключей Google Gemini (GEMINI_API_KEYS / AIza...). Для сканера еды и КБЖУ разрешён строго Google Gemini.',
        },
        503,
      );
    }
  }

  const promptText = buildFoodScanPrompt({
    hasImage,
    description: ctx.description,
    cuisine: ctx.cuisine,
    plateSize: ctx.plateSize,
    oilLevel: ctx.oilLevel,
  });

  const inputBlocks: UnifiedContentBlock[] = [];
  if (hasImage) {
    inputBlocks.push({ type: 'image', mime_type: mimeType, data: imageBase64 });
  }
  inputBlocks.push({ type: 'text', text: promptText });

  const thinkingLevel: 'minimal' | 'medium' = body.deepMode === true ? 'medium' : 'minimal';
  const maxOutputTokens = 2200;
  const schemaObj = FOOD_SCAN_SCHEMA as unknown as Record<string, unknown>;

  const wantsSse = (context.request.headers.get('accept') ?? '').includes('text/event-stream');
  if (!wantsSse) {
    const startedAt = Date.now();
    try {
      const result = await executeTextWithRouter(context.env, pool, {
        systemInstruction: FOOD_SCAN_SYSTEM_INSTRUCTION,
        input: inputBlocks,
        jsonSchema: schemaObj,
        expectJson: true,
        thinkingLevel,
        maxOutputTokens,
        capabilities,
        allowedProviders: HEALTH_ALLOWED_PROVIDERS,
        strictProvider: true,
        ttfbTimeoutMs: hasImage ? 15_000 : 8_500,
      });

      const parsed = repairAndParseJson(result.text);
      if (!parsed.ok) {
        return jsonResponse({ error: `Ошибка структуры JSON: ${parsed.error}`, route: result.meta }, 502, buildRouteHeaders(result.meta));
      }

      return jsonResponse(
        {
          data: parsed.value,
          repaired: parsed.repaired,
          model: result.meta.model,
          route: result.meta,
          durationMs: Date.now() - startedAt,
          analyzedAt: new Date().toISOString(),
        },
        200,
        buildRouteHeaders(result.meta),
      );
    } catch (err: unknown) {
      const status = err instanceof AdapterHttpError && err.status ? err.status : 502;
      const message = err instanceof Error ? err.message : 'Ошибка анализа блюда.';
      return jsonResponse({ error: message }, status);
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
      let activeModel = candidates[0]?.model ?? FOOD_SCAN_MODEL;
      let activeProvider: AiProviderId = candidates[0]?.provider ?? 'gemini';
      let activeKeyLabel = candidates[0]?.label ?? '';
      let activeMaskedKey = candidates[0] ? maskApiKey(candidates[0].apiKey) : '';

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
        provider: activeProvider,
        model: activeModel,
        keyLabel: activeKeyLabel || undefined,
        maskedKey: activeMaskedKey || undefined,
      }));

      heartbeat = setInterval(() => {
        safeEnqueue(': keepalive\n\n');
        safeEnqueue(formatSse('status', {
          stage: accumulated.length > 0 ? 'generating' : 'analyzing',
          elapsedMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
          provider: activeProvider,
          model: activeModel,
          keyLabel: activeKeyLabel || undefined,
          maskedKey: activeMaskedKey || undefined,
        }));
      }, HEARTBEAT_MS);

      try {
        const result = await streamTextWithRouter(
          context.env,
          pool,
          {
            systemInstruction: FOOD_SCAN_SYSTEM_INSTRUCTION,
            input: inputBlocks,
            jsonSchema: schemaObj,
            expectJson: true,
            thinkingLevel,
            maxOutputTokens,
            capabilities,
            allowedProviders: HEALTH_ALLOWED_PROVIDERS,
            strictProvider: true,
            maxCooldownWaitSec: 40,
            ttfbTimeoutMs: hasImage ? 15_000 : 8_500,
          },
          (event) => {
            if (cancelled) return;
            if (event.type === 'status') {
              if (event.attempt) {
                activeProvider = event.attempt.provider;
                activeModel = event.attempt.model;
                activeKeyLabel = event.attempt.keyLabel;
                activeMaskedKey = event.attempt.maskedKey;
              }
              safeEnqueue(formatSse('status', {
                stage: accumulated.length > 0 ? 'generating' : 'connecting',
                elapsedMs: Date.now() - startedAt,
                bytes: accumulated.length,
                approxTokens: Math.ceil(accumulated.length / 4),
                provider: activeProvider,
                model: activeModel,
                keyLabel: activeKeyLabel || undefined,
                maskedKey: activeMaskedKey || undefined,
                message: event.message,
              }));
              return;
            }
            if (event.type === 'failover' && event.failover) {
              activeModel = event.failover.toModel;
              activeProvider = event.failover.toProvider;
              activeKeyLabel = event.failover.toKeyLabel;
              if (event.attempt?.maskedKey) activeMaskedKey = event.attempt.maskedKey;
              safeEnqueue(formatSse('status', {
                stage: 'failover',
                elapsedMs: Date.now() - startedAt,
                provider: activeProvider,
                model: activeModel,
                keyLabel: activeKeyLabel || undefined,
                maskedKey: activeMaskedKey || undefined,
                failover: event.failover,
                message: `↻ Gemini Key Failover: ${event.failover.fromKeyLabel} → ${event.failover.toKeyLabel} (${event.failover.reason})`,
              }));
              return;
            }
            if (event.type === 'text' && event.text) {
              accumulated += event.text;
              const now = Date.now();
              if (now - lastDeltaEmit >= 200) {
                lastDeltaEmit = now;
                safeEnqueue(formatSse('delta', {
                  stage: 'generating',
                  elapsedMs: now - startedAt,
                  bytes: accumulated.length,
                  approxTokens: Math.ceil(accumulated.length / 4),
                  provider: activeProvider,
                  model: activeModel,
                  keyLabel: activeKeyLabel || undefined,
                  maskedKey: activeMaskedKey || undefined,
                }));
              }
            }
          },
        );

        if (cancelled) return;
        const parsed = repairAndParseJson(result.text);
        if (!parsed.ok) {
          safeEnqueue(formatSse('error', {
            status: 502,
            code: 'JSON_PARSE_ERROR',
            message: `Ошибка разбора ответа ИИ: ${parsed.error}`,
            retryable: true,
            route: result.meta,
          }));
          closeStream();
          return;
        }

        safeEnqueue(formatSse('complete', {
          data: parsed.value,
          repaired: parsed.repaired,
          model: result.meta.model,
          provider: result.meta.provider,
          route: result.meta,
          durationMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
          analyzedAt: new Date().toISOString(),
        }));
      } catch (err: unknown) {
        const status = err instanceof AdapterHttpError && err.status ? err.status : 502;
        const msg = err instanceof Error ? err.message : 'Ошибка анализа блюда.';
        safeEnqueue(formatSse('error', {
          status,
          code: status === 429 ? 'RATE_LIMIT' : status === 401 ? 'AUTH_ERROR' : 'UPSTREAM_ERROR',
          message: msg,
          provider: activeProvider,
          model: activeModel,
          keyLabel: activeKeyLabel || undefined,
          retryable: status === 429 || status >= 500,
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
