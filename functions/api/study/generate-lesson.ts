/**
 * Cloudflare Worker / Pages Function: POST /api/study/generate-lesson
 * Generates 1 checkpointed exam-ready lesson matching NetGuard's CompactLesson shape
 * plus examTraps, flashcards, and quizList. Streams SSE with 4s `: keepalive`.
 */
import { GoogleGenAI } from '@google/genai';
import {
  GENERATE_LESSON_SCHEMA,
  GENERATE_LESSON_SYSTEM_INSTRUCTION,
  STUDY_AI_MODEL,
  extractGeminiError,
  formatQualityRetryFeedback,
  repairAndParseJson,
  resolveLessonThinkingLevel,
  validateLessonQuality,
  type StudyDepthMode,
  type StudySourceKind,
} from './studySchemas.ts';

interface Env {
  GEMINI_API_KEY?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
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
  const apiKey = context.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      { error: 'API-ключ Gemini не настроен на сервере. Добавьте GEMINI_API_KEY в переменные окружения.' },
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

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const encoder = new TextEncoder();
  let cancelled = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const startedAt = Date.now();
      let accumulated = '';
      let thoughtTicks = 0;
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
        lessonIndex,
        totalLessons,
        thinkingLevel,
        elapsedMs: 0,
        bytes: 0,
        approxTokens: 0,
        model: STUDY_AI_MODEL,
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
          model: STUDY_AI_MODEL,
        }));
      }, HEARTBEAT_MS);

      const runSingleAttempt = async (promptText: string, attempt: number): Promise<string> => {
        accumulated = '';
        const aiStream = await ai.interactions.create({
          model: STUDY_AI_MODEL,
          system_instruction: GENERATE_LESSON_SYSTEM_INSTRUCTION,
          input: [{ type: 'text', text: promptText }],
          generation_config: {
            thinking_level: thinkingLevel,
            max_output_tokens: maxOutputTokens,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: GENERATE_LESSON_SCHEMA,
          },
          stream: true,
          store: false,
        });

        for await (const event of aiStream) {
          if (cancelled) break;
          if (event.event_type === 'step.delta') {
            if (event.delta.type === 'text' && event.delta.text) {
              accumulated += event.delta.text;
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
                }));
              }
            } else if (event.delta.type === 'thought_summary') {
              thoughtTicks += 1;
            }
          }
        }
        return accumulated;
      };

      try {
        let rawText = await runSingleAttempt(basePrompt, 1);
        if (cancelled) return;

        let parsed = repairAndParseJson(rawText);
        let quality = parsed.ok ? validateLessonQuality(parsed.value, depth) : null;

        // Auto-retry once server-side if JSON failed or severe anti-laziness/Russian defects occurred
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
            model: STUDY_AI_MODEL,
          }));
          rawText = await runSingleAttempt(`${basePrompt}\n\n${feedback}`, 2);
          if (cancelled) return;
          const retryParsed = repairAndParseJson(rawText);
          if (retryParsed.ok) {
            const retryQuality = validateLessonQuality(retryParsed.value, depth);
            // Keep retry if first failed OR retry has fewer/equal issues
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
          model: STUDY_AI_MODEL,
          durationMs: Date.now() - startedAt,
          bytes: rawText.length,
          approxTokens: Math.ceil(rawText.length / 4),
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
