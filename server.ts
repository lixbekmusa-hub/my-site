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
    edemaScore: {
      type: 'number',
      description: 'Уровень отёчности и задержки воды от 0 (полностью сухое, без отёков) до 10 (выраженные отёки).',
    },
    jawlineScore: {
      type: 'number',
      description: 'Чёткость угла челюсти, подбородка и скул от 0 до 10.',
    },
    postureScore: {
      type: 'number',
      description: 'Положение шеи и осанка (forward head posture) от 0 до 10.',
    },
    skinScore: {
      type: 'number',
      description: 'Качество кожи, тон, воспаления и поры от 0 до 10.',
    },
    symmetryScore: {
      type: 'number',
      description: 'Визуальная симметрия лица и плечевого пояса от 0 до 10.',
    },
    overallScore: {
      type: 'number',
      description: 'Общий индекс эстетики и тонуса лица от 0 до 10.',
    },
    summary: {
      type: 'string',
      description: 'Краткий, прямолинейный и честный вердикт без лести (2-4 предложения).',
    },
    observations: {
      type: 'object',
      properties: {
        edema: { type: 'string', description: 'Разбор отёчности под глазами, щёк и задержки жидкости.' },
        jawline: { type: 'string', description: 'Разбор линии челюсти, gonial angle и скул.' },
        posture: { type: 'string', description: 'Разбор наклона шеи и зоны под подбородком.' },
        skinAndSymmetry: { type: 'string', description: 'Разбор кожи, тона, асимметрии и освещения.' },
      },
      required: ['edema', 'jawline', 'posture', 'skinAndSymmetry'],
    },
    sevenDayPlan: {
      type: 'array',
      description: 'Конкретный пошаговый план жёстких правок на 7 дней (сон, вода, лимфодренаж, осанка, отказ от соли и сахара).',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          action: { type: 'string' },
          category: { type: 'string', enum: ['вода', 'сон', 'лимфодренаж', 'осанка', 'питание'] },
        },
        required: ['title', 'action', 'category'],
      },
    },
    photoLimitNote: {
      type: 'string',
      description: 'Честное замечание, если ракурс/свет мешают точной оценке (или пустая строка).',
    },
  },
  required: [
    'edemaScore',
    'jawlineScore',
    'postureScore',
    'skinScore',
    'symmetryScore',
    'overallScore',
    'summary',
    'observations',
    'sevenDayPlan',
    'photoLimitNote',
  ],
} as const;

const SYSTEM_INSTRUCTION = [
  'Ты — бескомпромиссный эксперт по мужской эстетике лица, кинезиологии, осанке и дерматологии.',
  'Отвечай исключительно на русском языке. Оценивай фото абсолютно честно, сухо, предметно, без ложной вежливости и утешений, но и без оскорблений.',
  'Это эстетический и бытовой чек-ин, а не медицинский диагноз; не ставь диагнозы.',
  'Проанализируй:',
  '1) Уровень задержки воды и отёчности (отёки под глазами, щёки, пастозность). Шкала edemaScore: 0 = сухое рельефное лицо без отёков, 10 = сильные отёки.',
  '2) Чёткость угла челюсти и скул (gonial angle, jawline definition, второй подбородок).',
  '3) Положение шеи (forward head posture, наклон головы, напряжение трапеций/подподбородочной зоны).',
  '4) Симметрию, тон и качество кожи.',
  'Учитывай, если угол/освещение ограничивают оценку — честно укажи это в photoLimitNote.',
  'Составь 5–7 конкретных задач на 7 дней (сон, вода, лимфодренаж, осанка, отказ от соли и сахара).',
  'Верни строго JSON по заданной схеме.',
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
        deepseek: { configured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()), model: 'deepseek-chat', envVar: 'DEEPSEEK_API_KEY' },
        groq: { configured: Boolean(process.env.GROQ_API_KEY?.trim()), model: 'llama-3.1-8b-instant', envVar: 'GROQ_API_KEY' },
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
          model: 'deepseek-chat',
        },
        groq: {
          key: process.env.GROQ_API_KEY?.trim(),
          envVar: 'GROQ_API_KEY',
          url: 'https://api.groq.com/openai/v1/models',
          model: 'llama-3.1-8b-instant',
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
