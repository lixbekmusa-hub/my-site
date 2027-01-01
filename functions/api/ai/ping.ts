/**
 * Cloudflare Pages Function: POST /api/ai/ping
 */
import { GoogleGenAI } from '@google/genai';

interface Env {
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  GROQ_API_KEY?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  let provider: unknown;
  try {
    const body = (await context.request.json()) as { provider?: unknown };
    provider = body?.provider;
  } catch {
    return json({ ok: false, error: 'Некорректное тело запроса JSON.' }, 400);
  }

  if (provider !== 'gemini' && provider !== 'openai' && provider !== 'deepseek' && provider !== 'groq') {
    return json({ ok: false, error: 'Неизвестный провайдер ИИ.' }, 400);
  }

  const startedAt = Date.now();
  try {
    if (provider === 'gemini') {
      const apiKey = context.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return json({ ok: false, provider, configured: false, latencyMs: null, error: 'Переменная GEMINI_API_KEY не задана на сервере.' });
      }
      const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: [{ type: 'text', text: 'Reply with exactly: OK' }],
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });
      const latencyMs = Date.now() - startedAt;
      return json({
        ok: Boolean(interaction.output_text?.trim()),
        provider,
        configured: true,
        latencyMs,
        model: 'gemini-3.5-flash-lite',
        primaryModel: 'gemini-helium',
      });
    }

    const map = {
      openai: { key: context.env.OPENAI_API_KEY?.trim(), envVar: 'OPENAI_API_KEY', url: 'https://api.openai.com/v1/models', model: 'gpt-4o-mini' },
      deepseek: { key: context.env.DEEPSEEK_API_KEY?.trim(), envVar: 'DEEPSEEK_API_KEY', url: 'https://api.deepseek.com/v1/models', model: 'deepseek-flash' },
      groq: { key: context.env.GROQ_API_KEY?.trim(), envVar: 'GROQ_API_KEY', url: 'https://api.groq.com/openai/v1/models', model: 'openai/gpt-oss-20b' },
    } as const;

    const cfg = map[provider];
    if (!cfg.key) {
      return json({ ok: false, provider, configured: false, latencyMs: null, error: `Переменная ${cfg.envVar} не задана на сервере.` });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(cfg.url, { method: 'GET', headers: { Authorization: `Bearer ${cfg.key}` }, signal: controller.signal });
      const latencyMs = Date.now() - startedAt;
      if (!upstream.ok) {
        return json({
          ok: false,
          provider,
          configured: true,
          latencyMs,
          model: cfg.model,
          error: upstream.status === 401 ? 'Ошибка авторизации (401).' : `HTTP ${upstream.status}`,
        });
      }
      return json({ ok: true, provider, configured: true, latencyMs, model: cfg.model });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err: unknown) {
    const latencyMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : 'Ошибка соединения';
    return json({ ok: false, provider, configured: true, latencyMs, error: msg });
  }
}
