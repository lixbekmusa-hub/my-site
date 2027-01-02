/**
 * Cloudflare Worker entry point for NetGuard ("my-site").
 * Intercepts all /api/* routes (via run_worker_first in wrangler.jsonc)
 * and delegates static assets + SPA fallback to env.ASSETS.
 */
import { onRequestGet as handleFetchMeta } from '../functions/api/fetch-meta.ts';
import { onRequestGet as handleHealthStatus } from '../functions/api/health/status.ts';
import { onRequestPost as handleFaceAudit } from '../functions/api/health/face-audit.ts';
import { onRequestPost as handleFoodScan } from '../functions/api/health/food-scan.ts';
import { onRequestPost as handleStudyAnalyze } from '../functions/api/study/analyze.ts';
import { onRequestPost as handleStudyGenerateLesson } from '../functions/api/study/generate-lesson.ts';
import { onRequestPost as handleAgentChat } from '../functions/api/agent/chat.ts';
import { onRequestPost as handleWeeklyReview } from '../functions/api/agent/weekly-review.ts';
import {
  handleCloudTtsProbeRequest,
  onRequestGet as handleAgentTtsStatus,
  onRequestPost as handleAgentTts,
} from '../functions/api/agent/tts.ts';
import { onRequestGet as handleAiStatus } from '../functions/api/ai/status.ts';
import { onRequestPost as handleAiPing } from '../functions/api/ai/ping.ts';
import {
  onRequestGet as handleProvidersGet,
  onRequestPost as handleProvidersPost,
} from '../functions/api/agent/providers.ts';
import type { AiRouterEnv, CloudflareAiBinding, KvNamespaceLike } from '../functions/api/_shared/aiRouter.ts';
import { onRequestGet as handleSyncStatus } from '../functions/api/sync/status.ts';
import { checkOptionalAccessToken, checkRateLimit } from '../functions/api/_security.ts';

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv extends AiRouterEnv {
  ASSETS: AssetsBinding;
  DB?: unknown;
  MEDIA?: unknown;
  AI?: CloudflareAiBinding;
  AI_HEALTH_KV?: KvNamespaceLike;
  API_ACCESS_TOKEN?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEYS?: string;
  GROQ_API_KEY?: string;
  GROQ_API_KEYS?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_API_KEYS?: string;
  TOOKEN_API_KEY?: string;
  TOOKEN_API_KEYS?: string;
  TOOKEN_BASE_URL?: string;
  GROQ_BASE_URL?: string;
  OPENROUTER_BASE_URL?: string;
  CF_AI_API_TOKEN?: string;
  CF_AI_API_TOKENS?: string;
  CF_ACCOUNT_ID?: string;
  NVIDIA_API_KEY?: string;
  NVIDIA_API_KEYS?: string;
  NVIDIA_BASE_URL?: string;
  COHERE_API_KEY?: string;
  COHERE_API_KEYS?: string;
  COHERE_BASE_URL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_API_KEYS?: string;
  OPENAI_BASE_URL?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_API_KEYS?: string;
  DEEPSEEK_BASE_URL?: string;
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

    if (pathname === '/api/sync/status') {
      if (method !== 'GET') return jsonError('Method Not Allowed', 405, 'GET');
      return handleSyncStatus({ env });
    }

    if (pathname === '/api/ai/status') {
      if (method !== 'GET') return jsonError('Method Not Allowed', 405, 'GET');
      return handleAiStatus({ request, env });
    }

    if (pathname === '/api/agent/providers' && method === 'GET') {
      return handleProvidersGet({ request, env });
    }

    if (pathname === '/api/agent/tts/status') {
      if (method !== 'GET') return jsonError('Method Not Allowed', 405, 'GET');
      return handleAgentTtsStatus({ env });
    }

    // Optional access token + sliding-window rate limits for costly AI/TTS POST endpoints
    if (pathname.startsWith('/api/') && method === 'POST') {
      const auth = checkOptionalAccessToken(request, env);
      if (!auth.ok) return auth.response;
    }

    if (pathname === '/api/health/face-audit') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      const rl = checkRateLimit(request, 'face-audit', 12, 60_000);
      if (!rl.ok) return rl.response;
      return handleFaceAudit({ request, env });
    }

    if (pathname === '/api/health/food-scan') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      const rl = checkRateLimit(request, 'food-scan', 25, 60_000);
      if (!rl.ok) return rl.response;
      return handleFoodScan({ request, env });
    }

    if (pathname === '/api/study/analyze') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      const rl = checkRateLimit(request, 'study-analyze', 30, 60_000);
      if (!rl.ok) return rl.response;
      return handleStudyAnalyze({ request, env });
    }

    if (pathname === '/api/study/generate-lesson') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      const rl = checkRateLimit(request, 'study-generate-lesson', 40, 60_000);
      if (!rl.ok) return rl.response;
      return handleStudyGenerateLesson({ request, env });
    }

    if (pathname === '/api/agent/chat') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      const rl = checkRateLimit(request, 'agent-chat', 40, 60_000);
      if (!rl.ok) return rl.response;
      return handleAgentChat({ request, env });
    }

    if (pathname === '/api/agent/weekly-review') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      const rl = checkRateLimit(request, 'weekly-review', 6, 60_000);
      if (!rl.ok) return rl.response;
      return handleWeeklyReview({ request, env });
    }

    if (pathname === '/api/agent/tts/probe') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      const rl = checkRateLimit(request, 'tts-probe', 10, 60_000);
      if (!rl.ok) return rl.response;
      return handleCloudTtsProbeRequest(env, request);
    }

    if (pathname === '/api/agent/tts') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      const rl = checkRateLimit(request, 'tts', 45, 60_000);
      if (!rl.ok) return rl.response;
      return handleAgentTts({ request, env });
    }

    if (pathname === '/api/agent/providers') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'GET, POST');
      const rl = checkRateLimit(request, 'agent-providers', 30, 60_000);
      if (!rl.ok) return rl.response;
      return handleProvidersPost({ request, env });
    }

    if (pathname === '/api/ai/ping') {
      if (method !== 'POST') return jsonError('Method Not Allowed', 405, 'POST');
      const rl = checkRateLimit(request, 'ai-ping', 25, 60_000);
      if (!rl.ok) return rl.response;
      return handleAiPing({ request, env });
    }

    if (pathname.startsWith('/api/')) {
      return jsonError(`API route not found: ${pathname}`, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
