/**
 * Shared lightweight security helpers for Cloudflare Workers & Node dev server.
 * - Optional API_ACCESS_TOKEN gate (timing-safe comparison). When unset, requests pass
 *   so local previews work smoothly; set API_ACCESS_TOKEN in production secrets.
 * - Best-effort per-IP sliding-window rate limiter for AI endpoints.
 */

export interface SecurityEnv {
  API_ACCESS_TOKEN?: string;
}

const rateBuckets = new Map<string, number[]>();

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function checkOptionalAccessToken(
  request: Request,
  env: SecurityEnv,
): { ok: true } | { ok: false; response: Response } {
  const expected = env.API_ACCESS_TOKEN?.trim();
  if (!expected) return { ok: true };

  const authHeader = request.headers.get('authorization') ?? '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const customToken = request.headers.get('x-access-token')?.trim() ?? '';
  const provided = bearer || customToken;

  if (!provided || !timingSafeEqualStr(provided, expected)) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Доступ ограничен: требуется валидный API_ACCESS_TOKEN.' }),
        {
          status: 401,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          },
        },
      ),
    };
  }
  return { ok: true };
}

export function checkRateLimit(
  request: Request,
  bucket: string,
  maxRequests: number,
  windowMs: number,
): { ok: true } | { ok: false; response: Response } {
  const ip =
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const cutoff = now - windowMs;
  const list = (rateBuckets.get(key) ?? []).filter((ts) => ts > cutoff);

  if (list.length >= maxRequests) {
    rateBuckets.set(key, list);
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Слишком много запросов. Подождите немного и повторите.' }),
        {
          status: 429,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'retry-after': String(Math.ceil(windowMs / 1000)),
          },
        },
      ),
    };
  }

  list.push(now);
  rateBuckets.set(key, list);
  if (rateBuckets.size > 500) {
    const oldestKey = rateBuckets.keys().next().value;
    if (oldestKey) rateBuckets.delete(oldestKey);
  }
  return { ok: true };
}
