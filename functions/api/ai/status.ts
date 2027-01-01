/**
 * Cloudflare Pages Function: GET /api/ai/status
 * Powered by the unified Multi-Key & Multi-Provider AI Router (kept for backward compatibility).
 */
import { buildProvidersSnapshot, resolveKeyPool, type AiRouterEnv } from '../_shared/aiRouter.ts';

interface PagesContext {
  request?: Request;
  env: AiRouterEnv;
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const pool = resolveKeyPool(context.env, context.request);
  const snap = buildProvidersSnapshot(pool);
  const providers: Record<string, {
    configured: boolean;
    model: string;
    pingModel?: string;
    envVar: string;
    keyCount: number;
    healthyCount: number;
  }> = {};

  for (const p of snap.providers) {
    providers[p.id] = {
      configured: p.totalActiveKeyCount > 0,
      model: p.selectedModel,
      ...(p.id === 'gemini' ? { pingModel: 'gemini-3.5-flash-lite' } : {}),
      envVar: p.envVars[1] ?? p.envVars[0],
      keyCount: p.totalActiveKeyCount,
      healthyCount: p.healthyKeyCount,
    };
  }

  return new Response(
    JSON.stringify({
      providers,
      autoFailover: snap.autoFailover,
      strategy: snap.strategy,
      providerOrder: snap.providerOrder,
    }),
    {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    },
  );
}
