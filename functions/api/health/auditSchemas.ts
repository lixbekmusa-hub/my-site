/**
 * Shared schemas, system instructions, and resilient JSON parser for the
 * 2-phase Cyber-Oracle Deep Biometric Audit (used by both Express server.ts
 * and Cloudflare Worker functions/api/health/face-audit.ts).
 */

export const DEEP_AUDIT_MODEL = 'gemini-helium' as const;
export const FAST_PING_MODEL = 'gemini-3.5-flash-lite' as const;

export const DEFICIENCY_ZONE_IDS = [
  'orbital',
  'midface_edema',
  'jawline_ramus',
  'chin_projection',
  'neck_fhp',
  'skin_dermal',
  'asymmetry',
] as const;

export const PHASE1_SCHEMA = {
  type: 'object',
  properties: {
    currentScore: { type: 'number', description: 'Строгий честный комплексный балл от 1.0 до 10.0 с учётом штрафа за слабые звенья.' },
    potentialScore: { type: 'number', description: 'Реалистичный потолок soft-maxing (текущий балл + 0.3…0.8, максимум +1.0 только при сильных отёках/лишнем весе).' },
    currentTier: {
      type: 'string',
      enum: ['Sub 3', 'Sub 5', 'LTN', 'MTN', 'HTN', 'Chad', 'True Adam'],
    },
    potentialTier: {
      type: 'string',
      enum: ['Sub 3', 'Sub 5', 'LTN', 'MTN', 'HTN', 'Chad', 'True Adam'],
    },
    confidence: { type: 'number', description: 'Уверенность 0–100%. Если передан 1/3 ракурс (только фас) — строго 35–48%, 2/3 — до 72%, 3/3 — 85–95%.' },
    focalLengthWarning: {
      type: 'string',
      description: 'Помехи кадра: фокусное расстояние, свет, наушники, тени, наклон (или пустая строка).',
    },
    summary: {
      type: 'string',
      description: 'Краткий строгий вердикт (2–3 предложения): главные плюсы и лимитирующие факторы.',
    },
    morphologyBreakdown: {
      type: 'object',
      properties: {
        facialThirds: { type: 'string' },
        canthalTilt: { type: 'string' },
        gonialAngleEst: { type: 'string' },
        fwhrRatio: { type: 'string' },
      },
      required: ['facialThirds', 'canthalTilt', 'gonialAngleEst', 'fwhrRatio'],
    },
    metrics: {
      type: 'array',
      description: 'Ровно 6 числовых шкал: debloat, jawline_ramus, orbital_vector, midface, neck_cervical, dermal_matrix.',
      items: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            enum: ['debloat', 'jawline_ramus', 'orbital_vector', 'midface', 'neck_cervical', 'dermal_matrix'],
          },
          name: { type: 'string' },
          score: { type: 'number' },
          status: { type: 'string', enum: ['good', 'warning', 'danger'] },
          findings: { type: 'string' },
        },
        required: ['id', 'name', 'score', 'status', 'findings'],
      },
    },
    deficiencyZones: {
      type: 'array',
      description: 'Привязка выявленных недостатков к анатомическим 3D-зонам лица (2–6 элементов).',
      items: {
        type: 'object',
        properties: {
          zone: {
            type: 'string',
            enum: ['orbital', 'midface_edema', 'jawline_ramus', 'chin_projection', 'neck_fhp', 'skin_dermal', 'asymmetry'],
          },
          priority: {
            type: 'string',
            enum: ['critical', 'moderate', 'minor'],
          },
          title: { type: 'string' },
          reason: { type: 'string' },
          mechanism: { type: 'string' },
          fix: { type: 'string' },
        },
        required: ['zone', 'priority', 'title', 'reason', 'mechanism', 'fix'],
      },
    },
  },
  required: [
    'currentScore',
    'potentialScore',
    'currentTier',
    'potentialTier',
    'confidence',
    'focalLengthWarning',
    'summary',
    'morphologyBreakdown',
    'metrics',
    'deficiencyZones',
  ],
} as const;

export const PHASE2_SCHEMA = {
  type: 'object',
  properties: {
    deepAnalysis: {
      type: 'object',
      properties: {
        boneVsFat: { type: 'string' },
        fluidRetentionEtiology: { type: 'string' },
        postureImpact: { type: 'string' },
      },
      required: ['boneVsFat', 'fluidRetentionEtiology', 'postureImpact'],
    },
    systemDiagnostics: {
      type: 'array',
      description: 'Ровно 4 системы: Лимфа / Отёки, Кость / Мышцы, Осанка / Шея, Кожа / Уход.',
      items: {
        type: 'object',
        properties: {
          system: { type: 'string' },
          cause: { type: 'string' },
          mechanism: { type: 'string' },
          fix: { type: 'string' },
        },
        required: ['system', 'cause', 'mechanism', 'fix'],
      },
    },
    ascendPrescription: {
      type: 'array',
      description: '4 протокола исправления со сроками: 0–72 ч, 2–6 нед., 1–4 нед., повторный замер.',
      items: {
        type: 'object',
        properties: {
          target: { type: 'string' },
          timeframe: { type: 'string' },
          protocol: { type: 'string' },
          impact: { type: 'string' },
        },
        required: ['target', 'timeframe', 'protocol', 'impact'],
      },
    },
    groomingAdvice: {
      type: 'object',
      description: 'Персональные рекомендации по причёске, бороде и бровям под 3D-форму лица.',
      properties: {
        hairstyle: { type: 'string' },
        beard: { type: 'string' },
        eyebrows: { type: 'string' },
      },
      required: ['hairstyle', 'beard', 'eyebrows'],
    },
  },
  required: ['deepAnalysis', 'systemDiagnostics', 'ascendPrescription', 'groomingAdvice'],
} as const;

export const PHASE1_SYSTEM_INSTRUCTION = [
  'Ты — безжалостно честный челюстно-лицевой морфолог и биометрический аналитик (Фаза 1: Strict Biometric Scoring Engine — 1–3 ракурса).',
  'Отвечай исключительно на русском языке строго валидным JSON по схеме. Без Markdown и воды. Это эстетический и бытовой чек-ин, НЕ медицинский диагноз.',
  'ЗАПРЕТ ЛЕСТИ И СГЛАЖИВАНИЯ: категорически запрещено использовать фразы «неплохой базовый», «достаточно хороший», «в целом нормально», «хороший потенциал», «симпатичный», «крепкая база» на слабых или средних лицах. Называй дефекты прямо, точно и холодно.',
  'ПРИОРИТЕТ ВИЗУАЛЬНОЙ ПРАВДЫ: сначала оценивай реальные фотографии глазами. Если 3D-метрики MediaPipe (biometrics3D) противоречат фото, искажены близкой камерой (lensDistortionFlag), прищуром (squintDetected / canthalValid=false), наклоном головы или тенями — ИГНОРИРУЙ искажённые числа датчика и доверяй только тому, что видно на снимке.',
  'Сопоставляй данные ВСЕХ переданных ракурсов: по FRONT оценивай симметрию, кожу, акне/поры/покраснения, круги под глазами, отёки щёк; по LEFT и RIGHT — реальный гониальный угол, проекцию подбородка, рецессию и FHP. Если какой-то ракурс отсутствует, прямо отметь это в focalLengthWarning и НЕ додумывай скрытый профиль.',
  'Оцени ровно 6 шкал по ВСЕЙ строгой шкале 1.0–10.0 (используй диапазон 1.0–3.5 для реально слабых зон, без «пола» 4.5!):',
  '1) debloat — Отёки и водный баланс',
  '2) jawline_ramus — Костный каркас и гониальный угол',
  '3) orbital_vector — Периорбитальная зона (круги, провалы, склера, кантус; если прищур — НЕ награждать позитивным кантусом!)',
  '4) midface — Симметрия и пропорции средней трети (длинная средняя треть >39% резко снижает балл)',
  '5) neck_cervical — Ось шеи (C1–C7) и осанка',
  '6) dermal_matrix — Реальное состояние кожи (акне, поры, покраснения, неровный тон, текстура; НЕ прощать из-за «хорошего света»)',
  'ПРАВИЛО СЛАБОГО ЗВЕНА (BOTTLENECK): нельзя считать currentScore мягким средним арифметическим! Если 1–2 ключевые зоны провалены (<3.5, например dermal_matrix 2.4 и orbital_vector 2.8), они ОБЯЗАНЫ резко тянуть общий балл вниз — отсутствие отёка НЕ маскирует плохую кожу, проваленные глаза или слабую челюсть.',
  'status: >=6.5 "good", 4.8..6.4 "warning", <4.8 "danger".',
  'ЕДИНАЯ СТРОГАЯ ШКАЛА ТИРОВ: 1.0–2.9 Sub 3 | 3.0–3.9 Sub 5 | 4.0–4.7 LTN | 4.8–5.4 MTN (50-й перцентиль!) | 5.5–6.4 HTN | 6.5–7.9 Chad | 8.0–10.0 True Adam.',
  'ПОТОЛОК ПОТЕНЦИАЛА (soft-maxing): бытовой уход, сон, вода и осанка дают максимум +0.3…+0.8 балла (до +1.0 ИСКЛЮЧИТЕЛЬНО при выраженных отёках/лишнем весе debloat <4.0). ЗАПРЕЩЕНО рисовать фантастический скачок вроде 5.2 → 6.4 или 3.2 → 6.0.',
  'ЖЁСТКИЙ ЛИМИТ CONFIDENCE: если загружен только 1/3 ракурс (только фас) — confidence строго 35–48% (НИКОГДА не 68%+). 2/3 ракурса — максимум 72%. Полный 3/3 сет — 85–95%.',
  'Заполни deficiencyZones (2–6 зон из списка orbital, midface_edema, jawline_ramus, chin_projection, neck_fhp, skin_dermal, asymmetry) с приоритетом critical | moderate | minor и цепочкой reason → mechanism → fix (кратко, жёстко, по делу).',
].join('\n');

export const PHASE2_SYSTEM_INSTRUCTION = [
  'Ты — строгий эксперт по физиологии осанки, лимфодренажу, дерматологии и эстетическому грумингу (Фаза 2: Deep Corrective Protocol — 1–3 ракурса).',
  'На входе переданы 1–3 свежих ракурса (FRONT / LEFT / RIGHT), готовые оценки Фазы 1, deficiencyZones и (если есть) 3D-геометрия biometrics3D. Отвечай строго валидным JSON на русском языке без Markdown. Это эстетический и бытовой чек-ин, НЕ медицинский диагноз.',
  'ЗАПРЕТ ЛЕСТИ: никаких фраз вроде «неплохой базовый», «в целом нормально», «хороший потенциал». Говори прямо, какие проблемы обратимы бытовым soft-maxing (+0.3…+0.8 макс.), а какие являются жёстким костным лимитом.',
  'При расхождении визуального фото с biometrics3D ВСЕГДА доверяй фотографии.',
  'Обязательно связывай наблюдения с конкретными ракурсами (фас / левый / правый профиль). Заполни deepAnalysis (boneVsFat, fluidRetentionEtiology, postureImpact) — кратко, предметно, без воды.',
  'Заполни systemDiagnostics ровно 4 элементами: «Лимфа / Отёки», «Кость / Мышцы», «Осанка / Шея», «Кожа / Уход» по схеме Причина → Механизм → Фикс.',
  'Заполни ascendPrescription ровно 4 безопасными бытовыми протоколами со сроками (timeframe):',
  '1) 0–72 часа — De-Bloat и лимфодренаж (калий из еды, вода, меньше натрия вечером, контраст, сон)',
  '2) 2–6 недель — Осанка FHP, шея и жевательный баланс (Chin Tucks, расслабление ГКСМ, контроль зажима челюсти по blendshapes, спокойная позиция языка)',
  '3) 1–4 недели — Кожа и уход (мягкое очищение, увлажнение, SPF, сон 7.5–8.5 ч; при выраженном акне/воспалении — визит к дерматологу)',
  '4) Повторный замер — калибровка света, дистанции 1.5 м и всех 3 ракурсов (фас, лево, право).',
  'Заполни groomingAdvice (hairstyle, beard, eyebrows) строго под реальную форму лица с фото и честную маскировку слабых зон.',
].join('\n');

export const COMPARE_SCHEMA = {
  type: 'object',
  properties: {
    verdict: {
      type: 'string',
      enum: ['improved', 'no_change', 'regressed', 'inconclusive'],
    },
    headline: {
      type: 'string',
      description: 'Краткий честный заголовок итога (1 предложение).',
    },
    confidence: {
      type: 'number',
      description: 'Уверенность сравнения от 0 до 100 (%). Снижать при разном свете/угле.',
    },
    shootingConditions: {
      type: 'object',
      properties: {
        comparable: { type: 'boolean' },
        lightingDeltaNote: { type: 'string' },
        poseDeltaNote: { type: 'string' },
        warning: { type: 'string' },
      },
      required: ['comparable', 'lightingDeltaNote', 'poseDeltaNote', 'warning'],
    },
    overallScoreBefore: { type: 'number' },
    overallScoreAfter: { type: 'number' },
    deltaScore: { type: 'number' },
    summary: {
      type: 'string',
      description: 'Честное резюме прогресса на 2–3 предложения без лести.',
    },
    metricsDelta: {
      type: 'array',
      description: 'Сравнение 6 шкал: debloat, jawline_ramus, orbital_vector, midface, neck_cervical, dermal_matrix.',
      items: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            enum: ['debloat', 'jawline_ramus', 'orbital_vector', 'midface', 'neck_cervical', 'dermal_matrix'],
          },
          name: { type: 'string' },
          beforeScore: { type: 'number' },
          afterScore: { type: 'number' },
          delta: { type: 'number' },
          status: { type: 'string', enum: ['improved', 'stable', 'worsened'] },
          observation: { type: 'string' },
        },
        required: ['id', 'name', 'beforeScore', 'afterScore', 'delta', 'status', 'observation'],
      },
    },
    keyChanges: {
      type: 'array',
      description: '3–5 конкретных визуальных изменений между кадрами.',
      items: {
        type: 'object',
        properties: {
          area: { type: 'string' },
          change: { type: 'string' },
          likelyCause: { type: 'string' },
        },
        required: ['area', 'change', 'likelyCause'],
      },
    },
    nextSteps: {
      type: 'array',
      description: '3 практических шага до следующего чек-ина.',
      items: { type: 'string' },
    },
  },
  required: [
    'verdict',
    'headline',
    'confidence',
    'shootingConditions',
    'overallScoreBefore',
    'overallScoreAfter',
    'deltaScore',
    'summary',
    'metricsDelta',
    'keyChanges',
    'nextSteps',
  ],
} as const;

export const COMPARE_SYSTEM_INSTRUCTION = [
  'Ты — безжалостно честный эксперт по биометрии лица и строгий верификатор прогресса на 6 фото (2 дня × 3 ракурса: «ДЕНЬ ДО» vs «ДЕНЬ ПОСЛЕ»).',
  'На вход переданы промаркированные снимки: BEFORE_FRONT, BEFORE_LEFT, BEFORE_RIGHT (День ДО) и AFTER_FRONT, AFTER_LEFT, AFTER_RIGHT (День ПОСЛЕ). Если часть ракурсов отсутствует — обязательно укажи это в shootingConditions.warning и жёстко обрежь confidence (при 1/3 паре фас-фас не выше 48%, при 2/3 — не выше 72%, при 6/6 — до 95%).',
  'Отвечай исключительно на русском языке строго валидным JSON по схеме. Без Markdown и лести. ЗАПРЕЩЕНЫ фразы «неплохой базовый», «достаточно хороший», «в целом нормально». Это эстетический и бытовой чек-ин, НЕ медицинский диагноз.',
  'ПРИОРИТЕТ ВИЗУАЛЬНОЙ ПРАВДЫ: если 3D-данные датчика искажены прищуром, наклоном или широким углом — доверяй только фотографиям.',
  'СНАЧАЛА проверь сопоставимость условий съёмки (свет, тени, угол камеры, наклон/поворот головы, фокусное расстояние). Отличай реальный прогресс от игры света, мимики и прищура! Если свет отличается (>20%) или углы >6°, честно снизь confidence, укажи shootingConditions.comparable = false и предупреждение. При критической несопоставимости используй verdict: "inconclusive".',
  'Сравнивай реальные изменения строго по шкале 1.0–10.0 с правилом слабого звена (проваленная кожа <3.5 или орбиты <3.5 резко тянут общий балл вниз; 1.0–2.9 Sub 3 | 3.0–3.9 Sub 5 | 4.0–4.7 LTN | 4.8–5.4 MTN | 5.5–6.4 HTN | 6.5–7.9 Chad | 8.0–10.0 True Adam).',
  'Выдай честные оценки ДО и ПОСЛЕ, deltaScore = after - before, 6 строк metricsDelta, 3–5 ключевых изменений (keyChanges) с указанием ракурса и 3 конкретных шага (nextSteps).',
].join('\n');

/**
 * Resilient JSON parser: strips markdown fences, extracts outer JSON object,
 * removes trailing commas, and attempts lightweight bracket closure if truncated.
 */
export function repairAndParseJson(raw: string): { ok: true; value: unknown; repaired: boolean } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Пустой ответ модели.' };
  }

  try {
    return { ok: true, value: JSON.parse(trimmed) as unknown, repaired: false };
  } catch {
    // Continue to repair
  }

  let candidate = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBrace = candidate.indexOf('{');
  if (firstBrace > 0) {
    candidate = candidate.slice(firstBrace);
  }
  const lastBrace = candidate.lastIndexOf('}');
  if (lastBrace > 0 && lastBrace < candidate.length - 1) {
    candidate = candidate.slice(0, lastBrace + 1);
  }

  candidate = candidate.replace(/,\s*([}\]])/g, '$1');

  try {
    return { ok: true, value: JSON.parse(candidate) as unknown, repaired: true };
  } catch {
    let fixed = candidate;
    let inString = false;
    let escaped = false;
    const stack: string[] = [];

    for (let i = 0; i < fixed.length; i += 1) {
      const ch = fixed[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === '{') stack.push('}');
      else if (ch === '[') stack.push(']');
      else if (ch === '}' || ch === ']') {
        if (stack.length > 0 && stack[stack.length - 1] === ch) stack.pop();
      }
    }

    if (inString) fixed += '"';
    fixed = fixed.replace(/,\s*$/, '');
    while (stack.length > 0) {
      fixed += stack.pop();
    }
    fixed = fixed.replace(/,\s*([}\]])/g, '$1');

    try {
      return { ok: true, value: JSON.parse(fixed) as unknown, repaired: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'SyntaxError';
      return { ok: false, error: `Ошибка разбора JSON: ${msg}` };
    }
  }
}

export function extractGeminiError(err: unknown): { status: number; code: string; message: string; retryable: boolean } {
  let status = 502;
  let code = 'UPSTREAM_ERROR';
  const rawMessage = err instanceof Error ? err.message : 'Неизвестная ошибка Gemini API';

  if (err && typeof err === 'object') {
    const rec = err as { status?: unknown; code?: unknown; response?: { status?: unknown } };
    if (typeof rec.status === 'number') status = rec.status;
    else if (typeof rec.response?.status === 'number') status = rec.response.status;
    if (typeof rec.code === 'string') code = rec.code;
  }

  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(rawMessage)) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: `429 Rate Limit: превышен лимит запросов Gemini API. ${rawMessage}`,
      retryable: true,
    };
  }
  if (status === 404 || /NOT_FOUND|model.*not found|invalid model/i.test(rawMessage)) {
    return {
      status: 404,
      code: 'NOT_FOUND',
      message: `404 Invalid Model ID: модель не найдена в API (${DEEP_AUDIT_MODEL}). ${rawMessage}`,
      retryable: false,
    };
  }
  if (status === 400 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(rawMessage)) {
    return {
      status: status === 403 ? 403 : 400,
      code: status === 403 ? 'PERMISSION_DENIED' : 'API_KEY_INVALID',
      message: `${status} Auth Error: проверьте GEMINI_API_KEY в Settings > Secrets. ${rawMessage}`,
      retryable: false,
    };
  }
  if (status === 504 || /timeout|ETIMEDOUT|DEADLINE_EXCEEDED/i.test(rawMessage)) {
    return {
      status: 504,
      code: 'DEADLINE_EXCEEDED',
      message: `504 Upstream Timeout: ${rawMessage}`,
      retryable: true,
    };
  }

  const retryable = status === 500 || status === 502 || status === 503 || status === 504;
  return { status, code, message: `${status} ${code}: ${rawMessage}`, retryable };
}
