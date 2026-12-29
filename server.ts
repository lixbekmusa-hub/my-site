import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

interface FaceAuditRequestBody {
  imageBase64?: unknown;
  mimeType?: unknown;
  angle?: unknown;
  strictness?: unknown;
  saltyNight?: unknown;
}

const AUDIT_SCHEMA = {
  type: 'object',
  properties: {
    overallScore: {
      type: 'number',
      description: 'Текущий комплексный индекс от 0.0 до 10.0.',
    },
    potentialScore: {
      type: 'number',
      description: 'Достижимый потенциал от 0.0 до 10.0 при сгоне отёков, коррекции осанки шеи, сна и кожи.',
    },
    tier: {
      type: 'string',
      enum: ['Sub-5', 'LTN', 'MTN', 'HTN', 'Chadlite', 'Chad / Ascended'],
      description: 'Текущая категория морфологического статуса.',
    },
    potentialTier: {
      type: 'string',
      description: 'Прогнозируемый уровень потенциала (например, MTN+, HTN, HTN+, Chadlite, Chad / Ascended).',
    },
    summary: {
      type: 'string',
      description: 'Прямолинейное, предметное резюме по костному каркасу и главным лимитирующим факторам (2-4 предложения).',
    },
    metrics: {
      type: 'array',
      description: 'Ровно 6 морфологических метрик: debloat, jawline, eyes, midface, posture, skin.',
      items: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            enum: ['debloat', 'jawline', 'eyes', 'midface', 'posture', 'skin'],
          },
          name: { type: 'string', description: 'Короткое русское название метрики.' },
          score: { type: 'number', description: 'Оценка от 0.0 до 10.0 (выше = лучше; для debloat 10 = идеально сухое лицо без отёков).' },
          status: { type: 'string', enum: ['good', 'warning', 'danger'] },
          verdict: { type: 'string', description: 'Краткий конкретный анатомический разбор без воды (1-2 предложения).' },
        },
        required: ['id', 'name', 'score', 'status', 'verdict'],
      },
    },
    ascendProtocol: {
      type: 'array',
      description: 'Конкретный пошаговый протокол апгрейда на 7 дней (3-6 шагов: Fast De-Bloat, Neck Alignment, Eye Area, Lymph Drainage, Skin Glow).',
      items: {
        type: 'object',
        properties: {
          area: { type: 'string', description: 'Короткий заголовок зоны с эмодзи (например: «💧 Сгон отёков (Fast De-Bloat)»).' },
          action: { type: 'string', description: 'Чёткое измеримое действие.' },
        },
        required: ['area', 'action'],
      },
    },
    photoLimitNote: {
      type: 'string',
      description: 'Честное замечание, если ракурс, фокусное расстояние или свет ограничивают точность оценки (или пустая строка).',
    },
  },
  required: [
    'overallScore',
    'potentialScore',
    'tier',
    'potentialTier',
    'summary',
    'metrics',
    'ascendProtocol',
    'photoLimitNote',
  ],
} as const;

const SYSTEM_INSTRUCTION = [
  'Ты — высокоточный AI-эксперт по лицевой морфологии, биомеханике осанки, дерматологии и протоколам деблоата (De-bloat & Biohacking).',
  'Отвечай исключительно на русском языке. Возвращай строго валидный JSON по заданной схеме.',
  'Будь предельно объективным, сухим и предметным: без ложной лести, но и без оскорблений или обесценивания. Это эстетический и бытовой чек-ин, а не медицинский диагноз.',
  'Оцени ровно 6 метрик по шкале 0.0–10.0 (выше — лучше; для debloat 10 = сухое рельефное лицо без отёков, 0 = сильный отёк):',
  '1) debloat — Индекс отёчности (пастозность щёк, чёткость поднижнечелюстной зоны, задержка воды/натрия, отёки век).',
  '2) jawline — Линия челюсти и скулы (гониальный угол, ramus, проекция подбородка, скуловая дуга).',
  '3) eyes — Периорбитальная зона (кантус, глубина посадки, поддержка подглазничной кости, тени/мешки).',
  '4) midface — Пропорции и компактность средней трети (баланс третей, компактность FWHr).',
  '5) posture — Ось шеи и плечевой пояс (forward head posture, гипертонус трапеций, симметрия плеч).',
  '6) skin — Тонус кожи и текстура (рельеф, воспаления, равномерность тона, гидратация).',
  'Правила status: score >= 6.8 => "good", 4.8 <= score < 6.8 => "warning", score < 4.8 => "danger".',
  'Классифицируй текущий tier (Sub-5 | LTN | MTN | HTN | Chadlite | Chad / Ascended) и реалистичный potentialScore / potentialTier (выше текущего на величину, достижимую за счёт деблоата, осанки, сна и кожи).',
  'Сформируй 4–6 конкретных шагов в ascendProtocol с измеримыми действиями.',
  'Если ракурс, линза или освещение искажают оценку (или на кадре нет лица), честно зафиксируй это в photoLimitNote.',
].join('\n');

function extractStatusCode(err: unknown): number {
  if (err && typeof err === 'object') {
    const record = err as { status?: unknown; code?: unknown; response?: { status?: unknown } };
    if (typeof record.status === 'number') return record.status;
    if (typeof record.response?.status === 'number') return record.response.status;
    if (record.code === 'API_KEY_INVALID') return 400;
    if (record.code === 'PERMISSION_DENIED') return 403;
    if (record.code === 'RESOURCE_EXHAUSTED') return 429;
  }
  return 502;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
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
  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const angle = typeof body.angle === 'string' ? body.angle : 'front';
  const strictness = body.strictness === 'balanced' ? 'balanced' : 'strict';
  const saltyNight = Boolean(body.saltyNight);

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

  const angleLabel =
    angle === 'left' ? 'профиль слева' : angle === 'right' ? 'профиль справа' : 'фас (анфас)';
  const modeText =
    strictness === 'strict'
      ? 'Режим: жёсткий аудит без сглаживания углов.'
      : 'Режим: сбалансированный профессиональный разбор.';
  const saltContext = saltyNight
    ? 'Пользователь отметил, что ел солёное на ночь — обязательно учти это при оценке отёков и плане на неделю.'
    : 'Флаг «солёное на ночь» не отмечен.';

  const userPrompt = [
    `Ракурс снимка: ${angleLabel}.`,
    modeText,
    saltContext,
    'Проведи честный аудит эстетики лица и сформируй план на 7 дней.',
  ].join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: SYSTEM_INSTRUCTION,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: imageBase64,
        },
        {
          type: 'text',
          text: userPrompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: AUDIT_SCHEMA,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Модель не вернула текст анализа. Попробуйте повторить запрос.' });
      return;
    }

    const parsed: unknown = JSON.parse(rawText);
    res.json({
      audit: parsed,
      model: 'gemini-helium',
      analyzedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const status = extractStatusCode(err);
    const message = err instanceof Error ? err.message : 'Неизвестная ошибка Gemini API';
    if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(message)) {
      res.status(429).json({
        error: 'Превышен лимит запросов Gemini API (429). Подождите минуту или проверьте квоту в Settings > Secrets.',
      });
      return;
    }
    if (status === 400 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(message)) {
      res.status(status === 403 ? 403 : 400).json({
        error: 'Ошибка авторизации Gemini API. Проверьте ключ в Settings > Secrets.',
      });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(502).json({ error: 'Не удалось разобрать JSON-ответ от модели. Повторите попытку.' });
      return;
    }
    res.status(502).json({
      error: `Ошибка анализа изображения: ${message}`,
    });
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
          model: 'gemini-helium',
          input: [{ type: 'text', text: 'Reply with exactly: OK' }],
          store: false,
        });
        const latencyMs = Date.now() - startedAt;
        const ok = Boolean(interaction.output_text?.trim());
        res.json({ ok, provider, configured: true, latencyMs, model: 'gemini-helium' });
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
