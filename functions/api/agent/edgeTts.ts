/**
 * Zero-dependency Microsoft Edge Neural TTS (`ru-RU-SvetlanaNeural`) client for
 * Cloudflare Workers & Node.js server.ts.
 *
 * Uses SSML `<prosody pitch="..." rate="...">` and a strict 3.5s timeout so any
 * cloud-IP 403 block or network error fails fast and trips the client fallback.
 */

const EDGE_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_CHROMIUM_FULL_VER = '130.0.2849.68';
const EDGE_SEC_MS_GEC_VERSION = `1-${EDGE_CHROMIUM_FULL_VER}`;
const WIN_EPOCH_OFFSET_SEC = 11644473600n;
const EDGE_TIMEOUT_MS = 3500;

export interface EdgeTtsResult {
  audioBase64: string;
  mimeType: string;
  voice: string;
  durationMs: number;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeProsodyPct(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^[+-]\d{1,2}%$/.test(trimmed)) return trimmed;
  return fallback;
}

function randomHex(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function generateSecMsGecToken(): Promise<string> {
  const unixSec = BigInt(Math.floor(Date.now() / 1000));
  let ticks = (unixSec + WIN_EPOCH_OFFSET_SEC) * 10000000n;
  // Round down to nearest 5 minutes (3_000_000_000 * 100ns)
  ticks -= ticks % 3000000000n;
  const payload = `${ticks.toString()}${EDGE_TRUSTED_CLIENT_TOKEN}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function extractBinaryAudioChunk(packet: ArrayBuffer): Uint8Array | null {
  if (packet.byteLength < 4) return null;
  const view = new DataView(packet);
  const headerLen = view.getUint16(0, false);
  const start = 2 + headerLen;
  if (start >= packet.byteLength) return null;
  const headerText = new TextDecoder().decode(new Uint8Array(packet, 2, headerLen));
  if (!headerText.includes('Path:audio')) return null;
  return new Uint8Array(packet, start);
}

async function openEdgeWebSocket(wssUrl: string): Promise<WebSocket> {
  // Cloudflare Workers accept `fetch` with `Upgrade: websocket`
  const httpsUrl = wssUrl.replace(/^wss:/i, 'https:');
  const headers = {
    Upgrade: 'websocket',
    Pragma: 'no-cache',
    'Cache-Control': 'no-cache',
    Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
    'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/${EDGE_CHROMIUM_FULL_VER}`,
  };

  try {
    const resp = await fetch(httpsUrl, { headers });
    const cfWs = (resp as unknown as { webSocket?: WebSocket }).webSocket;
    if (cfWs && typeof (cfWs as unknown as { accept?: () => void }).accept === 'function') {
      (cfWs as unknown as { accept: () => void }).accept();
      return cfWs;
    }
    if (resp.status >= 400) {
      throw new Error(`Edge Neural вернул HTTP ${resp.status} (возможно, облачный IP заблокирован Microsoft).`);
    }
  } catch (err) {
    // On Node.js, fetch() doesn't populate resp.webSocket — fall through to native WebSocket
    if (err instanceof Error && err.message.includes('HTTP 4')) throw err;
  }

  if (typeof WebSocket !== 'undefined') {
    return new WebSocket(wssUrl);
  }
  throw new Error('WebSocket клиент недоступен в этом окружении.');
}

/**
 * Synthesizes Russian/Japanese speech via Microsoft Edge Neural (`ru-RU-SvetlanaNeural` / `ru-RU-DmitryNeural`).
 */
export async function synthesizeEdgeNeural(input: {
  text: string;
  gender?: unknown;
  pitchPct?: unknown;
  ratePct?: unknown;
  lang?: 'ru-RU' | 'ja-JP';
}): Promise<EdgeTtsResult> {
  const startedAt = Date.now();
  const isJa = input.lang === 'ja-JP';
  const voice = isJa
    ? 'ja-JP-NanamiNeural'
    : input.gender === 'male'
      ? 'ru-RU-DmitryNeural'
      : 'ru-RU-SvetlanaNeural';
  const xmlLang = isJa ? 'ja-JP' : 'ru-RU';
  const pitch = sanitizeProsodyPct(input.pitchPct, isJa ? '+10%' : (input.gender === 'male' ? '-4%' : '+14%'));
  const rate = sanitizeProsodyPct(input.ratePct, isJa ? '+0%' : '+5%');

  const secMsGec = await generateSecMsGecToken();
  const connId = randomHex(16);
  const reqId = randomHex(16);
  const wssUrl =
    `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
    `?TrustedClientToken=${EDGE_TRUSTED_CLIENT_TOKEN}` +
    `&Sec-MS-GEC=${secMsGec}` +
    `&Sec-MS-GEC-Version=${EDGE_SEC_MS_GEC_VERSION}` +
    `&ConnectionId=${connId}`;

  const ws = await openEdgeWebSocket(wssUrl);

  const chunks: Uint8Array[] = [];
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // Ignore close errors
      }
      if (err) reject(err);
      else resolve();
    };

    const timer = setTimeout(() => {
      finish(new Error('Edge Neural не ответил за 3.5 с — включён быстрый fallback.'));
    }, EDGE_TIMEOUT_MS);

    const sendPayload = () => {
      try {
        const ts = new Date().toISOString();
        const cfg =
          `X-Timestamp:${ts}\r\n` +
          `Content-Type:application/json; charset=utf-8\r\n` +
          `Path:speech.config\r\n\r\n` +
          `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`;
        ws.send(cfg);

        const ssml =
          `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${xmlLang}">` +
          `<voice name="${voice}">` +
          `<prosody pitch="${pitch}" rate="${rate}">${escapeXml(input.text)}</prosody>` +
          `</voice></speak>`;
        const reqMsg =
          `X-RequestId:${reqId}\r\n` +
          `Content-Type:application/ssml+xml\r\n` +
          `X-Timestamp:${ts}\r\n` +
          `Path:ssml\r\n\r\n` +
          ssml;
        ws.send(reqMsg);
      } catch (err) {
        finish(err instanceof Error ? err : new Error('Ошибка отправки SSML в Edge Neural.'));
      }
    };

    ws.onmessage = async (event: MessageEvent) => {
      try {
        if (typeof event.data === 'string') {
          if (event.data.includes('Path:turn.end')) {
            if (chunks.length === 0) {
              finish(new Error('Edge Neural вернул пустой аудиопоток.'));
            } else {
              finish();
            }
          }
          return;
        }
        const buf =
          event.data instanceof ArrayBuffer
            ? event.data
            : typeof Blob !== 'undefined' && event.data instanceof Blob
              ? await event.data.arrayBuffer()
              : null;
        if (buf) {
          const audioPart = extractBinaryAudioChunk(buf);
          if (audioPart && audioPart.byteLength > 0) chunks.push(audioPart);
        }
      } catch (err) {
        finish(err instanceof Error ? err : new Error('Ошибка разбора аудио Edge Neural.'));
      }
    };

    ws.onerror = () => {
      finish(new Error('Edge Neural недоступен (возможна блокировка IP / 403).'));
    };

    ws.onclose = () => {
      if (!settled) {
        if (chunks.length > 0) finish();
        else finish(new Error('Соединение с Edge Neural закрыто без аудио.'));
      }
    };

    if (ws.readyState === 1) {
      sendPayload();
    } else {
      ws.onopen = sendPayload;
    }
  });

  const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }

  return {
    audioBase64: arrayBufferToBase64(merged.buffer),
    mimeType: 'audio/mpeg',
    voice,
    durationMs: Date.now() - startedAt,
  };
}
