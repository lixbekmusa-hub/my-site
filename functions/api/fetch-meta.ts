/**
 * Cloudflare Pages Function: GET /api/fetch-meta?url=https://example.com
 * Lightweight OpenGraph metadata proxy with strict SSRF guards.
 *
 * Deploy note: Cloudflare Pages automatically bundles files inside /functions.
 */

interface PagesContext {
  request: Request;
}

const ALLOWED_PROTOCOLS = new Set(['https:', 'http:']);
const MAX_BODY_BYTES = 128 * 1024;
const FETCH_TIMEOUT_MS = 4500;

function isPrivateHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().trim();
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }

  // Block RFC1918, loopback, link-local IPv4 literals
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }

  return false;
}

function decodeBasicEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function extractMeta(html: string, names: string[]): string | null {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rePropFirst = new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']{1,320})["'][^>]*>`,
      'i'
    );
    const reContentFirst = new RegExp(
      `<meta[^>]+content=["']([^"']{1,320})["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
      'i'
    );
    const match = rePropFirst.exec(html) ?? reContentFirst.exec(html);
    if (match?.[1]) {
      return decodeBasicEntities(match[1]);
    }
  }
  return null;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const reqUrl = new URL(context.request.url);
  const rawTarget = reqUrl.searchParams.get('url')?.trim();

  if (!rawTarget) {
    return jsonResponse({ error: 'Missing url query parameter' }, 400);
  }

  let target: URL;
  try {
    target = new URL(rawTarget);
  } catch {
    return jsonResponse({ error: 'Invalid URL format' }, 400);
  }

  if (!ALLOWED_PROTOCOLS.has(target.protocol) || isPrivateHostname(target.hostname)) {
    return jsonResponse({ error: 'URL not allowed' }, 403);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(target.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'NetGuardAcademyMetaBot/1.0',
        accept: 'text/html,application/xhtml+xml',
      },
    });

    if (!res.ok) {
      return jsonResponse({ error: `Upstream responded with ${res.status}` }, 502);
    }

    const finalUrl = new URL(res.url);
    if (isPrivateHostname(finalUrl.hostname)) {
      return jsonResponse({ error: 'Redirect target not allowed' }, 403);
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('text/html')) {
      return jsonResponse({ error: 'Target is not an HTML document' }, 415);
    }

    const reader = res.body?.getReader();
    let html = '';
    if (reader) {
      const decoder = new TextDecoder('utf-8');
      let bytesRead = 0;
      while (bytesRead < MAX_BODY_BYTES) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        bytesRead += value.byteLength;
        html += decoder.decode(value, { stream: true });
      }
      reader.cancel().catch(() => undefined);
    }

    const titleMatch = /<title[^>]*>([^<]{1,220})<\/title>/i.exec(html);
    const title =
      extractMeta(html, ['og:title', 'twitter:title']) ??
      (titleMatch?.[1] ? decodeBasicEntities(titleMatch[1]) : finalUrl.hostname);
    const description = extractMeta(html, [
      'og:description',
      'twitter:description',
      'description',
    ]);
    const imageRaw = extractMeta(html, ['og:image', 'twitter:image']);

    let image: string | null = null;
    if (imageRaw) {
      try {
        const imgUrl = new URL(imageRaw, finalUrl);
        if (ALLOWED_PROTOCOLS.has(imgUrl.protocol) && !isPrivateHostname(imgUrl.hostname)) {
          image = imgUrl.toString();
        }
      } catch {
        image = null;
      }
    }

    return jsonResponse({
      url: finalUrl.toString(),
      domain: finalUrl.hostname.replace(/^www\./, ''),
      title,
      description,
      image,
    });
  } catch {
    return jsonResponse({ error: 'Failed to fetch metadata' }, 502);
  } finally {
    clearTimeout(timeout);
  }
}
