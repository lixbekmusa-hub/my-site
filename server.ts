/**
 * Local Node.js / Express dev & preview server for NetGuard.
 * Reuses the exact Cloudflare Worker handlers under `functions/api/*` via a thin
 * Web Request/Response streaming adapter so dev and production never drift.
 */
import 'dotenv/config';
import express, { type Request as ExpressReq, type Response as ExpressRes } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onRequestGet as handleFetchMeta } from './functions/api/fetch-meta.ts';
import { onRequestGet as handleHealthStatus } from './functions/api/health/status.ts';
import { onRequestPost as handleFaceAudit } from './functions/api/health/face-audit.ts';
import { onRequestPost as handleFoodScan } from './functions/api/health/food-scan.ts';
import { onRequestPost as handleStudyAnalyze } from './functions/api/study/analyze.ts';
import { onRequestPost as handleStudyGenerateLesson } from './functions/api/study/generate-lesson.ts';
import { onRequestPost as handleAgentChat } from './functions/api/agent/chat.ts';
import { onRequestPost as handleWeeklyReview } from './functions/api/agent/weekly-review.ts';
import { onRequestGet as handleAiStatus } from './functions/api/ai/status.ts';
import { onRequestPost as handleAiPing } from './functions/api/ai/ping.ts';
import { onRequestGet as handleSyncStatus } from './functions/api/sync/status.ts';
import {
  onRequestGet as handleProvidersGet,
  onRequestPost as handleProvidersPost,
} from './functions/api/agent/providers.ts';
import type { AiRouterEnv } from './functions/api/_shared/aiRouter.ts';
import { checkOptionalAccessToken, checkRateLimit } from './functions/api/_security.ts';
import {
  EDGE_OUTPUT_FORMAT,
  handleCloudTtsProbeRequest,
  handleCloudTtsStatusRequest,
  handleCloudTtsSynthesize,
  type EdgeNodeSynthesizeFn,
} from './functions/api/agent/tts.ts';
import {
  EDGE_ORIGIN,
  EDGE_SEC_MS_GEC_VERSION,
  EDGE_TRUSTED_CLIENT_TOKEN,
  EDGE_USER_AGENT,
  adjustEdgeClockSkew,
  generateEdgeHexId,
  generateEdgeMuid,
  generateSecMsGecV2,
} from './functions/api/agent/edgeGec.ts';

function escapeXmlNode(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const edgeSynthesizeNode: EdgeNodeSynthesizeFn = async ({ voiceName, xmlLang, pitch, rate, text, timeoutMs }) => {
  const attemptOnce = (allowRetry: boolean): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; reason: string }> =>
    new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const done = (result: { ok: true; bytes: Uint8Array } | { ok: false; status: number; reason: string }) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(result);
      };

      const gec = generateSecMsGecV2();
      const connId = generateEdgeHexId();
      const pathStr =
        `/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${EDGE_TRUSTED_CLIENT_TOKEN}` +
        `&ConnectionId=${connId}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=${EDGE_SEC_MS_GEC_VERSION}`;

      let activeSocket: import('node:stream').Duplex | null = null;
      const req = https.request({
        hostname: 'speech.platform.bing.com',
        path: pathStr,
        method: 'GET',
        agent: false,
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
          Origin: EDGE_ORIGIN,
          'User-Agent': EDGE_USER_AGENT,
          Pragma: 'no-cache',
          'Cache-Control': 'no-cache',
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: `muid=${generateEdgeMuid()};`,
        },
      });

      timer = setTimeout(() => {
        try {
          activeSocket?.destroy();
        } catch {
          // Ignore destroy errors
        }
        req.destroy();
        done({ ok: false, status: 504, reason: `TIMEOUT_${Math.round(timeoutMs / 1000)}S` });
      }, timeoutMs);

      req.on('upgrade', (_res, socket, head) => {
        activeSocket = socket;
        const closeSocket = () => {
          try {
            socket.destroy();
          } catch {
            // Ignore destroy errors
          }
        };
        socket.on('error', (err: NodeJS.ErrnoException) => {
          closeSocket();
          done({ ok: false, status: 502, reason: err?.code ? `WS_${err.code}` : 'WS_SOCKET_ERR' });
        });

        const sendText = (str: string) => {
          const payload = Buffer.from(str, 'utf8');
          const mask = crypto.randomBytes(4);
          let hdr: Buffer;
          if (payload.length < 126) {
            hdr = Buffer.alloc(6);
            hdr[0] = 0x81;
            hdr[1] = 0x80 | payload.length;
            mask.copy(hdr, 2);
          } else if (payload.length < 65536) {
            hdr = Buffer.alloc(8);
            hdr[0] = 0x81;
            hdr[1] = 0x80 | 126;
            hdr.writeUInt16BE(payload.length, 2);
            mask.copy(hdr, 4);
          } else {
            throw new Error('SSML_TOO_LARGE');
          }
          const masked = Buffer.alloc(payload.length);
          for (let i = 0; i < payload.length; i += 1) {
            masked[i] = payload[i] ^ mask[i & 3];
          }
          socket.write(Buffer.concat([hdr, masked]));
        };

        try {
          const ts = new Date().toUTCString().replace('GMT', 'GMT+0000 (Coordinated Universal Time)');
          sendText(
            `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
              `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"${EDGE_OUTPUT_FORMAT}"}}}}\r\n`,
          );
          const ssml =
            `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${xmlLang}'>` +
            `<voice name='${voiceName}'>` +
            `<prosody pitch='${pitch}' rate='${rate}' volume='+0%'>${escapeXmlNode(text)}</prosody>` +
            `</voice></speak>`;
          sendText(
            `X-RequestId:${generateEdgeHexId()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n${ssml}`,
          );
        } catch {
          closeSocket();
          done({ ok: false, status: 502, reason: 'WS_SEND_ERR' });
          return;
        }

        let buf = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
        const audioParts: Buffer[] = [];
        let totalBytes = 0;

        socket.on('data', (chunk: Buffer) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            let len = buf[1] & 0x7f;
            let off = 2;
            if (len === 126) {
              if (buf.length < 4) return;
              len = buf.readUInt16BE(2);
              off = 4;
            } else if (len === 127) {
              if (buf.length < 10) return;
              len = Number(buf.readBigUInt64BE(2));
              off = 10;
            }
            if (buf.length < off + len) return;
            const frame = buf.subarray(off, off + len);
            buf = buf.subarray(off + len);

            if (opcode === 1) {
              if (frame.toString('utf8').includes('Path:turn.end')) {
                closeSocket();
                const merged = Buffer.concat(audioParts);
                if (merged.length === 0) {
                  done({ ok: false, status: 502, reason: 'EMPTY_AUDIO' });
                } else {
                  done({ ok: true, bytes: new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength) });
                }
                return;
              }
            } else if (opcode === 2 && frame.length >= 2) {
              const hLen = frame.readUInt16BE(0);
              const start = 2 + hLen;
              if (start < frame.length) {
                const slice = frame.subarray(start);
                totalBytes += slice.length;
                if (totalBytes > 4 * 1024 * 1024) {
                  closeSocket();
                  done({ ok: false, status: 502, reason: 'AUDIO_TOO_LARGE' });
                  return;
                }
                audioParts.push(Buffer.from(slice));
              }
            } else if (opcode === 8) {
              closeSocket();
              const merged = Buffer.concat(audioParts);
              if (merged.length > 0) {
                done({ ok: true, bytes: new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength) });
              } else {
                done({ ok: false, status: 502, reason: 'WS_CLOSED_EARLY' });
              }
              return;
            }
          }
        });
      });

      req.on('response', (res) => {
        res.resume();
        if (res.statusCode === 403 && allowRetry) {
          adjustEdgeClockSkew(res.headers.date ?? null);
          if (timer) clearTimeout(timer);
          settled = true;
          void attemptOnce(false).then(resolve);
          return;
        }
        done({ ok: false, status: res.statusCode || 502, reason: `HTTP_${res.statusCode || 502}` });
      });

      req.on('error', () => {
        done({ ok: false, status: 502, reason: 'EDGE_NET_ERR' });
      });

      req.end();
    });

  return attemptOnce(true);
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function getEnv(): AiRouterEnv {
  const out: AiRouterEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GROQ_API_KEYS: process.env.GROQ_API_KEYS,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    OPENROUTER_API_KEYS: process.env.OPENROUTER_API_KEYS,
    TOOKEN_API_KEY: process.env.TOOKEN_API_KEY,
    TOOKEN_API_KEYS: process.env.TOOKEN_API_KEYS,
    TOOKEN_BASE_URL: process.env.TOOKEN_BASE_URL,
    GROQ_BASE_URL: process.env.GROQ_BASE_URL,
    OPENROUTER_BASE_URL: process.env.OPENROUTER_BASE_URL,
    CF_AI_API_TOKEN: process.env.CF_AI_API_TOKEN,
    CF_AI_API_TOKENS: process.env.CF_AI_API_TOKENS,
    CF_ACCOUNT_ID: process.env.CF_ACCOUNT_ID,
    NVIDIA_API_KEY: process.env.NVIDIA_API_KEY,
    NVIDIA_API_KEYS: process.env.NVIDIA_API_KEYS,
    NVIDIA_BASE_URL: process.env.NVIDIA_BASE_URL,
    COHERE_API_KEY: process.env.COHERE_API_KEY,
    COHERE_API_KEYS: process.env.COHERE_API_KEYS,
    COHERE_BASE_URL: process.env.COHERE_BASE_URL,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_API_KEYS: process.env.OPENAI_API_KEYS,
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL,
    DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
    DEEPSEEK_API_KEYS: process.env.DEEPSEEK_API_KEYS,
    DEEPSEEK_BASE_URL: process.env.DEEPSEEK_BASE_URL,
    FISH_AUDIO_API_KEY: process.env.FISH_AUDIO_API_KEY,
    ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
    API_ACCESS_TOKEN: process.env.API_ACCESS_TOKEN,
  };
  const prefixes = [
    'GEMINI_API_KEY',
    'GROQ_API_KEY',
    'OPENROUTER_API_KEY',
    'TOOKEN_API_KEY',
    'CF_AI_API_TOKEN',
    'NVIDIA_API_KEY',
    'COHERE_API_KEY',
    'OPENAI_API_KEY',
    'DEEPSEEK_API_KEY',
  ];
  for (const prefix of prefixes) {
    for (let i = 1; i <= 20; i += 1) {
      const name = `${prefix}_${i}`;
      if (process.env[name]) out[name] = process.env[name];
    }
  }
  return out;
}

function toWebRequest(req: ExpressReq): Request {
  const protocol = req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0] : req.protocol;
  const host = req.headers.host || `localhost:${PORT}`;
  const url = `${protocol}://${host}${req.originalUrl}`;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const body = hasBody && req.body !== undefined ? JSON.stringify(req.body) : undefined;
  return new Request(url, { method: req.method, headers, body });
}

async function sendWebResponse(webRes: Response, res: ExpressRes): Promise<void> {
  res.status(webRes.status);
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'transfer-encoding') return;
    res.setHeader(key, value);
  });

  if (!webRes.body) {
    res.end();
    return;
  }

  const contentType = webRes.headers.get('content-type') ?? '';
  if (contentType.includes('text/event-stream')) {
    res.flushHeaders?.();
    const reader = webRes.body.getReader();
    let closed = false;
    const onClose = () => {
      closed = true;
      void reader.cancel().catch(() => {});
    };
    res.on('close', onClose);
    try {
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && !res.writableEnded) {
          res.write(Buffer.from(value));
        }
      }
    } finally {
      res.off('close', onClose);
      if (!res.writableEnded) res.end();
    }
    return;
  }

  const buf = Buffer.from(await webRes.arrayBuffer());
  res.send(buf);
}

function guardPost(req: ExpressReq, bucket: string, maxRequests: number): Response | null {
  const webReq = toWebRequest(req);
  const auth = checkOptionalAccessToken(webReq, getEnv());
  if (!auth.ok) return auth.response;
  const rl = checkRateLimit(webReq, bucket, maxRequests, 60_000);
  if (!rl.ok) return rl.response;
  return null;
}

async function startServer() {
  const app = express();
  // Match multi-angle base64 payload limit from functions/api/health/face-audit.ts (12MB b64 + JSON overhead)
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/fetch-meta', (req, res) => {
    void handleFetchMeta({ request: toWebRequest(req) }).then((out) => sendWebResponse(out, res));
  });

  app.get('/api/health/status', (_req, res) => {
    void handleHealthStatus({ env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.get('/api/sync/status', (_req, res) => {
    void handleSyncStatus({ env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.get('/api/ai/status', (req, res) => {
    void handleAiStatus({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.get('/api/agent/providers', (req, res) => {
    void handleProvidersGet({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.post('/api/agent/providers', (req, res) => {
    const blocked = guardPost(req, 'agent-providers', 30);
    if (blocked) {
      void sendWebResponse(blocked, res);
      return;
    }
    void handleProvidersPost({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.post('/api/ai/ping', (req, res) => {
    const blocked = guardPost(req, 'ai-ping', 25);
    if (blocked) {
      void sendWebResponse(blocked, res);
      return;
    }
    void handleAiPing({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.post('/api/health/face-audit', (req, res) => {
    const blocked = guardPost(req, 'face-audit', 12);
    if (blocked) {
      void sendWebResponse(blocked, res);
      return;
    }
    void handleFaceAudit({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.post('/api/health/food-scan', (req, res) => {
    const blocked = guardPost(req, 'food-scan', 25);
    if (blocked) {
      void sendWebResponse(blocked, res);
      return;
    }
    void handleFoodScan({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.post('/api/study/analyze', (req, res) => {
    const blocked = guardPost(req, 'study-analyze', 30);
    if (blocked) {
      void sendWebResponse(blocked, res);
      return;
    }
    void handleStudyAnalyze({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.post('/api/study/generate-lesson', (req, res) => {
    const blocked = guardPost(req, 'study-generate-lesson', 40);
    if (blocked) {
      void sendWebResponse(blocked, res);
      return;
    }
    void handleStudyGenerateLesson({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.post('/api/agent/chat', (req, res) => {
    const blocked = guardPost(req, 'agent-chat', 40);
    if (blocked) {
      void sendWebResponse(blocked, res);
      return;
    }
    void handleAgentChat({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.post('/api/agent/weekly-review', (req, res) => {
    const blocked = guardPost(req, 'weekly-review', 6);
    if (blocked) {
      void sendWebResponse(blocked, res);
      return;
    }
    void handleWeeklyReview({ request: toWebRequest(req), env: getEnv() }).then((out) => sendWebResponse(out, res));
  });

  app.get('/api/agent/tts/status', async (_req, res) => {
    const out = await handleCloudTtsStatusRequest(getEnv());
    await sendWebResponse(out, res);
  });

  app.post('/api/agent/tts/probe', async (req, res) => {
    const blocked = guardPost(req, 'tts-probe', 10);
    if (blocked) {
      await sendWebResponse(blocked, res);
      return;
    }
    const out = await handleCloudTtsProbeRequest(getEnv(), toWebRequest(req));
    await sendWebResponse(out, res);
  });

  app.post('/api/agent/tts', async (req, res) => {
    const blocked = guardPost(req, 'tts', 45);
    if (blocked) {
      await sendWebResponse(blocked, res);
      return;
    }
    const out = await handleCloudTtsSynthesize(
      req.body,
      {
        ...getEnv(),
        edgeSynthesizeNode,
      },
      toWebRequest(req),
    );
    await sendWebResponse(out, res);
  });

  if (!IS_PROD) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: disableHmr ? false : undefined,
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });
    if (disableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            next();
            return;
          }
          const patched = transformed.code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled via DISABLE_HMR=true */',
          );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.send(patched);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NetGuard server listening on http://localhost:${PORT}`);
  });
}

void startServer();
