/**
 * Cloudflare Worker / Pages Function: POST /api/study/generate-lesson
 * Generates 1 checkpointed exam-ready lesson matching NetGuard's CompactLesson shape
 * plus examTraps, flashcards, quizList, and (in `qa_bank` mode) full `qaBreakdown`
 * covering ALL 10–15 questions in the batch with ZERO 4/6 cap.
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
  QA_LESSON_SCHEMA,
  QA_LESSON_SYSTEM_INSTRUCTION,
  STUDY_AI_MODEL,
  expandCompactQaLessonPayload,
  formatQualityRetryFeedback,
  repairAndParseJson,
  resolveLessonThinkingLevel,
  validateLessonQuality,
  type DetectedMaterialType,
  type StudyDepthMode,
  type StudySourceKind,
} from './studySchemas.ts';
import type { ExtractedQaItem } from './qaExtractor.ts';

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
  materialType?: unknown;
  qaItems?: unknown;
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

function sanitizeBatchQaItems(raw: unknown): ExtractedQaItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ExtractedQaItem[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const it = raw[i];
    if (!it || typeof it !== 'object') continue;
    const obj = it as Record<string, unknown>;
    const question = typeof obj.question === 'string' ? obj.question.trim().slice(0, 600) : '';
    if (!question) continue;
    out.push({
      qIndex: typeof obj.qIndex === 'number' && Number.isFinite(obj.qIndex) ? Math.max(1, Math.round(obj.qIndex)) : i + 1,
      sourceNumber: typeof obj.sourceNumber === 'string' && obj.sourceNumber.trim() ? obj.sourceNumber.trim().slice(0, 16) : undefined,
      question,
      options: Array.isArray(obj.options)
        ? obj.options.map((o) => String(o ?? '').trim().slice(0, 260)).filter(Boolean).slice(0, 6)
        : undefined,
      answer: typeof obj.answer === 'string' ? obj.answer.trim().slice(0, 900) : '',
      chunkIndex: typeof obj.chunkIndex === 'number' ? Math.max(1, Math.round(obj.chunkIndex)) : 1,
    });
  }
  return out;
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
  const qaItems = sanitizeBatchQaItems(body.qaItems);
  const materialType: DetectedMaterialType =
    body.materialType === 'qa_bank' || qaItems.length >= 4 ? 'qa_bank' : 'lecture';
  const isQaMode = materialType === 'qa_bank' && qaItems.length > 0;

  const rawContext = typeof body.sourceContext === 'string' ? body.sourceContext.trim() : '';
  if (!rawContext && !isQaMode) {
    return jsonResponse({ error: 'Не передан контекст источника для генерации урока.' }, 400);
  }
  const sourceContext = rawContext.length > MAX_CONTEXT_CHARS
    ? `${rawContext.slice(0, MAX_CONTEXT_CHARS)}\n\n[Контекст усечён]`
    : rawContext;

  const totalLessons = typeof body.totalLessons === 'number' ? Math.max(1, Math.round(body.totalLessons)) : 1;
  const lessonIndex = typeof body.lessonIndex === 'number' ? Math.max(1, Math.round(body.lessonIndex)) : 1;
  const thinkingLevel = resolveLessonThinkingLevel(depth, sourceKind, materialType);
  const maxOutputTokens = isQaMode
    ? (qaItems.length >= 16 ? 8_192 : 6_144)
    : (depth === 'express' ? 4096 : 8192);

  const externalRetryFeedback = Array.isArray(body.retryFeedback)
    ? body.retryFeedback.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).join('\n')
    : typeof body.retryFeedback === 'string'
      ? body.retryFeedback.trim()
      : '';

  const formattedQaBatch = isQaMode
    ? qaItems.map((q) => {
        const num = String(q.qIndex);
        const parts = [`#${num}: ${q.question}`];
        if (q.options?.length) parts.push(`  Варианты: ${q.options.join(' | ')}`);
        parts.push(`  Ответ: ${q.answer || '(определи по контексту)'}`);
        return parts.join('\n');
      }).join('\n')
    : '';

  const outlineObj = body.outline as Record<string, unknown>;
  const qaRangeLabel = typeof outlineObj.qaRangeLabel === 'string' && outlineObj.qaRangeLabel.trim()
    ? outlineObj.qaRangeLabel.trim()
    : `Вопросы ${qaItems[0]?.qIndex ?? 1}–${qaItems[qaItems.length - 1]?.qIndex ?? qaItems.length}`;

  const depthGuidance = isQaMode
    ? `КОМПАКТНЫЙ РЕЖИМ Q&A (${qaRangeLabel}): ровно ${qaItems.length} вопросов. Верни ТОЛЬКО { lessonTitleRu, introRu, qaItems[] } (РОВНО ${qaItems.length} элементов в qaItems[], без дублирования в flashcards/quizList!).`
    : depth === 'express'
      ? 'Режим Экспресс-шпаргалка: плотно и БЕЗ ВОДЫ, но строго сохрани все квоты: 4 карточки зубрёжки, 4 вопроса квиза (с разбором неверных вариантов), 2 ловушки, 2–3 абзаца теории.'
      : depth === 'deep'
        ? 'Режим Полная зубрёжка к экзамену: МАКСИМУМ глубины, формул, исключений, числовых примеров и разбора подвохов; 5–6 карточек зубрёжки, 5–6 вопросов квиза, 3 ловушки, 4–5 подробных абзацев теории.'
        : 'Режим Авто: глубокий, понятный и не халтурный разбор; минимум 4 карточки зубрёжки, 4 вопроса квиза, 2–3 ловушки, 3–5 подробных абзацев теории.';

  const basePrompt = [
    `Курс: ${courseTitle}${categoryName ? ` (Раздел: ${categoryName})` : ''}.`,
    `Урок ${lessonIndex} из ${totalLessons}. Тип источника: ${sourceKind}. Режим: ${materialType}.`,
    depthGuidance,
    isQaMode ? `Диапазон: ${qaRangeLabel}` : `План этого урока (lessonOutline): ${JSON.stringify(body.outline)}`,
    externalRetryFeedback ? `\n${externalRetryFeedback}\n` : '',
    isQaMode
      ? [
          `--- БАТЧ (${qaItems.length} ВОПРОСОВ, ПЕРЕВЕСТИ И ВЕРНУТЬ ВСЕ В qaItems[]!) ---`,
          formattedQaBatch,
          '--- КОНЕЦ БАТЧА ---',
        ].join('\n')
      : [
          'Опирайся строго на релевантный материал источника ниже. Если он на иностранном языке — переведи и адаптируй ВСЕ объяснения на русский в формате «Русский перевод (Original Term)»:',
          '--- КОНТЕКСТ ИСТОЧНИКА ---',
          sourceContext,
          '--- КОНЕЦ КОНТЕКСТА ---',
        ].join('\n'),
  ].filter(Boolean).join('\n');

  const systemInstruction = isQaMode ? QA_LESSON_SYSTEM_INSTRUCTION : GENERATE_LESSON_SYSTEM_INSTRUCTION;
  const jsonSchema = (isQaMode ? QA_LESSON_SCHEMA : GENERATE_LESSON_SCHEMA) as unknown as Record<string, unknown>;
  const qualityOpts = isQaMode
    ? { materialType: 'qa_bank' as const, expectedQaCount: qaItems.length }
    : undefined;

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
      let activeKeyLabel = candidates[0]?.label ?? '';
      let activeTier: 1 | 2 | 3 = candidates[0]?.tier ?? 1;
      let activeEmergencyMode = activeTier === 3;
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
            systemInstruction: attempt === 1
              ? systemInstruction
              : `${systemInstruction}\n\nСТРОГО RFC 8259 JSON: все ключи и строки ТОЛЬКО в двойных кавычках ("), без <think> и комментариев.`,
            input: promptText,
            jsonSchema,
            expectJson: true,
            thinkingLevel,
            maxOutputTokens,
            capabilities: ['text'],
            allowEmergencyFallback: pool.prefs.allowEmergencyFallback,
            strategyOverride: attempt > 1 ? 'round_robin' : undefined,
            ttfbTimeoutMs: isQaMode ? 20_000 : 16_000,
          },
          (event) => {
            if (cancelled) return;
            if (event.type === 'status') {
              if (event.attempt) {
                activeProvider = event.attempt.provider;
                activeModel = event.attempt.model;
                activeKeyLabel = event.attempt.keyLabel;
                activeTier = event.attempt.tier ?? activeTier;
                activeEmergencyMode = Boolean(event.attempt.emergencyMode ?? event.emergencyMode);
              } else if (typeof event.emergencyMode === 'boolean') {
                activeEmergencyMode = event.emergencyMode;
              }
              if (event.message) {
                safeEnqueue(formatSse('status', {
                  stage: event.emergencyMode ? 'emergency' : 'connecting',
                  attempt,
                  lessonIndex,
                  totalLessons,
                  thinkingLevel,
                  elapsedMs: Date.now() - startedAt,
                  provider: activeProvider,
                  model: activeModel,
                  keyLabel: activeKeyLabel,
                  tier: activeTier,
                  emergencyMode: activeEmergencyMode,
                  message: event.message,
                }));
              }
              return;
            }
            if (event.type === 'failover' && event.failover) {
              activeModel = event.failover.toModel;
              activeProvider = event.failover.toProvider;
              activeKeyLabel = event.failover.toKeyLabel;
              if (event.attempt) {
                activeTier = event.attempt.tier ?? activeTier;
                activeEmergencyMode = Boolean(event.attempt.emergencyMode);
              }
              safeEnqueue(formatSse('status', {
                stage: 'failover',
                attempt,
                lessonIndex,
                totalLessons,
                thinkingLevel,
                elapsedMs: Date.now() - startedAt,
                provider: activeProvider,
                model: activeModel,
                keyLabel: activeKeyLabel,
                tier: activeTier,
                emergencyMode: activeEmergencyMode,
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
                  keyLabel: activeKeyLabel,
                  tier: activeTier,
                  emergencyMode: activeEmergencyMode,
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
        let quality = parsed.ok ? validateLessonQuality(parsed.value, depth, qualityOpts) : null;

        const severeIssues = quality?.issues.filter((i) =>
          i.code === 'english_ratio'
          || i.code === 'slop_detected'
          || i.code === 'missing_qa_breakdown'
          || i.code === 'missing_flashcards'
          || i.code === 'missing_quiz'
          || i.code === 'thin_theory'
          || i.code === 'missing_traps',
        ) ?? [];

        if (!cancelled && (!parsed.ok || severeIssues.length > 0)) {
          const feedback = !parsed.ok
            ? `Предыдущий JSON был повреждён (${parsed.error}). Верни строго валидный, полный RFC 8259 JSON урока без обрывов!`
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
              ? `↻ Повтор урока ${lessonIndex}: восстановление RFC8259 JSON…`
              : `↻ Анти-лень повтор урока ${lessonIndex}: исправляем ${severeIssues.map((s) => s.code).join(', ')}…`,
            provider: activeProvider,
            model: activeModel,
          }));
          const retryAttempt = await runSingleAttempt(`${basePrompt}\n\n${feedback}`, 2);
          rawText = retryAttempt.text;
          lastRouteMeta = retryAttempt.meta;
          if (cancelled) return;
          const retryParsed = repairAndParseJson(rawText);
          if (retryParsed.ok) {
            const retryQuality = validateLessonQuality(retryParsed.value, depth, qualityOpts);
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

        const finalPayload = isQaMode && parsed.value && typeof parsed.value === 'object'
          ? expandCompactQaLessonPayload(
              parsed.value as Record<string, unknown>,
              qaItems,
              {
                order: typeof outlineObj.order === 'number' ? outlineObj.order : lessonIndex,
                title: typeof outlineObj.title === 'string' ? outlineObj.title : `Урок ${lessonIndex}: ${qaRangeLabel}`,
                summary: typeof outlineObj.summary === 'string' ? outlineObj.summary : '',
                objective: typeof outlineObj.objective === 'string' ? outlineObj.objective : '',
                sourceRef: qaRangeLabel,
                qaRangeLabel,
                estimatedMinutes: typeof outlineObj.estimatedMinutes === 'number' ? outlineObj.estimatedMinutes : undefined,
              },
            )
          : parsed.value;

        safeEnqueue(formatSse('complete', {
          data: finalPayload,
          compactQa: isQaMode,
          repaired: parsed.repaired,
          materialType,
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
        const isAdapter = err instanceof AdapterHttpError;
        const status = isAdapter && err.status ? err.status : 502;
        const retryAfterSec = isAdapter ? err.retryAfterSec : null;
        const allDailyExhausted = isAdapter ? err.allDailyExhausted : false;
        const message = err instanceof Error ? err.message : 'Ошибка генерации урока.';
        safeEnqueue(formatSse('error', {
          status,
          code: status === 429 ? (allDailyExhausted ? 'QUOTA_EXHAUSTED_DAILY' : 'RATE_LIMIT') : status === 401 ? 'AUTH_ERROR' : 'UPSTREAM_ERROR',
          message,
          retryAfterSec,
          allDailyExhausted,
          retryable: !allDailyExhausted && (status === 429 || status >= 500),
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
