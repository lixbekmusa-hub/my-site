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
    defectChecklist: {
      type: 'object',
      description: 'Сначала заполни чек-лист реальных визуальных дефектов ПО ПИКСЕЛЯМ ФОТО (до выставления оценок!).',
      properties: {
        eyes: {
          type: 'object',
          properties: {
            severity: { type: 'string', enum: ['none', 'mild', 'moderate', 'severe'] },
            evidence: { type: 'string' },
          },
          required: ['severity', 'evidence'],
        },
        midface: {
          type: 'object',
          properties: {
            severity: { type: 'string', enum: ['none', 'mild', 'moderate', 'severe'] },
            evidence: { type: 'string' },
          },
          required: ['severity', 'evidence'],
        },
        jawChin: {
          type: 'object',
          properties: {
            severity: { type: 'string', enum: ['none', 'mild', 'moderate', 'severe'] },
            evidence: { type: 'string' },
          },
          required: ['severity', 'evidence'],
        },
        skin: {
          type: 'object',
          properties: {
            severity: { type: 'string', enum: ['none', 'mild', 'moderate', 'severe'] },
            evidence: { type: 'string' },
          },
          required: ['severity', 'evidence'],
        },
        edemaFat: {
          type: 'object',
          properties: {
            severity: { type: 'string', enum: ['none', 'mild', 'moderate', 'severe'] },
            evidence: { type: 'string' },
          },
          required: ['severity', 'evidence'],
        },
        symmetry: {
          type: 'object',
          properties: {
            severity: { type: 'string', enum: ['none', 'mild', 'moderate', 'severe'] },
            evidence: { type: 'string' },
          },
          required: ['severity', 'evidence'],
        },
      },
      required: ['eyes', 'midface', 'jawChin', 'skin', 'edemaFat', 'symmetry'],
    },
    metrics: {
      type: 'array',
      description: 'Ровно 6 числовых шкал (строго согласованных с defectChecklist): debloat, jawline_ramus, orbital_vector, midface, neck_cervical, dermal_matrix.',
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
    currentScore: { type: 'number', description: 'Строгий честный комплексный балл от 1.0 до 10.0 с жёстким потолком по слабому звену (не выше +0.6 от минимума при 2+ слабых зонах).' },
    potentialScore: { type: 'number', description: 'Реалистичный потолок soft-maxing (текущий балл + 0.3…0.8, максимум +1.0 только при debloat < 4.0).' },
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
    'defectChecklist',
    'metrics',
    'currentScore',
    'potentialScore',
    'currentTier',
    'potentialTier',
    'confidence',
    'focalLengthWarning',
    'summary',
    'morphologyBreakdown',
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
  'ПОРЯДОК ЗАПОЛНЕНИЯ: СНАЧАЛА честно заполни defectChecklist (eyes, midface, jawChin, skin, edemaFat, symmetry) строго по пикселям фотографий с конкретными доказательствами; затем выстави 6 шкал metrics, строго согласованных с defectChecklist; только ПОСЛЕ этого рассчитай currentScore.',
  'ЗАПРЕТ ЛЕСТИ И СГЛАЖИВАНИЯ: категорически запрещено использовать фразы «неплохой базовый», «достаточно хороший», «в целом нормально», «хороший потенциал», «симпатичный», «крепкая база» на слабых или средних лицах. Называй дефекты прямо, точно и холодно.',
  'ПРИОРИТЕТ ВИЗУАЛЬНОЙ ПРАВДЫ И СИНХРОНИЗАЦИЯ С 3D: тебе передаётся откалиброванная сводка 3D-метрик (calibrated3D) с пометкой достоверности (confidence %) по каждой оси. На надёжных осях (confidence ≥70%) держи свою оценку согласованной с геометрией в пределах ±0.4–0.6 балла. Если ось помечена unreliable / низким confidence (тёмный кадр, шум, прищур, наклон головы, точка 10 для верхней трети) — ИГНОРИРУЙ её число и оценивай ТОЛЬКО глазами по фотографии.',
  'Сопоставляй данные ВСЕХ переданных ракурсов: по FRONT оценивай симметрию, кожу, акне/поры/покраснения, круги под глазами, отёки щёк; по LEFT и RIGHT — реальный гониальный угол, проекцию подбородка, рецессию и FHP. Если какой-то ракурс отсутствует, прямо отметь это в focalLengthWarning и НЕ додумывай скрытый профиль.',
  'Оцени ровно 6 шкал по ВСЕЙ строгой шкале 1.0–10.0 (используй диапазон 1.0–3.5 для реально слабых зон, без «пола» 4.5, но и НЕ заваливай нормальные средние лица!):',
  '1) debloat — Отёки и водный баланс (отсутствие отёка даёт ~5.0–6.2, но НЕ спасает слабую кость/кожу/глаза!)',
  '2) jawline_ramus — Костный каркас и гониальный угол',
  '3) orbital_vector — Периорбитальная зона (круги, провалы, склера, кантус; при прищуре — НЕ награждать позитивным кантусом и НЕ обнулять лицо!)',
  '4) midface — Пропорции средней и нижней трети (оценивай прежде всего отношение нижней трети к средней — идеал ~1.0–1.10; короткий лоб на фото часто артефакт линии волос!)',
  '5) neck_cervical — Ось шеи (C1–C7) и осанка',
  '6) dermal_matrix — Реальное состояние кожи (акне, поры, покраснения, неровный тон; не путай ISO-шум или тень веб-камеры с плохой кожей!)',
  'ЯКОРНАЯ РУБРИКА (ANCHOR RUBRIC — ЕДИНАЯ ШКАЛА ТИРОВ):',
  '• 1.0–2.9 (Sub 3): 3+ выраженных дефекта (тяжёлая кожа/акне, сильные провалы или негативный кантус, явная рецессия/слабый овал, сильная асимметрия).',
  '• 3.0–3.9 (Sub 5): 2–3 заметных минуса (например, проблемная кожа + слабая челюсть или усталые орбиты), лицо ниже среднего.',
  '• 4.0–4.7 (LTN): 1–2 слабые зоны без катастрофических провалов, ниже 50-го перцентиля.',
  '• 4.8–5.4 (MTN): реально среднее гармоничное лицо (50-й перцентиль!), без серьёзных провалов в ключевых зонах.',
  '• 5.5–6.4 (HTN): заметно выше среднего, чёткий каркас, чистая кожа, нет слабых звеньев <4.5.',
  '• 6.5–7.9 (Chad): редкий модельный уровень без провалов; 8.0–10.0 (True Adam): исключительная редкость.',
  'ПРАВИЛО СЛАБОГО ЗВЕНА (HARD BOTTLENECK): нельзя считать currentScore мягким средним! Если 1 ключевая зона (jawline_ramus, orbital_vector, midface, dermal_matrix) <3.6 — итог НЕ выше min + 1.1; если 2+ ключевых зоны <3.6 — итог НЕ выше min + 0.6. При 3+ moderate/severe пунктах в defectChecklist итог НЕ может превышать 4.3!',
  'status: >=6.5 "good", 4.8..6.4 "warning", <4.8 "danger".',
  'ПОТОЛОК ПОТЕНЦИАЛА (soft-maxing): бытовой уход, сон, вода и осанка дают максимум +0.3…+0.8 балла (до +1.0 ИСКЛЮЧИТЕЛЬНО при debloat <4.0). ЗАПРЕЩЕНО рисовать фантастический скачок вроде 5.2 → 6.4 или 3.2 → 6.0.',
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
  'ПРИОРИТЕТ ВИЗУАЛЬНОЙ ПРАВДЫ: сырые данные датчика — НЕКАЛИБРОВАННЫЕ. Доверяй ТОЛЬКО пикселям фотографий.',
  'СНАЧАЛА проверь сопоставимость условий съёмки (свет, тени, угол камеры, наклон/поворот головы, фокусное расстояние). Отличай реальный прогресс от игры света, мимики и прищура! Если свет отличается (>20%) или углы >6°, честно снизь confidence, укажи shootingConditions.comparable = false и предупреждение. При критической несопоставимости используй verdict: "inconclusive".',
  'ЯКОРНАЯ РУБРИКА: 1.0–2.9 Sub 3 (3+ выраженных дефекта) | 3.0–3.9 Sub 5 (2–3 заметных минуса) | 4.0–4.7 LTN (ниже среднего) | 4.8–5.4 MTN (50-й перцентиль) | 5.5–6.4 HTN (выше среднего без провалов) | 6.5–7.9 Chad | 8.0–10.0 True Adam.',
  'HARD BOTTLENECK: если 1 ключевая зона (jawline_ramus, orbital_vector, midface, dermal_matrix) <3.5 — общий балл НЕ выше min + 1.1; если 2+ <3.5 — НЕ выше min + 0.6. Отсутствие отёка НЕ маскирует плохую кожу, орбиты или челюсть.',
  'Выдай честные оценки ДО и ПОСЛЕ, deltaScore = after - before, 6 строк metricsDelta, 3–5 ключевых изменений (keyChanges) с указанием ракурса и 3 конкретных шага (nextSteps).',
].join('\n');

/**
 * Strips `<think>...</think>` / `<reasoning>...</reasoning>` blocks and markdown code fences,
 * then extracts the outermost JSON container (`{...}` or `[...]`).
 */
function extractJsonContainer(raw: string): string {
  let text = raw
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .replace(/<reasoning\b[^>]*>[\s\S]*?<\/reasoning>/gi, '')
    .replace(/^\s*```(?:json|jsonc|js|javascript)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();

  // If a markdown fenced block sits inside prose, prefer the fenced body
  const fencedMatch = text.match(/```(?:json|jsonc)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1] && /[{[]/.test(fencedMatch[1])) {
    text = fencedMatch[1].trim();
  }

  // Handle unclosed <think> if JSON clearly starts after it
  if (/^<think\b/i.test(text) && text.includes('{')) {
    const braceAfterThink = text.indexOf('{');
    text = text.slice(braceAfterThink);
  }

  const firstObj = text.indexOf('{');
  const firstArr = text.indexOf('[');
  let start = -1;
  if (firstObj === -1) start = firstArr;
  else if (firstArr === -1) start = firstObj;
  else start = Math.min(firstObj, firstArr);

  if (start > 0) {
    text = text.slice(start);
  }

  // Trim trailing chatter after the matching outer closer when balanced
  if (text.startsWith('{') || text.startsWith('[')) {
    const open = text[0];
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inStr = false;
    let strQuote = '"';
    let esc = false;
    let endIdx = -1;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (inStr) {
        if (ch === '\\') esc = true;
        else if (ch === strQuote) inStr = false;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inStr = true;
        strQuote = ch;
        continue;
      }
      if (ch === open) depth += 1;
      else if (ch === close) {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx !== -1 && endIdx < text.length - 1) {
      text = text.slice(0, endIdx + 1);
    }
  }

  return text.trim();
}

/**
 * Normalizes JS-like relaxed JSON into strict RFC 8259 JSON without mutating
 * valid characters inside already double-quoted strings:
 * - removes // and /* *\/ comments outside strings
 * - converts single-quoted keys/strings to double-quoted strings
 * - quotes unquoted object property names (`{ key: ... }` -> `{ "key": ... }`)
 * - escapes raw newlines/tabs inside string literals
 * - strips trailing commas before `}` or `]`
 */
function normalizeRelaxedJson(input: string): string {
  let out = '';
  let i = 0;
  const len = input.length;
  let expectingKey = false;
  const containerStack: Array<'{' | '['> = [];

  const peekNextNonWs = (from: number): string => {
    let j = from;
    while (j < len && /\s/.test(input[j])) j += 1;
    return input[j] ?? '';
  };

  while (i < len) {
    const ch = input[i];

    // Comments outside strings
    if (ch === '/' && input[i + 1] === '/') {
      while (i < len && input[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && input[i + 1] === '*') {
      i += 2;
      while (i < len && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }

    // Double-quoted string: keep contents, escape raw control chars
    if (ch === '"') {
      out += '"';
      i += 1;
      while (i < len) {
        const sc = input[i];
        if (sc === '\\') {
          out += sc;
          if (i + 1 < len) {
            out += input[i + 1];
            i += 2;
          } else {
            i += 1;
          }
          continue;
        }
        if (sc === '"') {
          out += '"';
          i += 1;
          break;
        }
        if (sc === '\n') { out += '\\n'; i += 1; continue; }
        if (sc === '\r') { out += '\\r'; i += 1; continue; }
        if (sc === '\t') { out += '\\t'; i += 1; continue; }
        out += sc;
        i += 1;
      }
      expectingKey = false;
      continue;
    }

    // Single-quoted string -> double-quoted string (outside double quotes)
    if (ch === "'") {
      // Distinguish JS single-quoted string from apostrophe edge-cases
      out += '"';
      i += 1;
      while (i < len) {
        const sc = input[i];
        if (sc === '\\') {
          const next = input[i + 1];
          if (next === "'") {
            out += "'";
            i += 2;
            continue;
          }
          out += sc;
          if (next !== undefined) {
            out += next;
            i += 2;
          } else {
            i += 1;
          }
          continue;
        }
        if (sc === "'") {
          out += '"';
          i += 1;
          break;
        }
        if (sc === '"') { out += '\\"'; i += 1; continue; }
        if (sc === '\n') { out += '\\n'; i += 1; continue; }
        if (sc === '\r') { out += '\\r'; i += 1; continue; }
        if (sc === '\t') { out += '\\t'; i += 1; continue; }
        out += sc;
        i += 1;
      }
      expectingKey = false;
      continue;
    }

    if (ch === '{') {
      containerStack.push('{');
      expectingKey = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '[') {
      containerStack.push('[');
      expectingKey = false;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '}' || ch === ']') {
      if (containerStack.length > 0) containerStack.pop();
      expectingKey = false;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ',') {
      if (containerStack[containerStack.length - 1] === '{') {
        expectingKey = true;
      }
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ':') {
      expectingKey = false;
      out += ch;
      i += 1;
      continue;
    }

    // Unquoted object key: `{ summary: ... }` or `,\n  markerRange: ...`
    if (expectingKey && /[A-Za-z_$]/.test(ch)) {
      let j = i;
      while (j < len && /[A-Za-z0-9_$-]/.test(input[j])) j += 1;
      const ident = input.slice(i, j);
      const next = peekNextNonWs(j);
      if (next === ':') {
        out += `"${ident}"`;
        i = j;
        expectingKey = false;
        continue;
      }
    }

    // Special Python-like literals outside strings
    if (!expectingKey && /[A-Za-z]/.test(ch)) {
      let j = i;
      while (j < len && /[A-Za-z0-9_]/.test(input[j])) j += 1;
      const word = input.slice(i, j);
      if (word === 'True') { out += 'true'; i = j; continue; }
      if (word === 'False') { out += 'false'; i = j; continue; }
      if (word === 'None') { out += 'null'; i = j; continue; }
    }

    out += ch;
    i += 1;
  }

  return out.replace(/,\s*([}\]])/g, '$1');
}

function closeTruncatedJson(candidate: string): string {
  let fixed = candidate.trim();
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

  if (inString) {
    if (fixed.endsWith('\\')) fixed = fixed.slice(0, -1);
    fixed += '"';
  }
  fixed = fixed.replace(/,\s*$/, '');
  // Remove dangling trailing key without value (`"foo":` or `"foo"`)
  fixed = fixed.replace(/,\s*"[^"]*"\s*:\s*$/, '');
  fixed = fixed.replace(/,\s*"[^"]*"\s*$/, '');
  while (stack.length > 0) {
    const closer = stack.pop()!;
    fixed = fixed.replace(/,\s*$/, '');
    fixed += closer;
  }
  return fixed.replace(/,\s*([}\]])/g, '$1');
}

/**
 * Resilient JSON parser: strips `<think>` blocks & markdown fences, extracts outer JSON container,
 * repairs unquoted keys / single quotes / comments / raw control chars / trailing commas,
 * and attempts lightweight bracket closure if truncated.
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

  const extracted = extractJsonContainer(trimmed);
  const attempts: string[] = [
    extracted,
    extracted.replace(/,\s*([}\]])/g, '$1'),
    normalizeRelaxedJson(extracted),
    closeTruncatedJson(extracted.replace(/,\s*([}\]])/g, '$1')),
    closeTruncatedJson(normalizeRelaxedJson(extracted)),
  ];

  let lastErr = 'SyntaxError';
  const seen = new Set<string>();
  for (const cand of attempts) {
    if (!cand || seen.has(cand)) continue;
    seen.add(cand);
    try {
      return { ok: true, value: JSON.parse(cand) as unknown, repaired: true };
    } catch (err: unknown) {
      lastErr = err instanceof Error ? err.message : 'SyntaxError';
    }
  }

  return { ok: false, error: `Ошибка разбора JSON: ${lastErr}` };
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

/* -------------------------------------------------------------------------- */
/* Shared Server-Side Calibration Guards (mirrors src/services/strictCalibration.ts) */
/* Used by BOTH Cloudflare Worker (face-audit.ts) and Express server.ts       */
/* -------------------------------------------------------------------------- */

const SERVER_METRIC_WEIGHTS: Record<string, { w: number; core: boolean }> = {
  orbital_vector: { w: 0.22, core: true },
  eyes: { w: 0.22, core: true },
  jawline_ramus: { w: 0.24, core: true },
  jawline: { w: 0.24, core: true },
  midface: { w: 0.18, core: true },
  dermal_matrix: { w: 0.18, core: true },
  skin: { w: 0.18, core: true },
  debloat: { w: 0.10, core: false },
  neck_cervical: { w: 0.08, core: false },
  posture: { w: 0.08, core: false },
};

const CHECKLIST_TO_ZONE_KEY: Record<string, string> = {
  eyes: 'orbital',
  midface: 'midface_edema',
  jawChin: 'jawline_ramus',
  skin: 'skin_dermal',
  edemaFat: 'midface_edema',
  symmetry: 'asymmetry',
};

function srvClamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function srvRound1(val: number): number {
  if (!Number.isFinite(val)) return 1.0;
  return Math.round(val * 10) / 10;
}

function srvDeriveTier(score: number): string {
  const s = srvClamp(Number.isFinite(score) ? score : 1.0, 1.0, 10.0);
  if (s < 3.0) return 'Sub 3';
  if (s < 4.0) return 'Sub 5';
  if (s < 4.8) return 'LTN';
  if (s < 5.5) return 'MTN';
  if (s < 6.5) return 'HTN';
  if (s < 8.0) return 'Chad';
  return 'True Adam';
}

function srvStrictComposite(items: ReadonlyArray<{ id: string; score: number }>): number {
  const weighted = items
    .filter((m) => Number.isFinite(m.score))
    .map((m) => {
      const meta = SERVER_METRIC_WEIGHTS[m.id] ?? { w: 0.12, core: true };
      return { score: srvClamp(m.score, 1.0, 10.0), weight: meta.w, core: meta.core };
    });
  if (weighted.length === 0) return 1.0;

  const totalWeight = weighted.reduce((acc, item) => acc + item.weight, 0) || 1;
  let logSum = 0;
  let invSum = 0;
  let coreMin = 10;
  let weakCoreCount = 0;
  let bottleneckDrag = 0;
  let hasCore = false;

  for (const item of weighted) {
    const w = item.weight / totalWeight;
    logSum += w * Math.log(item.score);
    invSum += w / item.score;
    if (item.core) {
      hasCore = true;
      if (item.score < coreMin) coreMin = item.score;
      if (item.score < 3.6) {
        weakCoreCount += 1;
        bottleneckDrag += (3.6 - item.score) * 0.06;
      }
    }
  }

  let score = Math.exp(logSum) * 0.50 + (1 / Math.max(1e-6, invSum)) * 0.50;
  if (hasCore && coreMin < 3.0) bottleneckDrag += (3.0 - coreMin) * 0.08;
  if (weakCoreCount >= 2) bottleneckDrag += (weakCoreCount - 1) * 0.05;
  score -= Math.min(0.35, bottleneckDrag);

  if (hasCore && weakCoreCount >= 2) {
    score = Math.min(score, coreMin + 0.6);
  } else if (hasCore && weakCoreCount === 1) {
    score = Math.min(score, coreMin + 1.1);
  }

  return srvRound1(srvClamp(score, 1.0, 10.0));
}

function srvReconcileOverall(
  rawAi: number,
  metrics: ReadonlyArray<{ id: string; score: number }>,
  defectCount = 0,
): number {
  const clampedAi = srvClamp(Number.isFinite(rawAi) ? rawAi : 1.0, 1.0, 10.0);
  if (metrics.length === 0) return srvRound1(clampedAi);

  const strictComposite = srvStrictComposite(metrics);
  const weakSubCount = metrics.filter((m) => {
    const meta = SERVER_METRIC_WEIGHTS[m.id] ?? { w: 0.12, core: true };
    return meta.core && Number.isFinite(m.score) && m.score < 3.8;
  }).length;

  let capped = Math.min(clampedAi, srvRound1(strictComposite + 0.2));
  if ((defectCount >= 3 || weakSubCount >= 2) && capped > 4.3) {
    capped = Math.min(strictComposite, 4.3);
  }
  if (weakSubCount >= 2 && defectCount >= 4) {
    capped = Math.min(capped, strictComposite);
  }
  return srvRound1(srvClamp(capped, 1.0, 10.0));
}

/**
 * Enforces strict bottleneck cap, defect contradiction guard, potential ceiling,
 * and unified tier labels directly on the Phase 1 JSON before emitting SSE complete.
 */
export function enforceServerPhase1Calibration(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = { ...(raw as Record<string, unknown>) };

  const rawMetrics = Array.isArray(obj.metrics) ? obj.metrics : [];
  const cleanMetrics: Array<{ id: string; score: number }> = [];
  const normalizedMetrics = rawMetrics.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const m = { ...(entry as Record<string, unknown>) };
    const id = typeof m.id === 'string' ? m.id : '';
    const score = srvRound1(srvClamp(typeof m.score === 'number' ? m.score : 1.0, 1.0, 10.0));
    if (id) cleanMetrics.push({ id, score });
    m.score = score;
    m.status = score >= 6.5 ? 'good' : score >= 4.8 ? 'warning' : 'danger';
    return m;
  });
  obj.metrics = normalizedMetrics;

  const defectKeys = new Set<string>();
  if (obj.defectChecklist && typeof obj.defectChecklist === 'object') {
    for (const [k, v] of Object.entries(obj.defectChecklist as Record<string, unknown>)) {
      if (v && typeof v === 'object') {
        const sev = (v as { severity?: unknown }).severity;
        if (sev === 'moderate' || sev === 'severe') {
          defectKeys.add(CHECKLIST_TO_ZONE_KEY[k] ?? k);
        }
      }
    }
  }
  if (Array.isArray(obj.deficiencyZones)) {
    for (const entry of obj.deficiencyZones) {
      if (entry && typeof entry === 'object') {
        const z = entry as { zone?: unknown; priority?: unknown };
        if (z.priority === 'critical' || z.priority === 'moderate') {
          const zKey = typeof z.zone === 'string' ? z.zone : '';
          if (zKey) defectKeys.add(zKey === 'chin_projection' ? 'jawline_ramus' : zKey);
        }
      }
    }
  }

  const rawScore = typeof obj.currentScore === 'number' ? obj.currentScore : 1.0;
  const calibratedScore = srvReconcileOverall(rawScore, cleanMetrics, defectKeys.size);
  obj.currentScore = calibratedScore;
  obj.currentTier = srvDeriveTier(calibratedScore);

  const debloatMetric = cleanMetrics.find((m) => m.id === 'debloat')?.score;
  const heavyBloat = debloatMetric !== undefined && debloatMetric < 4.0;
  const maxDelta = heavyBloat ? 1.0 : 0.8;
  const rawPot = typeof obj.potentialScore === 'number' && Number.isFinite(obj.potentialScore)
    ? obj.potentialScore
    : calibratedScore + (heavyBloat ? 0.8 : 0.5);
  const potentialScore = srvRound1(srvClamp(rawPot, calibratedScore, Math.min(10.0, calibratedScore + maxDelta)));
  obj.potentialScore = potentialScore;
  obj.potentialTier = srvDeriveTier(potentialScore);

  return obj;
}

/**
 * Enforces strict bottleneck reconciliation on Compare before/after overall scores
 * and always recomputes deltaScore = after - before.
 */
export function enforceServerCompareCalibration(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = { ...(raw as Record<string, unknown>) };

  const rawDelta = Array.isArray(obj.metricsDelta) ? obj.metricsDelta : [];
  const beforeMetrics: Array<{ id: string; score: number }> = [];
  const afterMetrics: Array<{ id: string; score: number }> = [];
  const normalizedDelta = rawDelta.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const m = { ...(entry as Record<string, unknown>) };
    const id = typeof m.id === 'string' ? m.id : '';
    const b = srvRound1(srvClamp(typeof m.beforeScore === 'number' ? m.beforeScore : 1.0, 1.0, 10.0));
    const a = srvRound1(srvClamp(typeof m.afterScore === 'number' ? m.afterScore : 1.0, 1.0, 10.0));
    if (id) {
      beforeMetrics.push({ id, score: b });
      afterMetrics.push({ id, score: a });
    }
    m.beforeScore = b;
    m.afterScore = a;
    m.delta = srvRound1(a - b);
    return m;
  });
  obj.metricsDelta = normalizedDelta;

  const rawBefore = typeof obj.overallScoreBefore === 'number' ? obj.overallScoreBefore : 1.0;
  const rawAfter = typeof obj.overallScoreAfter === 'number' ? obj.overallScoreAfter : 1.0;
  const beforeScore = srvReconcileOverall(rawBefore, beforeMetrics);
  const afterScore = srvReconcileOverall(rawAfter, afterMetrics);
  obj.overallScoreBefore = beforeScore;
  obj.overallScoreAfter = afterScore;
  obj.deltaScore = srvRound1(afterScore - beforeScore);

  return obj;
}

