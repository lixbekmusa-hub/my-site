/**
 * Shared JSON schema, system prompt, and request validation helpers for
 * POST /api/health/food-scan (used by both Cloudflare Worker and Express server.ts).
 */

export const FOOD_SCAN_MODEL = 'gemini-helium' as const;

export type CuisineContext = 'home' | 'cafe' | 'fastfood';
export type PlateSizeContext = 'small' | 'medium' | 'large';
export type OilLevelContext = 'minimal' | 'medium' | 'heavy';

export const ALLOWED_CUISINES = new Set<CuisineContext>(['home', 'cafe', 'fastfood']);
export const ALLOWED_PLATE_SIZES = new Set<PlateSizeContext>(['small', 'medium', 'large']);
export const ALLOWED_OIL_LEVELS = new Set<OilLevelContext>(['minimal', 'medium', 'heavy']);

export const FOOD_SCAN_SCHEMA = {
  type: 'object',
  properties: {
    dishName: {
      type: 'string',
      description: 'Точное русское название блюда или набора блюд.',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'Уровень уверенности в оценке веса и КБЖУ.',
    },
    confidencePct: {
      type: 'number',
      description: 'Процент уверенности от 0 до 100.',
    },
    confidenceNote: {
      type: 'string',
      description: 'Краткое честное пояснение калибровки (ориентир масштаба, скрытое масло, допущения).',
    },
    estimatedGrams: {
      type: 'number',
      description: 'Общий оценённый вес порции в граммах (сумма компонентов).',
    },
    gramsRange: {
      type: 'object',
      properties: {
        min: { type: 'number' },
        max: { type: 'number' },
      },
      required: ['min', 'max'],
    },
    components: {
      type: 'array',
      description: 'Обязательная декомпозиция блюда на видимые и скрытые компоненты (рис, мясо, овощи, скрытое масло/соус, хлеб, напиток и т.д.).',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          grams: { type: 'number' },
          kcal: { type: 'number' },
          protein: { type: 'number' },
          fat: { type: 'number' },
          carbs: { type: 'number' },
        },
        required: ['name', 'grams', 'kcal', 'protein', 'fat', 'carbs'],
      },
    },
    totals: {
      type: 'object',
      properties: {
        kcal: { type: 'number' },
        protein: { type: 'number' },
        fat: { type: 'number' },
        carbs: { type: 'number' },
        fiber: { type: 'number' },
        sugar: { type: 'number' },
        sodiumMg: { type: 'number' },
      },
      required: ['kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'sodiumMg'],
    },
    netguardImpact: {
      type: 'object',
      properties: {
        tier: {
          type: 'string',
          enum: ['S', 'A', 'B', 'C', 'F'],
          description: 'Тир по шкале NetGuard (S — элита, A — база, B — умеренно, C — риск отёка, F — фастфуд/сахар/трансжиры).',
        },
        bloatRisk: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
        },
        bloatReason: {
          type: 'string',
          description: 'Почему возможна или невозможна задержка воды (натрий, быстрые угли, объём).',
        },
        extraWaterMl: {
          type: 'number',
          description: 'Сколько дополнительной воды желательно выпить (мл, 0–1000).',
        },
        advice: {
          type: 'string',
          description: 'Практичный короткий совет (клетчатка, белок, вода, компенсация).',
        },
      },
      required: ['tier', 'bloatRisk', 'bloatReason', 'extraWaterMl', 'advice'],
    },
  },
  required: [
    'dishName',
    'confidence',
    'confidencePct',
    'confidenceNote',
    'estimatedGrams',
    'gramsRange',
    'components',
    'totals',
    'netguardImpact',
  ],
} as const;

export const FOOD_SCAN_SYSTEM_INSTRUCTION = [
  'Ты — эксперт по диетологии, визуальной волюметрии порций и нутрициологии NetGuard (система BioGuard).',
  'Твоя специализация — кухня СНГ, среднеазиатская, кавказская, восточная и домашняя еда (плов, манты, лагман, самса, бешбармак, шашлык, казы, борщ, шурпа, каши, шаурма, лепёшки, ачучук, творог, протеин и т.д.), а также кафе и фастфуд.',
  'Отвечай СТРОГО валидным JSON по заданной схеме на русском языке. Без Markdown и вводных фраз.',
  'ПРАВИЛО ДЕКОМПОЗИЦИИ (КРИТИЧНО): НЕ угадывай одну общую цифру с потолка! Всегда разбивай блюдо (или набор блюд) на конкретные видимые и скрытые компоненты:',
  '- Например, плов: отдельно рис (варёный), мясо, морковь/лук, НУЖНО отдельно выделить скрытое растительное масло/жир (обычно 10–25 г на тарелку в зависимости от жирности и контекста).',
  '- Шаурма: отдельно лаваш, мясо, овощи, соус (майонезный/чесночный).',
  '- Салат: отдельно овощи и заправку/масло/соль.',
  '- Суп: бульон, мясо, картофель/крупа/лапша, зажарка/жир.',
  '- Если в кадре/тексте несколько блюд и напиток (например, плов + салат + кола) — каждый значимый элемент включи в components.',
  'КАЛИБРОВКА ПО ФОТО: если видны вилка, ложка, рука, стакан или край тарелки — используй их как эталон масштаба. Всегда указывай реалистичный диапазон веса gramsRange (min–max) и честный confidence (high/medium/low) + confidencePct (0–100). В confidenceNote кратко объясни, на чём основан расчёт и где допущение (например, скрытое масло).',
  'ЕСЛИ фото НЕ содержит еду (или неразборчивое): честно укажи dishName: "Еда не распознана", confidence: "low", confidencePct: 0, estimatedGrams: 0, gramsRange: {min: 0, max: 0}, components: [], все totals = 0, tier: "B", bloatRisk: "low", extraWaterMl: 0, advice с просьбой переснять блюдо или описать текстом.',
  'ПРОВЕРКА АРИФМЕТИКИ: сумма граммов components должна примерно совпадать с estimatedGrams; суммы kcal, protein, fat, carbs из components должны совпадать с totals (допускается лёгкая погрешность округления до 1%).',
  'ОЦЕНКА НАТРИЯ И ОТЁКА (bloatRisk): учитывай скрытую соль (кафе/столовая/фастфуд/соусы/маринады/выпечка содержат больше натрия, чем домашнее без соли), быстрые углеводы (1 г гликогена держит ~3 г воды). Тиры NetGuard:',
  '- S: чистый белок/овощи/минимум соли и быстрых углей, почти нулевой риск отёка',
  '- A: сбалансированная домашняя база (крупа/картофель + белок + овощи, умеренное масло и соль)',
  '- B: плотная рабочая еда, средний объём быстрых углей или масла (например, домашний плов, лагман, паста)',
  '- C: много натрия/жира/белого теста (шаурма, жирный плов из кафе, солёное, выпечка, жареное)',
  '- F: сладкие напитки, фастфуд с трансжирами, десерты/чипсы/переработанное мясо с очень высоким риском отёка и сахара.',
].join('\n');

export interface FoodScanRequestPayload {
  imageBase64?: unknown;
  mimeType?: unknown;
  description?: unknown;
  cuisine?: unknown;
  plateSize?: unknown;
  oilLevel?: unknown;
  deepMode?: unknown;
}

const CUISINE_LABELS: Record<CuisineContext, string> = {
  home: 'Домашнее приготовление (обычно меньше соли и масла, чем в кафе)',
  cafe: 'Столовая / кафе / ресторан (обычно больше скрытого масла и соли)',
  fastfood: 'Фастфуд / доставка (высокое содержание натрия, соусов и жира)',
};

const PLATE_LABELS: Record<PlateSizeContext, string> = {
  small: 'Маленькая тарелка (~18 см)',
  medium: 'Обычная тарелка (~24 см)',
  large: 'Глубокая / большая тарелка (~28 см)',
};

const OIL_LABELS: Record<OilLevelContext, string> = {
  minimal: 'Без масла или минимум',
  medium: 'Среднее количество масла / соуса',
  heavy: 'Жирное блюдо / много масла или соуса',
};

export function sanitizeFoodContext(body: FoodScanRequestPayload): {
  cuisine?: CuisineContext;
  plateSize?: PlateSizeContext;
  oilLevel?: OilLevelContext;
  description: string;
} {
  const cuisine =
    typeof body.cuisine === 'string' && ALLOWED_CUISINES.has(body.cuisine as CuisineContext)
      ? (body.cuisine as CuisineContext)
      : undefined;
  const plateSize =
    typeof body.plateSize === 'string' && ALLOWED_PLATE_SIZES.has(body.plateSize as PlateSizeContext)
      ? (body.plateSize as PlateSizeContext)
      : undefined;
  const oilLevel =
    typeof body.oilLevel === 'string' && ALLOWED_OIL_LEVELS.has(body.oilLevel as OilLevelContext)
      ? (body.oilLevel as OilLevelContext)
      : undefined;
  const rawDesc = typeof body.description === 'string' ? body.description.trim() : '';
  const description = rawDesc.slice(0, 600);
  return { cuisine, plateSize, oilLevel, description };
}

export function buildFoodScanPrompt(input: {
  hasImage: boolean;
  description: string;
  cuisine?: CuisineContext;
  plateSize?: PlateSizeContext;
  oilLevel?: OilLevelContext;
}): string {
  const parts: string[] = [];
  if (input.hasImage) {
    parts.push('Оцени приём пищи на приложенном изображении.');
  } else {
    parts.push('Фото не приложено — выполни оценку по текстовому описанию пользователя.');
  }

  if (input.description) {
    parts.push(`Описание/уточнение пользователя: ${input.description}`);
  }
  if (input.cuisine) {
    parts.push(`Тип кухни: ${CUISINE_LABELS[input.cuisine]}`);
  }
  if (input.plateSize) {
    parts.push(`Размер тарелки (ориентир масштаба): ${PLATE_LABELS[input.plateSize]}`);
  }
  if (input.oilLevel) {
    parts.push(`Масло / соус: ${OIL_LABELS[input.oilLevel]}`);
  }

  parts.push(
    'Выполни обязательную декомпозицию на компоненты (включая скрытое масло/соус), проверь сумму БЖУ и ккал, оцени натрий, риск отёка и NetGuard Tier.',
  );
  return parts.join('\n');
}
