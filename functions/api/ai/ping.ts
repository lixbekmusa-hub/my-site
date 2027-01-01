/**
 * Cloudflare Pages Function: POST /api/ai/ping
 * Powered by the unified Multi-Key & Multi-Provider AI Router.
 */
import { resolveKeyPool, type AiRouterEnv } from '../_shared/aiRouter.ts';
import { pingKeySlot } from '../_shared/aiAdapters.ts';
import { isAiProviderId } from '../_shared/aiTypes.ts';

interface PagesContext {
  request: Request;
  env: AiRouterEnv;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  let provider: unknown;
  let keyId: unknown;
  try {
    const body = (await context.request.json()) as { provider?: unknown; keyId?: unknown };
    provider = body?.provider;
    keyId = body?.keyId;
  } catch {
    return json({ ok: false, error: 'Некорректное тело запроса JSON.' }, 400);
  }

  if (!isAiProviderId(provider)) {
    return json({ ok: false, error: 'Неизвестный провайдер ИИ.' }, 400);
  }

  const pool = resolveKeyPool(context.env, context.request);
  const target = typeof keyId === 'string' && keyId.trim()
    ? pool.slots.find((s) => s.keyId === keyId.trim())
    : pool.byProvider[provider].find((s) => s.enabled) ?? pool.byProvider[provider][0];

  if (!target) {
    return json({
      ok: false,
      provider,
      configured: false,
      latencyMs: null,
      error: 'API-ключи для этого провайдера не заданы.',
    });
  }

  const res = await pingKeySlot(target, context.env);
  return json({
    ok: res.ok,
    provider,
    keyId: res.keyId,
    label: res.label,
    configured: true,
    latencyMs: res.latencyMs,
    model: res.model,
    balanceUsd: res.balanceUsd ?? null,
    quotaLabel: res.quotaLabel ?? null,
    error: res.error,
  });
}
