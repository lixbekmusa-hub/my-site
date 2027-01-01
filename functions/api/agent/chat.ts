/**
 * Cloudflare Worker / Express entry: POST /api/agent/chat
 * Powered by the Multi-Key & Multi-Provider AI Router with:
 * - Zero-waste sticky fast winner + instant 429/401/402/503/timeout failover
 * - Pre-first-byte SSE failover (client transparently receives failover status event)
 * - Learned user rules injection & smart pruned site context
 * - Incremental `reply_delta` events for Streaming TTS
 */
import { repairAndParseJson } from '../health/auditSchemas.ts';
import {
  buildRouteHeaders,
  resolveKeyPool,
  selectCandidates,
  type AiRouterEnv,
} from '../_shared/aiRouter.ts';
import {
  AdapterHttpError,
  executeTextWithRouter,
  streamTextWithRouter,
} from '../_shared/aiAdapters.ts';
import {
  AGENT_CHAT_SCHEMA,
  AGENT_MODEL,
  buildAgentContextPrompt,
  buildAgentSystemInstruction,
  extractPartialJsonStringField,
  sanitizeLearnedRules,
  sanitizePersona,
  sanitizeTierAndThinking,
  type AgentChatRequestPayload,
} from './agentSchemas.ts';

interface WorkerContext {
  request: Request;
  env: AiRouterEnv;
}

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
  const pool = resolveKeyPool(context.env, context.request);
  const candidates = selectCandidates(pool, { capabilities: ['text'] });
  if (candidates.length === 0) {
    return jsonResponse(
      { error: 'Нет доступных API-ключей ИИ. Задайте ключи на сервере (GEMINI_API_KEYS, GROQ_API_KEY и др.) или добавьте в «Настройки → Провайдеры ИИ».' },
      503,
    );
  }

  let body: AgentChatRequestPayload;
  try {
    body = (await context.request.json()) as AgentChatRequestPayload;
  } catch {
    return jsonResponse({ error: 'Некорректное тело запроса JSON.' }, 400);
  }

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) {
    return jsonResponse({ error: 'Введите сообщение или продиктуйте команду.' }, 400);
  }

  const persona = sanitizePersona(body.persona);
  const { tier, thinkingLevel, maxOutputTokens } = sanitizeTierAndThinking(body.tier, body.thinkingLevel);
  const learnedRules = sanitizeLearnedRules(body.learnedRules);
  const systemInstruction = buildAgentSystemInstruction(persona, { tier, learnedRules });
  const promptText = buildAgentContextPrompt(message, body.history, body.siteContext, tier);
  const schemaObj = AGENT_CHAT_SCHEMA as unknown as Record<string, unknown>;

  const wantsSse = (context.request.headers.get('accept') ?? '').includes('text/event-stream');
  if (!wantsSse) {
    const startedAt = Date.now();
    try {
      const result = await executeTextWithRouter(context.env, pool, {
        systemInstruction,
        input: promptText,
        jsonSchema: schemaObj,
        expectJson: true,
        thinkingLevel,
        maxOutputTokens,
        capabilities: ['text'],
        ttfbTimeoutMs: tier === 2 ? 12_000 : 8_000,
      });

      const parsed = repairAndParseJson(result.text);
      if (!parsed.ok) {
        return jsonResponse(
          { error: `Ошибка структуры ответа ИИ: ${parsed.error}`, route: result.meta },
          502,
          buildRouteHeaders(result.meta),
        );
      }

      return jsonResponse(
        {
          data: parsed.value,
          repaired: parsed.repaired,
          model: result.meta.model,
          route: result.meta,
          tier,
          thinkingLevel,
          durationMs: Date.now() - startedAt,
        },
        200,
        buildRouteHeaders(result.meta),
      );
    } catch (err: unknown) {
      const status = err instanceof AdapterHttpError && err.status ? err.status : 502;
      const msg = err instanceof Error ? err.message : 'Ошибка соединения с ИИ-провайдером.';
      return jsonResponse({ error: msg }, status);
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
      let lastSentReply = '';
      let activeModel = candidates[0]?.model ?? AGENT_MODEL;
      let activeProvider = candidates[0]?.provider ?? 'gemini';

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
        stage: 'thinking',
        elapsedMs: 0,
        model: activeModel,
        provider: activeProvider,
        tier,
        thinkingLevel,
      }));

      heartbeat = setInterval(() => {
        safeEnqueue(': keepalive\n\n');
        safeEnqueue(formatSse('status', {
          stage: accumulated.length > 0 ? 'responding' : 'thinking',
          elapsedMs: Date.now() - startedAt,
          bytes: accumulated.length,
          model: activeModel,
          provider: activeProvider,
          tier,
          thinkingLevel,
        }));
      }, HEARTBEAT_MS);

      try {
        const result = await streamTextWithRouter(
          context.env,
          pool,
          {
            systemInstruction,
            input: promptText,
            jsonSchema: schemaObj,
            expectJson: true,
            thinkingLevel,
            maxOutputTokens,
            capabilities: ['text'],
            ttfbTimeoutMs: tier === 2 ? 12_000 : 8_000,
          },
          (event) => {
            if (cancelled) return;
            if (event.type === 'failover' && event.failover) {
              activeModel = event.failover.toModel;
              activeProvider = event.failover.toProvider;
              safeEnqueue(formatSse('status', {
                stage: 'failover',
                elapsedMs: Date.now() - startedAt,
                provider: event.failover.toProvider,
                model: event.failover.toModel,
                failover: event.failover,
                message: `↻ Auto-Failover: ${event.failover.fromProvider} ${event.failover.fromKeyLabel} (${event.failover.reason}) → ${event.failover.toProvider} ${event.failover.toKeyLabel}`,
                tier,
                thinkingLevel,
              }));
              return;
            }
            if (event.type === 'text' && event.text) {
              accumulated += event.text;
              const now = Date.now();
              if (now - lastDeltaEmit >= 160) {
                lastDeltaEmit = now;
                const replyPrefix = extractPartialJsonStringField(accumulated, 'reply');
                if (replyPrefix && replyPrefix.length > lastSentReply.length) {
                  lastSentReply = replyPrefix;
                  safeEnqueue(formatSse('reply_delta', {
                    text: replyPrefix,
                    elapsedMs: now - startedAt,
                    tier,
                  }));
                }
                safeEnqueue(formatSse('delta', {
                  stage: 'responding',
                  elapsedMs: now - startedAt,
                  bytes: accumulated.length,
                  provider: activeProvider,
                  model: activeModel,
                  tier,
                  thinkingLevel,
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
            message: `Ошибка разбора ответа агента: ${parsed.error}`,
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
          route: result.meta,
          tier,
          thinkingLevel,
          durationMs: Date.now() - startedAt,
        }));
      } catch (err: unknown) {
        const status = err instanceof AdapterHttpError && err.status ? err.status : 502;
        const messageText = err instanceof Error ? err.message : 'Ошибка соединения с ИИ-провайдером.';
        safeEnqueue(formatSse('error', {
          status,
          code: status === 429 ? 'RATE_LIMIT' : status === 401 ? 'AUTH_ERROR' : 'UPSTREAM_ERROR',
          message: messageText,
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
      'x-ai-initial-provider': candidates[0]?.provider ?? 'gemini',
      'x-ai-initial-key': candidates[0]?.label ?? '',
    },
  });
}
