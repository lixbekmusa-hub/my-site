/**
 * Cloudflare Pages Function: GET /api/health/status
 */

interface Env {
  GEMINI_API_KEY?: string;
}

interface PagesContext {
  env: Env;
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const configured = Boolean(context.env.GEMINI_API_KEY?.trim());
  return new Response(
    JSON.stringify({ geminiConfigured: configured, model: 'gemini-helium' }),
    {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    },
  );
}
