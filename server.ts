import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  DEEP_AUDIT_MODEL,
  PHASE1_SCHEMA,
  PHASE1_SYSTEM_INSTRUCTION,
  PHASE2_SCHEMA,
  PHASE2_SYSTEM_INSTRUCTION,
  extractGeminiError,
  repairAndParseJson,
} from './functions/api/health/auditSchemas.ts';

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

async function handleFaceAudit(req: Request, res: Response): Promise<void> {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'API-ключ Gemini не настроен на сервере. Проверьте параметр GEMINI_API_KEY в Settings > Secrets.',
    });
    return;
  }

  const body = (req.body ?? {}) as FaceAuditRequestBody;
  const phase: 1 | 2 = body.phase === 2 ? 2 : 1;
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

  const systemInstruction = phase === 1 ? PHASE1_SYSTEM_INSTRUCTION : PHASE2_SYSTEM_INSTRUCTION;
  const schema = phase === 1 ? PHASE1_SCHEMA : PHASE2_SCHEMA;
  const userPrompt = buildPhasePrompt(body, phase);
  const maxOutputTokens = phase === 1 ? 2500 : 3000;

  const profileBase64 = typeof body.profileImageBase64 === 'string' ? body.profileImageBase64.trim() : '';
  const profileMime = typeof body.profileMimeType === 'string' ? body.profileMimeType.trim().toLowerCase() : 'image/jpeg';
  const hasBio3D = Boolean(body.biometrics3D && typeof body.biometrics3D === 'object');
  const thinkingLevel = phase === 1 && hasBio3D ? 'low' : 'medium';

  const inputBlocks: Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }> = [
    { type: 'image', mime_type: mimeType, data: imageBase64 },
  ];
  if (profileBase64 && ALLOWED_MIME_TYPES.has(profileMime) && profileBase64.length <= 4_500_000) {
    inputBlocks.push({ type: 'image', mime_type: profileMime, data: profileBase64 });
  }
  inputBlocks.push({ type: 'text', text: userPrompt });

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
