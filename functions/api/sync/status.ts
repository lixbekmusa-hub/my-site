/**
 * Cloudflare Worker / Pages Function: GET /api/sync/status
 * Reports whether optional Cloudflare D1 (DB) and R2 (MEDIA) bindings are configured.
 */

interface Env {
  DB?: unknown;
  MEDIA?: unknown;
  API_ACCESS_TOKEN?: string;
}

export async function onRequestGet(context: { env: Env }): Promise<Response> {
  const d1 = Boolean(context.env.DB);
  const r2 = Boolean(context.env.MEDIA);
  const configured = d1 || r2;

  return new Response(
    JSON.stringify({
      configured,
      d1,
      r2,
      authProtected: Boolean(context.env.API_ACCESS_TOKEN?.trim()),
      mode: configured ? 'cloudflare' : 'local',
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
