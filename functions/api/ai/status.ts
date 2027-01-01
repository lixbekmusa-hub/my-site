/**
 * Cloudflare Pages Function: GET /api/ai/status
 */

interface Env {
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  GROQ_API_KEY?: string;
}

interface PagesContext {
  env: Env;
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  return new Response(
    JSON.stringify({
      providers: {
        gemini: {
          configured: Boolean(context.env.GEMINI_API_KEY?.trim()),
          model: 'gemini-helium',
          pingModel: 'gemini-3.5-flash-lite',
          envVar: 'GEMINI_API_KEY',
        },
        openai: { configured: Boolean(context.env.OPENAI_API_KEY?.trim()), model: 'gpt-4o-mini', envVar: 'OPENAI_API_KEY' },
        deepseek: { configured: Boolean(context.env.DEEPSEEK_API_KEY?.trim()), model: 'deepseek-flash', envVar: 'DEEPSEEK_API_KEY' },
        groq: { configured: Boolean(context.env.GROQ_API_KEY?.trim()), model: 'openai/gpt-oss-20b', envVar: 'GROQ_API_KEY' },
      },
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
