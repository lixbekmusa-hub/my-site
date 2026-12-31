import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  COMPARE_SCHEMA,
  COMPARE_SYSTEM_INSTRUCTION,
  DEEP_AUDIT_MODEL,
  PHASE1_SCHEMA,
  PHASE1_SYSTEM_INSTRUCTION,
  PHASE2_SCHEMA,
  PHASE2_SYSTEM_INSTRUCTION,
  extractGeminiError,
  repairAndParseJson,
} from './functions/api/health/auditSchemas.ts';
import {
  FOOD_SCAN_MODEL,
  FOOD_SCAN_SCHEMA,
  FOOD_SCAN_SYSTEM_INSTRUCTION,
  buildFoodScanPrompt,
  sanitizeFoodContext,
  type FoodScanRequestPayload,
} from './functions/api/health/foodSchemas.ts';
import {
  AGENT_CHAT_SCHEMA,
  AGENT_MODEL,
  buildAgentContextPrompt,
  buildAgentSystemInstruction,
  extractPartialJsonStringField,
  sanitizeLearnedRules,
  sanitizePersona,
  sanitizeTierAndThinking,
  type AgentChatRequestPayload,
} from './functions/api/agent/agentSchemas.ts';
import crypto from 'node:crypto';
import https from 'node:https';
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

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const HEARTBEAT_MS = 4000;

interface FaceAuditRequestBody {
  phase?: unknown;
  imageBase64?: unknown;
  mimeType?: unknown;
  profileImageBase64?: unknown;
  profileMimeType?: unknown;
  mode?: unknown;
  beforeImageBase64?: unknown;
  beforeMimeType?: unknown;
  afterImageBase64?: unknown;
  afterMimeType?: unknown;
  beforeBiometrics3D?: unknown;
  afterBiometrics3D?: unknown;
  beforeDate?: unknown;
  afterDate?: unknown;
  daysBetween?: unknown;
  goalContext?: unknown;
  angle?: unknown;
  strictness?: unknown;
  saltyNight?: unknown;
  preflight?: unknown;
  biometrics3D?: unknown;
  phase1Context?: unknown;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function buildPhasePrompt(body: FaceAuditRequestBody, phase: 1 | 2): string {
  const angle = typeof body.angle === 'string' ? body.angle : 'front';
  const angleLabel =
    angle === 'left' ? 'профиль слева' : angle === 'right' ? 'профиль справа' : 'фас (анфас)';
  const modeText =
    body.strictness === 'balanced'
      ? 'Режим: сбалансированный экспертный разбор.'
      : 'Режим: строгий честный аудит без лести.';
  const saltContext = body.saltyNight
    ? 'Пользователь отметил солёный приём пищи на ночь — обязательно учти это в оценке отёчности.'
    : 'Флаг «солёное на ночь» не отмечен.';

  const bio3dText = body.biometrics3D && typeof body.biometrics3D === 'object'
    ? `Точные 3D-измерения MediaPipe (478 точек): ${JSON.stringify(body.biometrics3D)}`
    : '';

  if (phase === 1) {
    const preflightText = body.preflight && typeof body.preflight === 'object'
      ? `Данные Фазы 0 (качество кадра и логи за 7 дней): ${JSON.stringify(body.preflight)}`
      : '';
    return [
      `Ракурс: ${angleLabel}.`,
      modeText,
      saltContext,
      bio3dText,
      preflightText,
      'Выполни Фазу 1: строгую биометрическую оценку по 6 шкалам, антропометрическим маркерам и deficiencyZones.',
    ].filter(Boolean).join('\n');
  }

  const p1Text = body.phase1Context && typeof body.phase1Context === 'object'
    ? `Готовые результаты Фазы 1: ${JSON.stringify(body.phase1Context)}`
    : 'Результаты Фазы 1 не переданы — оцени проблемные зоны по фото.';
  return [
    `Ракурс: ${angleLabel}.`,
    modeText,
    saltContext,
    bio3dText,
    p1Text,
    'Выполни Фазу 2: глубокий физиологический разбор по 4 системам, 4 протокола коррекции со сроками и groomingAdvice.',
  ].filter(Boolean).join('\n');
}

function buildComparePrompt(body: FaceAuditRequestBody): string {
  const angle = typeof body.angle === 'string' ? body.angle : 'front';
  const angleLabel = angle === 'left' ? 'профиль слева' : angle === 'right' ? 'профиль справа' : 'фас (анфас)';
  const beforeDate = typeof body.beforeDate === 'string' ? body.beforeDate : 'не указана';
  const afterDate = typeof body.afterDate === 'string' ? body.afterDate : 'не указана';
  const days = typeof body.daysBetween === 'number' && Number.isFinite(body.daysBetween) ? Math.max(0, Math.round(body.daysBetween)) : null;
  const beforeBio = body.beforeBiometrics3D && typeof body.beforeBiometrics3D === 'object'
    ? `3D-данные ДО: ${JSON.stringify(body.beforeBiometrics3D)}`
    : '3D-данные ДО: отсутствуют.';
  const afterBio = body.afterBiometrics3D && typeof body.afterBiometrics3D === 'object'
    ? `3D-данные ПОСЛЕ: ${JSON.stringify(body.afterBiometrics3D)}`
    : '3D-данные ПОСЛЕ: отсутствуют.';
  const goal = typeof body.goalContext === 'string' && body.goalContext.trim()
    ? `Контекст/цель: ${body.goalContext.trim()}`
    : '';
  const modeText = body.strictness === 'balanced'
    ? 'Режим: сбалансированное экспертное сверение.'
    : 'Режим: строгая честная верификация без лести.';

  return [
    `Задача: сравнить Первое фото (ДО: ${beforeDate}) и Второе фото (ПОСЛЕ: ${afterDate}).`,
    days !== null ? `Интервал между снимками: ${days} дн.` : '',
    `Ракурс: ${angleLabel}.`,
    modeText,
    goal,
    beforeBio,
    afterBio,
    'Выполни честное экспертное сверение изменений и условий съёмки.',
  ].filter(Boolean).join('\n');
}

async function handleAgentChat(req: Request, res: Response): Promise<void> {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'API-ключ Gemini не настроен на сервере. Проверьте параметр GEMINI_API_KEY в Settings > Secrets.',
    });
    return;
  }

  const body = (req.body ?? {}) as AgentChatRequestPayload;
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) {
    res.status(400).json({ error: 'Введите сообщение или продиктуйте команду.' });
    return;
  }

  const persona = sanitizePersona(body.persona);
  const { tier, thinkingLevel, maxOutputTokens } = sanitizeTierAndThinking(body.tier, body.thinkingLevel);
  const learnedRules = sanitizeLearnedRules(body.learnedRules);
  const systemInstruction = buildAgentSystemInstruction(persona, { tier, learnedRules });
  const promptText = buildAgentContextPrompt(message, body.history, body.siteContext, tier);
  const wantsSse = (req.headers.accept ?? '').includes('text/event-stream');

  if (!wantsSse) {
    const startedAt = Date.now();
    try {
      const interaction = await ai.interactions.create({
        model: AGENT_MODEL,
        system_instruction: systemInstruction,
        input: promptText,
        generation_config: {
          thinking_level: thinkingLevel,
          max_output_tokens: maxOutputTokens,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: AGENT_CHAT_SCHEMA as unknown as Record<string, unknown>,
        },
        store: false,
      });

      const parsed = repairAndParseJson(interaction.output_text ?? '');
      if (!parsed.ok) {
        res.status(502).json({ error: `Ошибка структуры ответа ИИ: ${parsed.error}` });
        return;
      }

      res.json({
        data: parsed.value,
        repaired: parsed.repaired,
        model: AGENT_MODEL,
        tier,
        thinkingLevel,
        durationMs: Date.now() - startedAt,
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message, code: info.code });
    }
    return;
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let closed = false;
  const safeWrite = (chunk: string) => {
    if (closed || res.writableEnded) return;
    res.write(chunk);
  };

  const startedAt = Date.now();
  let accumulated = '';
  let lastDeltaEmit = 0;
  let lastSentReply = '';

  safeWrite(formatSse('status', {
    stage: 'thinking',
    elapsedMs: 0,
    model: AGENT_MODEL,
    tier,
    thinkingLevel,
  }));

  const heartbeat = setInterval(() => {
    safeWrite(': keepalive\n\n');
    safeWrite(formatSse('status', {
      stage: accumulated.length > 0 ? 'responding' : 'thinking',
      elapsedMs: Date.now() - startedAt,
      bytes: accumulated.length,
      model: AGENT_MODEL,
      tier,
      thinkingLevel,
    }));
  }, HEARTBEAT_MS);

  const onClose = () => {
    if (!res.writableEnded) {
      closed = true;
      clearInterval(heartbeat);
    }
  };
  res.on('close', onClose);

  try {
    const aiStream = await ai.interactions.create({
      model: AGENT_MODEL,
      system_instruction: systemInstruction,
      input: promptText,
      generation_config: {
        thinking_level: thinkingLevel,
        max_output_tokens: maxOutputTokens,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: AGENT_CHAT_SCHEMA as unknown as Record<string, unknown>,
      },
      stream: true,
      store: false,
    });

    for await (const event of aiStream) {
      if (closed) break;
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        accumulated += event.delta.text;
        const now = Date.now();
        if (now - lastDeltaEmit >= 160) {
          lastDeltaEmit = now;
          const replyPrefix = extractPartialJsonStringField(accumulated, 'reply');
          if (replyPrefix && replyPrefix.length > lastSentReply.length) {
            lastSentReply = replyPrefix;
            safeWrite(formatSse('reply_delta', {
              text: replyPrefix,
              elapsedMs: now - startedAt,
              tier,
            }));
          }
          safeWrite(formatSse('delta', {
            stage: 'responding',
            elapsedMs: now - startedAt,
            bytes: accumulated.length,
            tier,
            thinkingLevel,
          }));
        }
      }
    }

    if (closed) return;
    const parsed = repairAndParseJson(accumulated);
    if (!parsed.ok) {
      safeWrite(formatSse('error', {
        status: 502,
        code: 'JSON_PARSE_ERROR',
        message: `Ошибка разбора ответа агента: ${parsed.error}`,
        retryable: true,
      }));
      return;
    }

    safeWrite(formatSse('complete', {
      data: parsed.value,
      repaired: parsed.repaired,
      model: AGENT_MODEL,
      tier,
      thinkingLevel,
      durationMs: Date.now() - startedAt,
    }));
  } catch (err: unknown) {
    const info = extractGeminiError(err);
    safeWrite(formatSse('error', {
      status: info.status,
      code: info.code,
      message: info.message,
      retryable: info.retryable,
    }));
  } finally {
    clearInterval(heartbeat);
    res.off('close', onClose);
    if (!closed && !res.writableEnded) {
      res.end();
    }
  }
}

async function handleFoodScan(req: Request, res: Response): Promise<void> {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'API-ключ Gemini не настроен на сервере. Проверьте параметр GEMINI_API_KEY в Settings > Secrets.',
    });
    return;
  }

  const body = (req.body ?? {}) as FoodScanRequestPayload;
  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const ctx = sanitizeFoodContext(body);
  const hasImage = imageBase64.length > 0;

  if (!hasImage && !ctx.description) {
    res.status(400).json({ error: 'Приложите фото блюда или опишите его текстом.' });
    return;
  }
  if (hasImage) {
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      res.status(400).json({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' });
      return;
    }
    if (imageBase64.length > 8_500_000) {
      res.status(413).json({ error: 'Фото слишком большое (лимит ~6 МБ).' });
      return;
    }
  }

  const promptText = buildFoodScanPrompt({
    hasImage,
    description: ctx.description,
    cuisine: ctx.cuisine,
    plateSize: ctx.plateSize,
    oilLevel: ctx.oilLevel,
  });

  const inputBlocks: Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }> = [];
  if (hasImage) {
    inputBlocks.push({ type: 'image', mime_type: mimeType, data: imageBase64 });
  }
  inputBlocks.push({ type: 'text', text: promptText });

  const thinkingLevel: 'minimal' | 'medium' = body.deepMode === true ? 'medium' : 'minimal';
  const maxOutputTokens = 2200;
  const wantsSse = (req.headers.accept ?? '').includes('text/event-stream');

  if (!wantsSse) {
    const startedAt = Date.now();
    try {
      const interaction = await ai.interactions.create({
        model: FOOD_SCAN_MODEL,
        system_instruction: FOOD_SCAN_SYSTEM_INSTRUCTION,
        input: inputBlocks,
        generation_config: {
          thinking_level: thinkingLevel,
          max_output_tokens: maxOutputTokens,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: FOOD_SCAN_SCHEMA as unknown as Record<string, unknown>,
        },
        store: false,
      });

      const rawText = interaction.output_text ?? '';
      const parsed = repairAndParseJson(rawText);
      if (!parsed.ok) {
        res.status(502).json({ error: `Ошибка структуры JSON: ${parsed.error}` });
        return;
      }

      res.json({
        data: parsed.value,
        repaired: parsed.repaired,
        model: FOOD_SCAN_MODEL,
        durationMs: Date.now() - startedAt,
        analyzedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message, code: info.code });
    }
    return;
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let closed = false;
  const safeWrite = (chunk: string) => {
    if (closed || res.writableEnded) return;
    res.write(chunk);
  };

  const startedAt = Date.now();
  let accumulated = '';
  let lastDeltaEmit = 0;

  safeWrite(formatSse('status', {
    stage: 'connecting',
    elapsedMs: 0,
    bytes: 0,
    approxTokens: 0,
    model: FOOD_SCAN_MODEL,
  }));

  const heartbeat = setInterval(() => {
    safeWrite(': keepalive\n\n');
    safeWrite(formatSse('status', {
      stage: accumulated.length > 0 ? 'generating' : 'analyzing',
      elapsedMs: Date.now() - startedAt,
      bytes: accumulated.length,
      approxTokens: Math.ceil(accumulated.length / 4),
      model: FOOD_SCAN_MODEL,
    }));
  }, HEARTBEAT_MS);

  const onClose = () => {
    if (!res.writableEnded) {
      closed = true;
      clearInterval(heartbeat);
    }
  };
  res.on('close', onClose);

  try {
    const aiStream = await ai.interactions.create({
      model: FOOD_SCAN_MODEL,
      system_instruction: FOOD_SCAN_SYSTEM_INSTRUCTION,
      input: inputBlocks,
      generation_config: {
        thinking_level: thinkingLevel,
        max_output_tokens: maxOutputTokens,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: FOOD_SCAN_SCHEMA as unknown as Record<string, unknown>,
      },
      stream: true,
      store: false,
    });

    for await (const event of aiStream) {
      if (closed) break;
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        accumulated += event.delta.text;
        const now = Date.now();
        if (now - lastDeltaEmit >= 200) {
          lastDeltaEmit = now;
          safeWrite(formatSse('delta', {
            stage: 'generating',
            elapsedMs: now - startedAt,
            bytes: accumulated.length,
            approxTokens: Math.ceil(accumulated.length / 4),
          }));
        }
      }
    }

    if (closed) return;
    const parsed = repairAndParseJson(accumulated);
    if (!parsed.ok) {
      safeWrite(formatSse('error', {
        status: 502,
        code: 'JSON_PARSE_ERROR',
        message: `Ошибка разбора ответа ИИ: ${parsed.error}`,
        retryable: true,
      }));
      return;
    }

    safeWrite(formatSse('complete', {
      data: parsed.value,
      repaired: parsed.repaired,
      model: FOOD_SCAN_MODEL,
      durationMs: Date.now() - startedAt,
      bytes: accumulated.length,
      approxTokens: Math.ceil(accumulated.length / 4),
      analyzedAt: new Date().toISOString(),
    }));
  } catch (err: unknown) {
    const info = extractGeminiError(err);
    safeWrite(formatSse('error', {
      status: info.status,
      code: info.code,
      message: info.message,
      retryable: info.retryable,
    }));
  } finally {
    clearInterval(heartbeat);
    res.off('close', onClose);
    if (!closed && !res.writableEnded) {
      res.end();
    }
  }
}

async function handleFaceAudit(req: Request, res: Response): Promise<void> {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'API-ключ Gemini не настроен на сервере. Проверьте параметр GEMINI_API_KEY в Settings > Secrets.',
    });
    return;
  }

  const body = (req.body ?? {}) as FaceAuditRequestBody;
  const isCompare = body.mode === 'compare';
  const phase: 1 | 2 = body.phase === 2 ? 2 : 1;

  let systemInstruction: string;
  let schema: Record<string, unknown>;
  let maxOutputTokens: number;
  let thinkingLevel: 'low' | 'medium';
  let inputBlocks: Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }>;

  if (isCompare) {
    const beforeB64 = typeof body.beforeImageBase64 === 'string' ? body.beforeImageBase64.trim() : '';
    const beforeMime = typeof body.beforeMimeType === 'string' ? body.beforeMimeType.trim().toLowerCase() : '';
    const afterB64 = typeof body.afterImageBase64 === 'string' ? body.afterImageBase64.trim() : '';
    const afterMime = typeof body.afterMimeType === 'string' ? body.afterMimeType.trim().toLowerCase() : '';

    if (!beforeB64 || !afterB64) {
      res.status(400).json({ error: 'Для сверения нужны оба снимка (ДО и ПОСЛЕ).' });
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(beforeMime) || !ALLOWED_MIME_TYPES.has(afterMime)) {
      res.status(400).json({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' });
      return;
    }
    if (beforeB64.length > 8_500_000 || afterB64.length > 8_500_000) {
      res.status(413).json({ error: 'Один из снимков слишком большой (лимит ~6 МБ).' });
      return;
    }

    systemInstruction = COMPARE_SYSTEM_INSTRUCTION;
    schema = COMPARE_SCHEMA as unknown as Record<string, unknown>;
    maxOutputTokens = 2800;
    const hasBothBio = Boolean(
      body.beforeBiometrics3D && typeof body.beforeBiometrics3D === 'object' &&
      body.afterBiometrics3D && typeof body.afterBiometrics3D === 'object',
    );
    thinkingLevel = hasBothBio ? 'low' : 'medium';
    inputBlocks = [
      { type: 'image', mime_type: beforeMime, data: beforeB64 },
      { type: 'image', mime_type: afterMime, data: afterB64 },
      { type: 'text', text: buildComparePrompt(body) },
    ];
  } else {
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

    if (!imageBase64) {
      res.status(400).json({ error: 'Фото не передано. Выберите снимок из еженедельного чек-ина.' });
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      res.status(400).json({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' });
      return;
    }
    if (imageBase64.length > 8_500_000) {
      res.status(413).json({ error: 'Фото слишком большое (лимит ~6 МБ). Загрузите более компактный снимок.' });
      return;
    }

    systemInstruction = phase === 1 ? PHASE1_SYSTEM_INSTRUCTION : PHASE2_SYSTEM_INSTRUCTION;
    schema = (phase === 1 ? PHASE1_SCHEMA : PHASE2_SCHEMA) as unknown as Record<string, unknown>;
    maxOutputTokens = phase === 1 ? 2500 : 3000;
    const profileBase64 = typeof body.profileImageBase64 === 'string' ? body.profileImageBase64.trim() : '';
    const profileMime = typeof body.profileMimeType === 'string' ? body.profileMimeType.trim().toLowerCase() : 'image/jpeg';
    const hasBio3D = Boolean(body.biometrics3D && typeof body.biometrics3D === 'object');
    thinkingLevel = phase === 1 && hasBio3D ? 'low' : 'medium';

    inputBlocks = [{ type: 'image', mime_type: mimeType, data: imageBase64 }];
    if (profileBase64 && ALLOWED_MIME_TYPES.has(profileMime) && profileBase64.length <= 4_500_000) {
      inputBlocks.push({ type: 'image', mime_type: profileMime, data: profileBase64 });
    }
    inputBlocks.push({ type: 'text', text: buildPhasePrompt(body, phase) });
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let closed = false;
  const safeWrite = (chunk: string) => {
    if (closed || res.writableEnded) return;
    res.write(chunk);
  };

  const startedAt = Date.now();
  let accumulated = '';
  let thoughtTicks = 0;
  let lastDeltaEmit = 0;

  safeWrite(formatSse('status', {
    phase,
    stage: 'connecting',
    elapsedMs: 0,
    bytes: 0,
    approxTokens: 0,
    model: DEEP_AUDIT_MODEL,
  }));

  const heartbeat = setInterval(() => {
    safeWrite(': keepalive\n\n');
    safeWrite(formatSse('status', {
      phase,
      stage: accumulated.length > 0 ? 'generating' : 'thinking',
      elapsedMs: Date.now() - startedAt,
      bytes: accumulated.length,
      approxTokens: Math.ceil(accumulated.length / 4),
      thoughtTicks,
      model: DEEP_AUDIT_MODEL,
    }));
  }, HEARTBEAT_MS);

  const onClose = () => {
    if (!res.writableEnded) {
      closed = true;
      clearInterval(heartbeat);
    }
  };
  res.on('close', onClose);

  try {
    const aiStream = await ai.interactions.create({
      model: DEEP_AUDIT_MODEL,
      system_instruction: systemInstruction,
      input: inputBlocks,
      generation_config: {
        thinking_level: thinkingLevel,
        max_output_tokens: maxOutputTokens,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      stream: true,
      store: false,
    });

    for await (const event of aiStream) {
      if (closed) break;
      if (event.event_type === 'step.delta') {
        if (event.delta.type === 'text' && event.delta.text) {
          accumulated += event.delta.text;
          const now = Date.now();
          if (now - lastDeltaEmit >= 250) {
            lastDeltaEmit = now;
            safeWrite(formatSse('delta', {
              phase,
              stage: 'generating',
              elapsedMs: now - startedAt,
              bytes: accumulated.length,
              approxTokens: Math.ceil(accumulated.length / 4),
            }));
          }
        } else if (event.delta.type === 'thought_summary') {
          thoughtTicks += 1;
        }
      }
    }

    if (closed) return;
    const parsed = repairAndParseJson(accumulated);
    if (!parsed.ok) {
      safeWrite(formatSse('error', {
        phase,
        status: 502,
        code: 'JSON_PARSE_ERROR',
        message: `Ошибка структуры JSON в Фазе ${phase}: ${parsed.error}`,
        retryable: true,
      }));
      return;
    }

    safeWrite(formatSse('complete', {
      phase,
      data: parsed.value,
      repaired: parsed.repaired,
      model: DEEP_AUDIT_MODEL,
      durationMs: Date.now() - startedAt,
      bytes: accumulated.length,
      approxTokens: Math.ceil(accumulated.length / 4),
      analyzedAt: new Date().toISOString(),
    }));
  } catch (err: unknown) {
    const info = extractGeminiError(err);
    safeWrite(formatSse('error', {
      phase,
      status: info.status,
      code: info.code,
      message: info.message,
      retryable: info.retryable,
    }));
  } finally {
    clearInterval(heartbeat);
    res.off('close', onClose);
    if (!res.writableEnded) res.end();
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health/status', (_req, res) => {
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      model: 'gemini-helium',
    });
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json({
      providers: {
        gemini: { configured: Boolean(process.env.GEMINI_API_KEY?.trim()), model: 'gemini-helium', envVar: 'GEMINI_API_KEY' },
        openai: { configured: Boolean(process.env.OPENAI_API_KEY?.trim()), model: 'gpt-4o-mini', envVar: 'OPENAI_API_KEY' },
        deepseek: { configured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()), model: 'deepseek-flash', envVar: 'DEEPSEEK_API_KEY' },
        groq: { configured: Boolean(process.env.GROQ_API_KEY?.trim()), model: 'openai/gpt-oss-20b', envVar: 'GROQ_API_KEY' },
      },
    });
  });

  app.post('/api/ai/ping', async (req, res) => {
    const provider = (req.body as { provider?: unknown } | undefined)?.provider;
    if (provider !== 'gemini' && provider !== 'openai' && provider !== 'deepseek' && provider !== 'groq') {
      res.status(400).json({ ok: false, error: 'Неизвестный провайдер ИИ.' });
      return;
    }

    const startedAt = Date.now();
    try {
      if (provider === 'gemini') {
        const ai = getGeminiClient();
        if (!ai) {
          res.json({ ok: false, provider, configured: false, latencyMs: null, error: 'Переменная GEMINI_API_KEY не задана на сервере.' });
          return;
        }
        const interaction = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: [{ type: 'text', text: 'Reply with exactly: OK' }],
          generation_config: { thinking_level: 'minimal' },
          store: false,
        });
        const latencyMs = Date.now() - startedAt;
        const ok = Boolean(interaction.output_text?.trim());
        res.json({ ok, provider, configured: true, latencyMs, model: 'gemini-3.5-flash-lite' });
        return;
      }

      const configMap = {
        openai: {
          key: process.env.OPENAI_API_KEY?.trim(),
          envVar: 'OPENAI_API_KEY',
          url: 'https://api.openai.com/v1/models',
          model: 'gpt-4o-mini',
        },
        deepseek: {
          key: process.env.DEEPSEEK_API_KEY?.trim(),
          envVar: 'DEEPSEEK_API_KEY',
          url: 'https://api.deepseek.com/v1/models',
          model: 'deepseek-flash',
        },
        groq: {
          key: process.env.GROQ_API_KEY?.trim(),
          envVar: 'GROQ_API_KEY',
          url: 'https://api.groq.com/openai/v1/models',
          model: 'openai/gpt-oss-20b',
        },
      } as const;

      const cfg = configMap[provider];
      if (!cfg.key) {
        res.json({ ok: false, provider, configured: false, latencyMs: null, error: `Переменная ${cfg.envVar} не задана на сервере.` });
        return;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const upstream = await fetch(cfg.url, {
          method: 'GET',
          headers: { Authorization: `Bearer ${cfg.key}` },
          signal: controller.signal,
        });
        const latencyMs = Date.now() - startedAt;
        if (!upstream.ok) {
          res.json({
            ok: false,
            provider,
            configured: true,
            latencyMs,
            model: cfg.model,
            error: upstream.status === 401 ? 'Ошибка авторизации (401). Проверьте ключ на сервере.' : `HTTP ${upstream.status}`,
          });
          return;
        }
        res.json({ ok: true, provider, configured: true, latencyMs, model: cfg.model });
      } finally {
        clearTimeout(timeout);
      }
    } catch (err: unknown) {
      const latencyMs = Date.now() - startedAt;
      const msg = err instanceof Error ? err.message : 'Ошибка соединения';
      res.json({ ok: false, provider, configured: true, latencyMs, error: msg });
    }
  });

  app.post('/api/health/face-audit', (req, res) => {
    void handleFaceAudit(req, res);
  });

  app.post('/api/health/food-scan', (req, res) => {
    void handleFoodScan(req, res);
  });

  app.post('/api/agent/chat', (req, res) => {
    void handleAgentChat(req, res);
  });

  app.get('/api/agent/tts/status', async (_req, res) => {
    const out = await handleCloudTtsStatusRequest({
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      FISH_AUDIO_API_KEY: process.env.FISH_AUDIO_API_KEY,
      ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
    });
    res.status(out.status);
    res.setHeader('content-type', out.headers.get('content-type') || 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.send(await out.text());
  });

  app.post('/api/agent/tts/probe', async (_req, res) => {
    const out = await handleCloudTtsProbeRequest({
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      FISH_AUDIO_API_KEY: process.env.FISH_AUDIO_API_KEY,
      ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
    });
    res.status(out.status);
    res.setHeader('content-type', out.headers.get('content-type') || 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.send(await out.text());
  });

  app.post('/api/agent/tts', async (req, res) => {
    const out = await handleCloudTtsSynthesize(req.body, {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      FISH_AUDIO_API_KEY: process.env.FISH_AUDIO_API_KEY,
      ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
      edgeSynthesizeNode,
    });
    res.status(out.status);
    res.setHeader('content-type', out.headers.get('content-type') || 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    for (const h of [
      'x-tts-provider',
      'x-tts-voice',
      'x-tts-bitrate',
      'x-tts-latency',
      'x-tts-ttfb',
      'x-tts-model',
      'x-tts-mime',
      'x-tts-attempts',
    ]) {
      const val = out.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    res.send(Buffer.from(await out.arrayBuffer()));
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
