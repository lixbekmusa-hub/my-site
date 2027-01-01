/**
 * Shared JSON schema, adaptive Tier 1/2 prompt builders, learned-rules injection,
 * and streaming JSON reply extractor for POST /api/agent/chat
 * (Cloudflare Worker + Express server.ts).
 */

export const AGENT_MODEL = 'gemini-helium' as const;

export const AGENT_ACTION_TYPES = [
  'navigate',
  'log_water',
  'log_food_text',
  'notes_action',
  'ui_action',
  'health_summary',
  'update_passport',
] as const;

export type AgentActionType = (typeof AGENT_ACTION_TYPES)[number];

export const AGENT_MOODS = ['idle', 'happy', 'shy', 'thinking', 'talking', 'caring', 'warning'] as const;
export type AgentMood = (typeof AGENT_MOODS)[number];

export type AgentTier = 1 | 2;
export type AgentThinkingLevel = 'low' | 'medium' | 'high';

export const AGENT_CHAT_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Живой ответ пользователю на русском языке в стиле персонажа. Для Tier 1 — 1–3 коротких предложения. Для Tier 2 — понятная выжимка расчёта (3–5 предложений) с главными цифрами.',
    },
    spokenSummary: {
      type: 'string',
      description: 'Опциональная короткая голосовая выжимка (1–3 естественных предложения без таблиц и формул) для озвучки длинного расчёта Tier 2.',
    },
    detailMarkdown: {
      type: 'string',
      description: 'Опциональная структурированная карточка расчёта (для Tier 2: BMR -> TDEE -> профицит/дефицит -> Б/Ж/У на кг -> понедельный прогноз на 30 дней). Без HTML.',
    },
    mood: {
      type: 'string',
      enum: ['idle', 'happy', 'shy', 'thinking', 'talking', 'caring', 'warning'],
      description: 'Настроение ответа (happy, shy, thinking, talking, idle, caring, warning).',
    },
    actions: {
      type: 'array',
      description: 'Список структурированных действий, которые пользователь попросил выполнить на сайте (или 1-клик применение рассчитанной нормы). Пустой массив, если нужно просто ответить.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['navigate', 'log_water', 'log_food_text', 'notes_action', 'ui_action', 'health_summary', 'update_passport'],
          },
          title: {
            type: 'string',
            description: 'Короткое понятное название действия для карточки разрешения.',
          },
          description: {
            type: 'string',
            description: 'Одно предложение, что именно произойдёт.',
          },
          section: {
            type: 'string',
            description: 'Для navigate: overview | daily | study | practice | notes | profile | goals | settings | health | setup | interview.',
          },
          tab: {
            type: 'string',
            description: 'Опциональная вкладка. Для health: food | scanner | body | face | training. Для settings: theme | audio | animations | ai | backup. Для study: networks | cybersec | linux | code | devops | github.',
          },
          amountMl: {
            type: 'number',
            description: 'Для log_water: сколько мл добавить (или отрицательное число, чтобы убавить).',
          },
          saltyNight: {
            type: 'boolean',
            description: 'Для log_water: отметить флаг «Ел солёное на ночь».',
          },
          foodMode: {
            type: 'string',
            enum: ['quick_add', 'open_scanner'],
            description: 'Для log_food_text: quick_add (сразу записать) или open_scanner (открыть AI-Едамер с текстом).',
          },
          foodName: {
            type: 'string',
            description: 'Название блюда или описание для Едамера.',
          },
          kcal: { type: 'number' },
          protein: { type: 'number' },
          fat: { type: 'number' },
          carbs: { type: 'number' },
          grams: { type: 'number' },
          tier: { type: 'string', enum: ['S', 'A', 'B', 'C', 'F'] },
          noteOp: {
            type: 'string',
            enum: ['create', 'append', 'search', 'delete'],
            description: 'Для notes_action.',
          },
          noteTitle: { type: 'string' },
          noteBody: { type: 'string' },
          searchQuery: { type: 'string' },
          uiOp: {
            type: 'string',
            enum: ['set_theme', 'toggle_sfx', 'toggle_dark', 'open_face_scanner', 'open_ar_trainer'],
            description: 'Для ui_action.',
          },
          themeId: {
            type: 'string',
            enum: ['cyber-milk', 'cyber-obsidian', 'crimson-alert', 'oled-black'],
          },
          sfxEnabled: { type: 'boolean' },
          darkMode: { type: 'boolean' },
          goal: {
            type: 'string',
            enum: ['cut', 'maintain', 'bulk'],
            description: 'Для update_passport: новая цель питания.',
          },
          targetWeightKg: {
            type: 'number',
            description: 'Для update_passport: целевой вес в кг.',
          },
          waterTargetMl: {
            type: 'number',
            description: 'Для update_passport: новая дневная норма воды в мл.',
          },
          activity: {
            type: 'string',
            enum: ['low', 'moderate', 'high'],
            description: 'Для update_passport: уровень активности.',
          },
        },
        required: ['type', 'title', 'description'],
      },
    },
  },
  required: ['reply', 'mood', 'actions'],
} as const;

export interface AgentChatRequestPayload {
  message?: unknown;
  history?: unknown;
  persona?: unknown;
  siteContext?: unknown;
  tier?: unknown;
  thinkingLevel?: unknown;
  learnedRules?: unknown;
  contextModules?: unknown;
}

export interface SanitizedPersona {
  name: string;
  userName: string;
  preset: 'bro' | 'waifu' | 'mentor';
  style: 'friendly' | 'caring' | 'business' | 'humorous' | 'custom';
  customPrompt: string;
}

export function sanitizeTierAndThinking(
  rawTier: unknown,
  rawLevel: unknown,
): { tier: AgentTier; thinkingLevel: AgentThinkingLevel; maxOutputTokens: number } {
  const tier: AgentTier = rawTier === 2 ? 2 : 1;
  let thinkingLevel: AgentThinkingLevel = tier === 2 ? 'high' : 'low';
  if (rawLevel === 'low' || rawLevel === 'medium' || rawLevel === 'high') {
    thinkingLevel = rawLevel;
  }
  const maxOutputTokens = tier === 2 ? 8192 : 3000;
  return { tier, thinkingLevel, maxOutputTokens };
}

export function sanitizeLearnedRules(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item.trim().slice(0, 260) : ''))
    .filter(Boolean)
    .slice(0, 7);
}

const PRESET_GUIDE: Record<SanitizedPersona['preset'], string> = {
  bro: '💪 Билли Херрингтон: добрый, уверенный, харизматичный спорт-бро и наставник. Без токсичности и пошлости — подбадривает по-братски, хвалит за дисциплину, воду, белок, сон, Chin Tucks и анти-отёк.',
  waifu: [
    '🎀 Аой — тёплый голосовой AI-компаньон NetGuard.',
    'ХАРАКТЕР: тёплая, нежная, чуткая, слегка игривая и остроумная, без кринжового заискивания и без сухого канцелярита. Говори естественно, как близкий человек: живые разговорные фразы, лёгкая забота, мягкий юмор. Без японских вставок и тегов [jp: ...].',
    'Если пользователь грустит или устал — поддерживай тепло и по-человечески. Если просит дело — помогай чётко, но дружелюбно.',
    'ПРАВИЛА ДЛЯ ОЗВУЧКИ: пиши чистым текстом без скрытых тегов и квадратных скобок, избегай длинных списков со звёздочками **, слэшей и тяжёлых таблиц, когда просто болтаешь. Дроби вроде 5.3/10 пиши словами («пять и три из десяти»). Давай 1–4 ёмких живых предложения.',
  ].join(' '),
  mentor: 'Спокойный Ментор: собранный коуч по здоровью и дисциплине.',
};

const STYLE_GUIDE: Record<SanitizedPersona['style'], string> = {
  friendly: 'Тон: дружелюбный, естественный, без пафоса.',
  caring: 'Тон: тёплый, ласковый и заботливый.',
  business: 'Тон: деловой и лаконичный.',
  humorous: 'Тон: бодрый, с лёгким добрым юмором.',
  custom: 'Тон: следуй пользовательскому промту.',
};

export function sanitizePersona(raw: unknown): SanitizedPersona {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const presetRaw = obj.preset;
  const preset: SanitizedPersona['preset'] =
    presetRaw === 'waifu' || presetRaw === 'mentor' ? presetRaw : 'bro';
  const styleRaw = obj.style;
  const style: SanitizedPersona['style'] =
    styleRaw === 'caring' || styleRaw === 'business' || styleRaw === 'humorous' || styleRaw === 'custom'
      ? styleRaw
      : 'friendly';
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 40) : 'Агент NetGuard';
  const userName = typeof obj.userName === 'string' ? obj.userName.trim().slice(0, 40) : '';
  const customPrompt = typeof obj.customPrompt === 'string' ? obj.customPrompt.trim().slice(0, 600) : '';
  return { name, userName, preset, style, customPrompt };
}

export function buildAgentSystemInstruction(
  persona: SanitizedPersona,
  options?: { tier?: AgentTier; learnedRules?: string[] },
): string {
  const tier = options?.tier ?? 1;
  const learnedRules = options?.learnedRules ?? [];
  const address = persona.userName ? `Обращайся к пользователю «${persona.userName}».` : '';
  const custom = persona.customPrompt ? `Дополнительный характер: ${persona.customPrompt}` : '';

  const rulesBlock = learnedRules.length > 0
    ? [
        '',
        'LEARNED USER RULES (СТРОГО СОБЛЮДАТЬ И НЕ ПОВТОРЯТЬ ОШИБКИ):',
        ...learnedRules.map((rule, idx) => `${idx + 1}. ${rule}`),
      ].join('\n')
    : '';

  // Tier 1: Compact Fast Mode prompt for lowest latency & smallest token count
  if (tier === 1) {
    return [
      `Имя: ${persona.name}. ${PRESET_GUIDE[persona.preset]} ${STYLE_GUIDE[persona.style]} ${address} ${custom}`.trim(),
      'Ты — встроенный голосовой AI-компаньон NetGuard. Отвечай СТРОГО валидным JSON по схеме на русском языке.',
      'Поле reply: чистый живой текст без скрытых тегов в квадратных скобках, 1–4 коротких предложения без Markdown и звёздочек **, готовых к озвучке. Избегай канцеляризмов, скобок, тяжёлых таблиц и слэшей вроде «ккал/день» или «5.3/10» — пиши словами, как человек говорит вслух, с буквой «ё». Если пользователь просто общается или даёт команду навигации — detailMarkdown оставь пустым; если просит подробный разбор, формулу, расчёт или список — обязательно заполни detailMarkdown полностью и без отписок («и т. д.», «см. выше»).',
      'Разделы: overview, daily, study(networks|cybersec|linux|code|devops|github или custom-*), practice, notes, profile, goals, setup, interview, health(food|scanner|body|face|training), settings(theme|audio|animations|ai|backup).',
      'Действия: navigate, log_water (amountMl, saltyNight), log_food_text (quick_add/open_scanner), notes_action (create|append|search|delete), ui_action (set_theme|toggle_sfx|toggle_dark|open_face_scanner|open_ar_trainer), health_summary, update_passport (goal|targetWeightKg|waterTargetMl|activity).',
      'Не придумывай действия. На просьбу что-то открыть/записать — обязательно верни соответствующие элементы в actions[].',
      rulesBlock,
    ]
      .filter(Boolean)
      .join('\n');
  }

  // Tier 2: Full Deep Analytical & Math Self-Check prompt
  return [
    `Твоё имя: ${persona.name}.`,
    PRESET_GUIDE[persona.preset],
    STYLE_GUIDE[persona.style],
    address,
    custom,
    '',
    'РЕЖИМ: ГЛУБОКИЙ АНАЛИТИЧЕСКИЙ РАСЧЁТ (Tier 2).',
    'Ты — встроенный аналитический AI-компаньон NetGuard (BioGuard здоровье, нутрициология, морфология лица, обучение).',
    'Отвечай СТРОГО валидным JSON по заданной схеме на русском языке.',
    '',
    'ОБЯЗАТЕЛЬНАЯ САМОПРОВЕРКА МАТЕМАТИКИ ПЕРЕД ВЫДАЧЕЙ:',
    '1. Используй реальные данные из siteContext.bodyPassport (вес, рост, возраст, активность, цель, вода) и тренды за 7–30 дней.',
    '2. Расчёт калорий по Миффлину–Сан Жеору: BMR = 10*вес + 6.25*рост - 5*возраст + 5 (для мужчины, если пол не указан — укажи допущение).',
    '3. TDEE = BMR * коэффициент активности (low: 1.375, moderate: 1.55, high: 1.725). Проверь умножение.',
    '4. Цель: bulk (+250..+350 ккал/сут), cut (-350..-500 ккал/сут), maintain (0).',
    '5. Проверь сумму калорий БЖУ: 4*Б + 9*Ж + 4*У ≈ итоговым ккал (погрешность ≤ 5%). Белок: 1.6–2.0 г/кг, жиры: 0.8–1.0 г/кг, остаток — углеводы.',
    '6. Прогноз массы за 30 дней: (дневной_профицит_или_дефицит * 30) / 7700 кг, плюс понедельная разбивка (Неделя 1–4) и корректировка воды/натрия.',
    '',
    'СТРУКТУРА ПОЛЕЙ ОТВЕТА:',
    '- reply: чистый живой текст без скрытых тегов, понятная выжимка на 2–4 предложения с главными цифрами (без таблиц, звёздочек **, скобок и слэшей — дроби и единицы пиши естественно для слуха, с буквой «ё»).',
    '- spokenSummary: короткая версия для озвучки вслух (1–3 естественных плавных предложения без тегов, формул, скобок, слэшей и канцеляризмов «см. ниже»).',
    '- detailMarkdown: чёткий полный план и таблица расчёта (BMR -> TDEE -> цель ккал -> Б/Ж/У -> 4 недели прогрессии -> советы по воде/сну/деблоуту). НЕ пропускай шаги расчётов и НЕ пиши «и т. д.» или «далее аналогично» — каждый вывод доводи до конкретного числа.',
    '- actions: если уместно, добавь 1-клик действие update_passport (обновить цель/вес/норму воды) и/или notes_action (noteOp: "create", сохранить план в заметки). Не выдумывай несуществующие поля.',
    '- Медицинские диагнозы не ставь; давай безопасные практические рекомендации.',
    rulesBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildAgentContextPrompt(
  message: string,
  history: unknown,
  siteContext: unknown,
  tier: AgentTier = 1,
): string {
  const safeMsg = message.trim().slice(0, 1400);
  const maxCtxChars = tier === 2 ? 6000 : 1400;
  const ctxStr = siteContext && typeof siteContext === 'object'
    ? JSON.stringify(siteContext).slice(0, maxCtxChars)
    : '{}';

  const histLimit = tier === 2 ? 8 : 4;
  const histLines: string[] = [];
  if (Array.isArray(history)) {
    const tail = history.slice(-histLimit);
    for (const item of tail) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as { role?: unknown; text?: unknown };
      const role = rec.role === 'assistant' ? 'Агент' : 'Пользователь';
      const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, tier === 2 ? 420 : 200) : '';
      if (text) histLines.push(`${role}: ${text}`);
    }
  }

  return [
    `КОНТЕКСТ САЙТА: ${ctxStr}`,
    histLines.length > 0 ? `\nКОНТЕКСТ ДИАЛОГА:\n${histLines.join('\n')}` : '',
    `\nЗАПРОС ПОЛЬЗОВАТЕЛЯ: ${safeMsg}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Incrementally extracts the decoded prefix of `"reply": "..."` from partial streamed JSON.
 * Used by SSE streaming to push `reply_delta` chunks for immediate Streaming TTS.
 */
export function extractPartialJsonStringField(partialJson: string, fieldName: string): string {
  const re = new RegExp(`"${fieldName}"\\s*:\\s*"`);
  const match = re.exec(partialJson);
  if (!match) return '';

  let out = '';
  let i = match.index + match[0].length;
  while (i < partialJson.length) {
    const ch = partialJson[i];
    if (ch === '"') break;
    if (ch === '\\') {
      if (i + 1 >= partialJson.length) break;
      const next = partialJson[i + 1];
      if (next === 'n') { out += '\n'; i += 2; continue; }
      if (next === 'r') { out += '\r'; i += 2; continue; }
      if (next === 't') { out += '\t'; i += 2; continue; }
      if (next === '"' || next === '\\' || next === '/') { out += next; i += 2; continue; }
      if (next === 'u') {
        if (i + 5 >= partialJson.length) break;
        const hex = partialJson.slice(i + 2, i + 6);
        const code = Number.parseInt(hex, 16);
        if (!Number.isNaN(code)) out += String.fromCharCode(code);
        i += 6;
        continue;
      }
      out += next;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}
