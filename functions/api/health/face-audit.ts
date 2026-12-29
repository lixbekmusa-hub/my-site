/**
 * Cloudflare Pages Function: POST /api/health/face-audit
 * Uses @google/genai Interactions API with gemini-helium.
 */
import { GoogleGenAI } from '@google/genai';

interface Env {
  GEMINI_API_KEY?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const AUDIT_SCHEMA = {
  type: 'object',
  properties: {
    overallScore: { type: 'number', description: 'Текущий комплексный индекс от 0.0 до 10.0.' },
    potentialScore: { type: 'number', description: 'Достижимый потенциал от 0.0 до 10.0 при сгоне отёков, коррекции осанки шеи, сна и кожи.' },
    tier: {
      type: 'string',
      enum: ['Sub-5', 'LTN', 'MTN', 'HTN', 'Chadlite', 'Chad / Ascended'],
    },
    potentialTier: { type: 'string' },
    summary: { type: 'string', description: 'Прямолинейное, предметное резюме по костному каркасу и главным лимитирующим факторам (2-4 предложения).' },
    metrics: {
      type: 'array',
      description: 'Ровно 6 морфологических метрик: debloat, jawline, eyes, midface, posture, skin.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', enum: ['debloat', 'jawline', 'eyes', 'midface', 'posture', 'skin'] },
          name: { type: 'string' },
          score: { type: 'number' },
          status: { type: 'string', enum: ['good', 'warning', 'danger'] },
          verdict: { type: 'string' },
        },
        required: ['id', 'name', 'score', 'status', 'verdict'],
      },
    },
    ascendProtocol: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          area: { type: 'string' },
          action: { type: 'string' },
        },
        required: ['area', 'action'],
      },
    },
    photoLimitNote: { type: 'string' },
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
  'Будь предельно объективным, сухим и предметным: без ложной лести, но и без оскорблений. Это эстетический и бытовой чек-ин, а не медицинский диагноз.',
  'Оцени ровно 6 метрик по шкале 0.0–10.0 (выше — лучше; для debloat 10 = сухое лицо без отёков): debloat, jawline, eyes, midface, posture, skin.',
  'Правила status: score >= 6.8 => "good", 4.8 <= score < 6.8 => "warning", score < 4.8 => "danger".',
  'Классифицируй текущий tier (Sub-5 | LTN | MTN | HTN | Chadlite | Chad / Ascended) и реалистичный potentialScore / potentialTier.',
  'Сформируй 4–6 конкретных шагов в ascendProtocol с измеримыми действиями.',
  'Если ракурс, линза или освещение искажают оценку (или на кадре нет лица), честно зафиксируй это в photoLimitNote.',
].join('\n');

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const apiKey = context.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return json(
      { error: 'API-ключ Gemini не настроен на сервере. Добавьте переменную GEMINI_API_KEY в настройки окружения.' },
      503,
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'Некорректное тело запроса JSON.' }, 400);
  }

  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const angle = typeof body.angle === 'string' ? body.angle : 'front';
  const strictness = body.strictness === 'balanced' ? 'balanced' : 'strict';
  const saltyNight = Boolean(body.saltyNight);

  if (!imageBase64) {
    return json({ error: 'Фото не передано. Выберите снимок из еженедельного чек-ина.' }, 400);
  }
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return json({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' }, 400);
  }
  if (imageBase64.length > 8_500_000) {
    return json({ error: 'Фото слишком большое (лимит ~6 МБ).' }, 413);
  }

  const angleLabel = angle === 'left' ? 'профиль слева' : angle === 'right' ? 'профиль справа' : 'фас (анфас)';
  const modeText = strictness === 'strict' ? 'Режим: жёсткий аудит без сглаживания углов.' : 'Режим: сбалансированный профессиональный разбор.';
  const saltContext = saltyNight
    ? 'Пользователь отметил, что ел солёное на ночь — учти это при оценке отёков.'
    : 'Флаг «солёное на ночь» не отмечен.';

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: SYSTEM_INSTRUCTION,
      input: [
        { type: 'image', mime_type: mimeType, data: imageBase64 },
        { type: 'text', text: [`Ракурс снимка: ${angleLabel}.`, modeText, saltContext, 'Проведи честный аудит эстетики лица и сформируй план на 7 дней.'].join('\n') },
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
      return json({ error: 'Модель не вернула текст анализа. Попробуйте повторить запрос.' }, 502);
    }

    const parsed: unknown = JSON.parse(rawText);
    return json({ audit: parsed, model: 'gemini-helium', analyzedAt: new Date().toISOString() }, 200);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Ошибка Gemini API';
    return json({ error: `Ошибка анализа изображения: ${message}` }, 502);
  }
}
