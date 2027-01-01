/**
 * Cloudflare Worker / Pages Function: POST /api/agent/weekly-review
 * Generates a structured Russian weekly review ("Воскресный разбор") across
 * nutrition, sodium/edema, water, sleep, workouts, face audits, study, and goals.
 */
import { GoogleGenAI } from '@google/genai';
import { extractGeminiError, repairAndParseJson } from '../health/auditSchemas.ts';
import { AGENT_MODEL } from './agentSchemas.ts';

interface Env {
  GEMINI_API_KEY?: string;
}

interface WorkerContext {
  request: Request;
  env: Env;
}

const WEEKLY_REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    score: { type: 'number' },
    wins: { type: 'array', items: { type: 'string' } },
    leaks: { type: 'array', items: { type: 'string' } },
    correlations: { type: 'array', items: { type: 'string' } },
    nextWeekPriorities: { type: 'array', items: { type: 'string' } },
    noteMarkdown: { type: 'string' },
  },
  required: ['headline', 'score', 'wins', 'leaks', 'correlations', 'nextWeekPriorities', 'noteMarkdown'],
} as const;

const SYSTEM_INSTRUCTION =
  'Ты строгий, но поддерживающий аналитик продуктивности, биохакинга и здоровья NetGuard. ' +
  'Пиши по-русски, конкретно, без воды и подхалимажа, опираясь ТОЛЬКО на переданные цифры пользователя за 7 дней. ' +
  'Верни JSON строго по схеме. В noteMarkdown сформируй готовый аккуратный Markdown-конспект для раздела Заметки.';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function onRequestPost(context: WorkerContext): Promise<Response> {
  const apiKey = context.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      { error: 'API-ключ Gemini не настроен на сервере. Добавьте GEMINI_API_KEY.' },
      503,
    );
  }

  let body: { snapshot?: unknown };
  try {
    body = (await context.request.json()) as { snapshot?: unknown };
  } catch {
    return jsonResponse({ error: 'Некорректное тело запроса JSON.' }, 400);
  }

  if (!body || !body.snapshot || typeof body.snapshot !== 'object') {
    return jsonResponse({ error: 'Не передана сводка данных за неделю.' }, 400);
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const startedAt = Date.now();
  try {
    const interaction = await ai.interactions.create({
      model: AGENT_MODEL,
      system_instruction: SYSTEM_INSTRUCTION,
      input: [
        {
          type: 'text',
          text:
            `Данные пользователя NetGuard за последние 7 дней:\n${JSON.stringify(body.snapshot).slice(0, 12_000)}\n\n` +
            'Сделай честный «Воскресный разбор»: 3-4 сильные стороны (wins), 2-4 точки слива (leaks), ' +
            'связки между питанием/солью/водой/сном/тренировками и оценкой лица/учёбы (correlations), ' +
            '3 конкретных приоритета на следующую неделю (nextWeekPriorities) и готовый Markdown-отчёт (noteMarkdown). ' +
            'score — объективная оценка недели от 0 до 100.',
        },
      ],
      generation_config: {
        thinking_level: 'low',
        max_output_tokens: 2000,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: WEEKLY_REVIEW_SCHEMA as unknown as Record<string, unknown>,
      },
      store: false,
    });

    const parsed = repairAndParseJson(interaction.output_text ?? '');
    if (!parsed.ok) {
      return jsonResponse({ error: `Ошибка структуры отчёта: ${parsed.error}` }, 502);
    }

    return jsonResponse({
      review: parsed.value,
      model: AGENT_MODEL,
      durationMs: Date.now() - startedAt,
      generatedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const info = extractGeminiError(err);
    return jsonResponse({ error: info.message, code: info.code }, info.status);
  }
}
