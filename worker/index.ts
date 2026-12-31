/**
 * Cloudflare Worker entry point for NetGuard ("my-site").
 * Intercepts all /api/* routes (via run_worker_first in wrangler.jsonc)
 * and delegates static assets + SPA fallback to env.ASSETS.
 */
import { onRequestGet as handleFetchMeta } from '../functions/api/fetch-meta.ts';
import { onRequestGet as handleHealthStatus } from '../functions/api/health/status.ts';
import { onRequestPost as handleFaceAudit } from '../functions/api/health/face-audit.ts';
import { onRequestPost as handleFoodScan } from '../functions/api/health/food-scan.ts';
import { onRequestPost as handleAgentChat } from '../functions/api/agent/chat.ts';
import {
  handleCloudTtsProbeRequest,
  onRequestGet as handleAgentTtsStatus,
  onRequestPost as handleAgentTts,
} from '../functions/api/agent/tts.ts';
import { onRequestGet as handleAiStatus } from '../functions/api/ai/status.ts';
import { onRequestPost as handleAiPing } from '../functions/api/ai/ping.ts';

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsBinding;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  GROQ_API_KEY?: string;
  FISH_AUDIO_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
}

function jsonError(error: string, status: number, allow?: string): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  };
  if (allow) headers.allow = allow;
  return new Response(JSON.stringify({ error }), { status, headers });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    if (pathname === '/api/fetch-meta') {
      if (method !== 'GET') return jsonError('Method Not Allowed', 405, 'GET');
      return handleFetchMeta({ request });
    }

    if (pathname === '/api/health/status') {
      if (method !== 'GET') return jsonError('Method Not Allowed', 405, 'GET');
      return handleHealthStatus({ env });
    }

    if (pathname === '/api/health/face-audit') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      return handleFaceAudit({ request, env });
    }

    if (pathname === '/api/health/food-scan') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      return handleFoodScan({ request, env });
    }

    if (pathname === '/api/agent/chat') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      return handleAgentChat({ request, env });
    }

    if (pathname === '/api/agent/tts/status') {
      if (method !== 'GET') return jsonError('Method Not Allowed', 405, 'GET');
      return handleAgentTtsStatus({ env });
    }

    if (pathname === '/api/agent/tts/probe') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      return handleCloudTtsProbeRequest(env);
    }

    if (pathname === '/api/agent/tts') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      return handleAgentTts({ request, env });
    }

    if (pathname === '/api/ai/status') {
      if (method !== 'GET') return jsonError('Method Not Allowed', 405, 'GET');
      return handleAiStatus({ env });
    }

    if (pathname === '/api/ai/ping') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      return handleAiPing({ request, env });
    }

    if (pathname.startsWith('/api/')) {
      return jsonError(`API route not found: ${pathname}`, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
