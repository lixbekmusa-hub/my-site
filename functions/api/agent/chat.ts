/**
 * Cloudflare Worker entry: POST /api/agent/chat
 * Adaptive Tier 1 (low) / Tier 2 (high) gemini-helium handler with:
 * - Learned user rules injection
 * - Smart pruned site context
 * - SSE keep-alive every 4s
 * - Incremental `reply_delta` events for Streaming TTS
 */
import { GoogleGenAI } from '@google/genai';
import { extractGeminiError, repairAndParseJson } from '../health/auditSchemas.ts';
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

interface Env {
  GEMINI_API_KEY?: string;
}

interface WorkerContext {
  request: Request;
  env: Env;
}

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

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const wantsSse = (context.request.headers.get('accept') ?? '').includes('text/event-stream');
  if (!wantsSse) {
    const startedAt = Date.now();
    try {
      const interaction = await ai.interactions.create({
        model: AGENT_MODEL,
        system_instruction: systemInstruction,
        input: promptText,
        generation_config: {
          thinking_level: thinkingLevel,
          max_output_tokens: maxOutputTokens,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: AGENT_CHAT_SCHEMA as unknown as Record<string, unknown>,
        },
        store: false,
      });

      const parsed = repairAndParseJson(interaction.output_text ?? '');
      if (!parsed.ok) {
        return jsonResponse({ error: `Ошибка структуры ответа ИИ: ${parsed.error}` }, 502);
      }

      return jsonResponse({
        data: parsed.value,
        repaired: parsed.repaired,
        model: AGENT_MODEL,
        tier,
        thinkingLevel,
        durationMs: Date.now() - startedAt,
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
      let lastSentReply = '';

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
        model: AGENT_MODEL,
        tier,
        thinkingLevel,
      }));

      heartbeat = setInterval(() => {
        safeEnqueue(': keepalive\n\n');
        safeEnqueue(formatSse('status', {
          stage: accumulated.length > 0 ? 'responding' : 'thinking',
          elapsedMs: Date.now() - startedAt,
          bytes: accumulated.length,
          model: AGENT_MODEL,
          tier,
          thinkingLevel,
        }));
      }, HEARTBEAT_MS);

      try {
        const aiStream = await ai.interactions.create({
          model: AGENT_MODEL,
          system_instruction: systemInstruction,
          input: promptText,
          generation_config: {
            thinking_level: thinkingLevel,
            max_output_tokens: maxOutputTokens,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: AGENT_CHAT_SCHEMA as unknown as Record<string, unknown>,
          },
          stream: true,
          store: false,
        });

        for await (const event of aiStream) {
          if (cancelled) break;
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            accumulated += event.delta.text;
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
                tier,
                thinkingLevel,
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
            message: `Ошибка разбора ответа агента: ${parsed.error}`,
            retryable: true,
          }));
          closeStream();
          return;
        }

        safeEnqueue(formatSse('complete', {
          data: parsed.value,
          repaired: parsed.repaired,
          model: AGENT_MODEL,
          tier,
          thinkingLevel,
          durationMs: Date.now() - startedAt,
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
