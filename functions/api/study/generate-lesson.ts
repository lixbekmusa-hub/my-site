/**
 * Cloudflare Worker / Pages Function: POST /api/study/generate-lesson
 * Generates 1 checkpointed exam-ready lesson matching NetGuard's CompactLesson shape
 * plus examTraps, flashcards, and quizList. Streams SSE with 4s `: keepalive`.
 */
import {
  resolveKeyPool,
  selectCandidates,
  type AiRouterEnv,
} from '../_shared/aiRouter.ts';
import {
  AdapterHttpError,
  streamTextWithRouter,
} from '../_shared/aiAdapters.ts';
import type { AiRouteMeta } from '../_shared/aiTypes.ts';
import {
  GENERATE_LESSON_SCHEMA,
  GENERATE_LESSON_SYSTEM_INSTRUCTION,
  STUDY_AI_MODEL,
  formatQualityRetryFeedback,
  repairAndParseJson,
  resolveLessonThinkingLevel,
  validateLessonQuality,
  type StudyDepthMode,
  type StudySourceKind,
} from './studySchemas.ts';

interface PagesContext {
  request: Request;
  env: AiRouterEnv;
}

const HEARTBEAT_MS = 4000;
const MAX_CONTEXT_CHARS = 36_000;

interface GenerateLessonBody {
  courseTitle?: unknown;
  categoryName?: unknown;
  sourceKind?: unknown;
  depth?: unknown;
  outline?: unknown;
  sourceContext?: unknown;
  totalLessons?: unknown;
  lessonIndex?: unknown;
  retryFeedback?: unknown;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const pool = resolveKeyPool(context.env, context.request);
  const candidates = selectCandidates(pool, { capabilities: ['text'] });
  if (candidates.length === 0) {
    return jsonResponse(
      { error: 'Нет доступных API-ключей ИИ для генерации урока. Настройте пул в «Настройки → Провайдеры ИИ».' },
      503,
    );
  }

  let body: GenerateLessonBody;
  try {
    body = (await context.request.json()) as GenerateLessonBody;
  } catch {
    return jsonResponse({ error: 'Некорректное тело запроса JSON.' }, 400);
  }

  if (!body.outline || typeof body.outline !== 'object') {
    return jsonResponse({ error: 'Не передан план урока (outline).' }, 400);
  }

  const courseTitle = typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 160) : 'Учебный курс';
  const categoryName = typeof body.categoryName === 'string' ? body.categoryName.trim().slice(0, 80) : '';
  const sourceKind: StudySourceKind =
    body.sourceKind === 'pdf' || body.sourceKind === 'video' || body.sourceKind === 'audio'
      ? body.sourceKind
      : 'text';
  const depth: StudyDepthMode =
    body.depth === 'express' || body.depth === 'deep' ? body.depth : 'auto';
  const rawContext = typeof body.sourceContext === 'string' ? body.sourceContext.trim() : '';
  if (!rawContext) {
    return jsonResponse({ error: 'Не передан контекст источника для генерации урока.' }, 400);
  }
  const sourceContext = rawContext.length > MAX_CONTEXT_CHARS
    ? `${rawContext.slice(0, MAX_CONTEXT_CHARS)}\n\n[Контекст усечён]`
    : rawContext;

  const totalLessons = typeof body.totalLessons === 'number' ? Math.max(1, Math.round(body.totalLessons)) : 1;
  const lessonIndex = typeof body.lessonIndex === 'number' ? Math.max(1, Math.round(body.lessonIndex)) : 1;
  const thinkingLevel = resolveLessonThinkingLevel(depth, sourceKind);
  const maxOutputTokens = depth === 'express' ? 4096 : 8192;
  const externalRetryFeedback = Array.isArray(body.retryFeedback)
    ? body.retryFeedback.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).join('\n')
    : typeof body.retryFeedback === 'string'
      ? body.retryFeedback.trim()
      : '';

  const depthGuidance =
    depth === 'express'
      ? 'Режим Экспресс-шпаргалка: плотно и БЕЗ ВОДЫ, но строго сохрани все квоты: 4 карточки зубрёжки, 4 вопроса квиза (с разбором неверных вариантов), 2 ловушки, 2–3 абзаца теории.'
      : depth === 'deep'
        ? 'Режим Полная зубрёжка к экзамену: МАКСИМУМ глубины, формул, исключений, числовых примеров и разбора подвохов; 5–6 карточек зубрёжки, 5–6 вопросов квиза, 3 ловушки, 4–5 подробных абзацев теории.'
        : 'Режим Авто: глубокий, понятный и не халтурный разбор; минимум 4 карточки зубрёжки, 4 вопроса квиза, 2–3 ловушки, 3–5 подробных абзацев теории.';

  const basePrompt = [
    `Курс: ${courseTitle}${categoryName ? ` (Раздел: ${categoryName})` : ''}.`,
    `Урок ${lessonIndex} из ${totalLessons}. Тип источника: ${sourceKind}.`,
    depthGuidance,
    `План этого урока (lessonOutline, обязательно раскрой ВСЕ пункты keyTopics и requiredFacts): ${JSON.stringify(body.outline)}`,
    externalRetryFeedback ? `\n${externalRetryFeedback}\n` : '',
    'Опирайся строго на релевантный материал источника ниже. Если он на иностранном языке — переведи и адаптируй ВСЕ объяснения на русский в формате «Русский перевод (Original Term)»:',
    '--- КОНТЕКСТ ИСТОЧНИКА ---',
    sourceContext,
    '--- КОНЕЦ КОНТЕКСТА ---',
  ].filter(Boolean).join('\n');

  const encoder = new TextEncoder();
  let cancelled = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const startedAt = Date.now();
      let accumulated = '';
      let thoughtTicks = 0;
      let lastDeltaEmit = 0;
      let activeModel = candidates[0]?.model ?? STUDY_AI_MODEL;
      let activeProvider = candidates[0]?.provider ?? 'gemini';
      let lastRouteMeta: AiRouteMeta | null = null;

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
        lessonIndex,
        totalLessons,
        thinkingLevel,
        elapsedMs: 0,
        bytes: 0,
        approxTokens: 0,
        provider: activeProvider,
        model: activeModel,
      }));

      heartbeat = setInterval(() => {
        safeEnqueue(': keepalive\n\n');
        safeEnqueue(formatSse('status', {
          stage: accumulated.length > 0 ? 'generating' : 'thinking',
          lessonIndex,
          totalLessons,
          thinkingLevel,
          elapsedMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
          thoughtTicks,
          provider: activeProvider,
          model: activeModel,
        }));
      }, HEARTBEAT_MS);

      const runSingleAttempt = async (promptText: string, attempt: number): Promise<{ text: string; meta: AiRouteMeta }> => {
        accumulated = '';
        const res = await streamTextWithRouter(
          context.env,
          pool,
          {
            systemInstruction: GENERATE_LESSON_SYSTEM_INSTRUCTION,
            input: promptText,
            jsonSchema: GENERATE_LESSON_SCHEMA as unknown as Record<string, unknown>,
            expectJson: true,
            thinkingLevel,
            maxOutputTokens,
            capabilities: ['text'],
            ttfbTimeoutMs: 16_000,
          },
          (event) => {
            if (cancelled) return;
            if (event.type === 'failover' && event.failover) {
              activeModel = event.failover.toModel;
              activeProvider = event.failover.toProvider;
              safeEnqueue(formatSse('status', {
                stage: 'failover',
                attempt,
                lessonIndex,
                totalLessons,
                thinkingLevel,
                elapsedMs: Date.now() - startedAt,
                provider: activeProvider,
                model: activeModel,
                failover: event.failover,
                message: `↻ Auto-Failover: ${event.failover.fromProvider} ${event.failover.fromKeyLabel} → ${event.failover.toProvider} ${event.failover.toKeyLabel}`,
              }));
              return;
            }
            if (event.type === 'thought') {
              thoughtTicks += 1;
              return;
            }
            if (event.type === 'text' && event.text) {
              accumulated += event.text;
              const now = Date.now();
              if (now - lastDeltaEmit >= 250) {
                lastDeltaEmit = now;
                safeEnqueue(formatSse('delta', {
                  stage: attempt > 1 ? 'retrying' : 'generating',
                  attempt,
                  lessonIndex,
                  totalLessons,
                  thinkingLevel,
                  elapsedMs: now - startedAt,
                  bytes: accumulated.length,
                  approxTokens: Math.ceil(accumulated.length / 4),
                  provider: activeProvider,
                  model: activeModel,
                }));
              }
            }
          },
        );
        return { text: res.text, meta: res.meta };
      };

      try {
        const firstAttempt = await runSingleAttempt(basePrompt, 1);
        let rawText = firstAttempt.text;
        lastRouteMeta = firstAttempt.meta;
        if (cancelled) return;

        let parsed = repairAndParseJson(rawText);
        let quality = parsed.ok ? validateLessonQuality(parsed.value, depth) : null;

        const severeIssues = quality?.issues.filter((i) =>
          i.code === 'english_ratio'
          || i.code === 'slop_detected'
          || i.code === 'missing_flashcards'
          || i.code === 'missing_quiz'
          || i.code === 'thin_theory'
          || i.code === 'missing_traps',
        ) ?? [];

        if (!cancelled && (!parsed.ok || severeIssues.length > 0)) {
          const feedback = !parsed.ok
            ? `Предыдущий JSON был повреждён (${parsed.error}). Верни строго валидный, полный JSON урока без обрывов!`
            : formatQualityRetryFeedback(severeIssues);
          safeEnqueue(formatSse('status', {
            stage: 'retrying',
            attempt: 2,
            lessonIndex,
            totalLessons,
            thinkingLevel,
            elapsedMs: Date.now() - startedAt,
            reason: !parsed.ok ? 'JSON_REPAIR_RETRY' : severeIssues.map((s) => s.code).join(','),
            message: !parsed.ok
              ? `Повтор урока ${lessonIndex}: восстановление JSON…`
              : `Анти-лень повтор урока ${lessonIndex}: исправляем ${severeIssues.map((s) => s.code).join(', ')}…`,
            provider: activeProvider,
            model: activeModel,
          }));
          const retryAttempt = await runSingleAttempt(`${basePrompt}\n\n${feedback}`, 2);
          rawText = retryAttempt.text;
          lastRouteMeta = retryAttempt.meta;
          if (cancelled) return;
          const retryParsed = repairAndParseJson(rawText);
          if (retryParsed.ok) {
            const retryQuality = validateLessonQuality(retryParsed.value, depth);
            if (!parsed.ok || !quality || retryQuality.issues.length <= quality.issues.length) {
              parsed = retryParsed;
              quality = retryQuality;
            }
          }
        }

        if (!parsed.ok) {
          safeEnqueue(formatSse('error', {
            status: 502,
            code: 'JSON_PARSE_ERROR',
            message: `Ошибка структуры JSON урока ${lessonIndex}: ${parsed.error}`,
            retryable: true,
            route: lastRouteMeta,
          }));
          closeStream();
          return;
        }

        safeEnqueue(formatSse('complete', {
          data: parsed.value,
          repaired: parsed.repaired,
          qualityOk: quality?.ok ?? false,
          qualityIssues: quality?.issues ?? [],
          latinRatio: quality?.latinRatio ?? 0,
          thinkingLevel,
          model: lastRouteMeta?.model ?? activeModel,
          route: lastRouteMeta,
          durationMs: Date.now() - startedAt,
          bytes: rawText.length,
          approxTokens: Math.ceil(rawText.length / 4),
        }));
      } catch (err: unknown) {
        const status = err instanceof AdapterHttpError && err.status ? err.status : 502;
        const message = err instanceof Error ? err.message : 'Ошибка генерации урока.';
        safeEnqueue(formatSse('error', {
          status,
          code: status === 429 ? 'RATE_LIMIT' : status === 401 ? 'AUTH_ERROR' : 'UPSTREAM_ERROR',
          message,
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
