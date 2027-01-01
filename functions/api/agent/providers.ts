/**
 * Cloudflare Worker / Express Handler: GET & POST /api/agent/providers
 * Manages the masked Multi-Key & Multi-Provider pool:
 * - GET: returns masked pool snapshot (server keys + user overrides + health/cooldowns/balance)
 * - POST actions: ping_all | ping_key | fetch_models | check_balance | reset_cooldowns
 */
import {
  buildProvidersSnapshot,
  resetKeyCooldowns,
  resolveKeyPool,
  syncHealthFromKv,
  type AiRouterEnv,
  type ResolvedKeySlot,
} from '../_shared/aiRouter.ts';
import {
  checkBalanceForSlot,
  fetchModelsForSlot,
  pingKeySlot,
  type KeyProbeResult,
} from '../_shared/aiAdapters.ts';
import { isAiProviderId, type AiProviderId } from '../_shared/aiTypes.ts';

interface Context {
  request: Request;
  env: AiRouterEnv;
}

interface ProvidersPostBody {
  action?: unknown;
  provider?: unknown;
  keyId?: unknown;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

async function runWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function onRequestGet(context: Context): Promise<Response> {
  await syncHealthFromKv(context.env);
  const pool = resolveKeyPool(context.env, context.request);
  return json(buildProvidersSnapshot(pool));
}

export async function onRequestPost(context: Context): Promise<Response> {
  let body: ProvidersPostBody;
  try {
    body = (await context.request.json()) as ProvidersPostBody;
  } catch {
    return json({ ok: false, error: 'Некорректное тело запроса JSON.' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const providerId: AiProviderId | undefined = isAiProviderId(body.provider) ? body.provider : undefined;
  const keyId = typeof body.keyId === 'string' && body.keyId.trim() ? body.keyId.trim() : undefined;

  await syncHealthFromKv(context.env);
  const pool = resolveKeyPool(context.env, context.request);

  if (action === 'reset_cooldowns') {
    const resetCount = resetKeyCooldowns(providerId, keyId);
    return json({
      ok: true,
      resetCount,
      snapshot: buildProvidersSnapshot(pool),
    });
  }

  if (action === 'ping_all') {
    const activeSlots = pool.slots.filter((slot) => {
      if (!slot.enabled) return false;
      if (providerId && slot.provider !== providerId) return false;
      if (slot.provider === 'cloudflare' && slot.source !== 'binding' && !slot.accountId) return false;
      return true;
    });
    const results: KeyProbeResult[] = await runWithConcurrency(
      activeSlots,
      5,
      (slot) => pingKeySlot(slot, context.env),
    );
    return json({
      ok: true,
      results,
      snapshot: buildProvidersSnapshot(pool),
    });
  }

  if (action === 'ping_key') {
    let target: ResolvedKeySlot | undefined;
    if (keyId) {
      target = pool.slots.find((s) => s.keyId === keyId);
    } else if (providerId) {
      target = pool.byProvider[providerId].find((s) => s.enabled) ?? pool.byProvider[providerId][0];
    }
    if (!target) {
      return json({ ok: false, error: 'Указанный ключ или провайдер не найден в пуле.' }, 404);
    }
    const result = await pingKeySlot(target, context.env);
    return json({
      ok: result.ok,
      result,
      snapshot: buildProvidersSnapshot(pool),
    });
  }

  if (action === 'fetch_models') {
    if (!providerId && !keyId) {
      return json({ ok: false, error: 'Укажите provider или keyId для загрузки моделей.' }, 400);
    }
    const target = keyId
      ? pool.slots.find((s) => s.keyId === keyId)
      : pool.byProvider[providerId!].find((s) => s.enabled);
    if (!target) {
      return json({ ok: false, error: 'Нет настроенных ключей для загрузки моделей этого провайдера.' }, 404);
    }
    const out = await fetchModelsForSlot(target);
    return json({
      ok: out.ok,
      provider: target.provider,
      keyId: target.keyId,
      models: out.models,
      error: out.error,
    });
  }

  if (action === 'check_balance') {
    const targets = keyId
      ? pool.slots.filter((s) => s.keyId === keyId)
      : providerId
        ? pool.byProvider[providerId].filter((s) => s.enabled)
        : pool.slots.filter((s) => s.enabled && (s.provider === 'tooken' || s.provider === 'openrouter'));
    if (targets.length === 0) {
      return json({ ok: false, error: 'Нет активных ключей с поддержкой проверки баланса.' }, 404);
    }
    const balances = await runWithConcurrency(targets, 4, async (slot) => ({
      keyId: slot.keyId,
      provider: slot.provider,
      label: slot.label,
      balance: await checkBalanceForSlot(slot),
    }));
    return json({
      ok: true,
      balances,
      snapshot: buildProvidersSnapshot(pool),
    });
  }

  return json(
    { ok: false, error: 'Неизвестное действие. Используйте ping_all, ping_key, fetch_models, check_balance или reset_cooldowns.' },
    400,
  );
}
