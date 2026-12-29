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
    edemaScore: { type: 'number', description: 'Уровень отёчности от 0 (без отёков) до 10 (сильные отёки).' },
    jawlineScore: { type: 'number', description: 'Чёткость угла челюсти и скул от 0 до 10.' },
    postureScore: { type: 'number', description: 'Положение шеи и осанка от 0 до 10.' },
    skinScore: { type: 'number', description: 'Качество кожи, тон и поры от 0 до 10.' },
    symmetryScore: { type: 'number', description: 'Визуальная симметрия лица от 0 до 10.' },
    overallScore: { type: 'number', description: 'Общий индекс эстетики лица от 0 до 10.' },
    summary: { type: 'string', description: 'Краткий, прямолинейный и честный вердикт без лести (2-4 предложения).' },
    observations: {
      type: 'object',
      properties: {
        edema: { type: 'string' },
        jawline: { type: 'string' },
        posture: { type: 'string' },
        skinAndSymmetry: { type: 'string' },
      },
      required: ['edema', 'jawline', 'posture', 'skinAndSymmetry'],
    },
    sevenDayPlan: {
      type: 'array',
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
    photoLimitNote: { type: 'string' },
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
  'Составь 5–7 конкретных задач на 7 дней (сон, вода, лимфодренаж, осанка, отказ от соли и сахара).',
  'Верни строго JSON по заданной схеме.',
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
