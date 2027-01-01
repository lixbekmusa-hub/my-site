/**
 * Cloudflare Worker / Pages Function: POST /api/agent/weekly-review
 * Powered by the Multi-Key & Multi-Provider AI Router.
 */
import { repairAndParseJson } from '../health/auditSchemas.ts';
import {
  buildRouteHeaders,
  resolveKeyPool,
  selectCandidates,
  type AiRouterEnv,
} from '../_shared/aiRouter.ts';
import { AdapterHttpError, executeTextWithRouter } from '../_shared/aiAdapters.ts';

interface WorkerContext {
  request: Request;
  env: AiRouterEnv;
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

export async function onRequestPost(context: WorkerContext): Promise<Response> {
  const pool = resolveKeyPool(context.env, context.request);
  if (selectCandidates(pool, { capabilities: ['text'] }).length === 0) {
    return jsonResponse(
      { error: 'Нет доступных API-ключей ИИ. Добавьте серверные ключи или укажите свои в «Настройки → Провайдеры ИИ».' },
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

  const startedAt = Date.now();
  try {
    const result = await executeTextWithRouter(context.env, pool, {
      systemInstruction: SYSTEM_INSTRUCTION,
      input:
        `Данные пользователя NetGuard за последние 7 дней:\n${JSON.stringify(body.snapshot).slice(0, 12_000)}\n\n` +
        'Сделай честный «Воскресный разбор»: 3-4 сильные стороны (wins), 2-4 точки слива (leaks), ' +
        'связки между питанием/солью/водой/сном/тренировками и оценкой лица/учёбы (correlations), ' +
        '3 конкретных приоритета на следующую неделю (nextWeekPriorities) и готовый Markdown-отчёт (noteMarkdown). ' +
        'score — объективная оценка недели от 0 до 100.',
      jsonSchema: WEEKLY_REVIEW_SCHEMA as unknown as Record<string, unknown>,
      expectJson: true,
      thinkingLevel: 'low',
      maxOutputTokens: 2000,
      capabilities: ['text'],
      ttfbTimeoutMs: 12_000,
    });

    const parsed = repairAndParseJson(result.text);
    if (!parsed.ok) {
      return jsonResponse({ error: `Ошибка структуры отчёта: ${parsed.error}`, route: result.meta }, 502, buildRouteHeaders(result.meta));
    }

    return jsonResponse(
      {
        review: parsed.value,
        model: result.meta.model,
        route: result.meta,
        durationMs: Date.now() - startedAt,
        generatedAt: new Date().toISOString(),
      },
      200,
      buildRouteHeaders(result.meta),
    );
  } catch (err: unknown) {
    const status = err instanceof AdapterHttpError && err.status ? err.status : 502;
    const message = err instanceof Error ? err.message : 'Ошибка соединения с ИИ.';
    return jsonResponse({ error: message }, status);
  }
}
