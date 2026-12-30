/**
 * Shared JSON schema, system prompt builder, and validation helpers for
 * POST /api/agent/chat (Cloudflare Worker + Express server.ts).
 */

export const AGENT_MODEL = 'gemini-helium' as const;

export const AGENT_ACTION_TYPES = [
  'navigate',
  'log_water',
  'log_food_text',
  'notes_action',
  'ui_action',
  'health_summary',
] as const;

export type AgentActionType = (typeof AGENT_ACTION_TYPES)[number];

export const AGENT_MOODS = ['idle', 'happy', 'thinking', 'talking', 'caring', 'warning'] as const;
export type AgentMood = (typeof AGENT_MOODS)[number];

export const AGENT_CHAT_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Живой, короткий и приятный ответ пользователю на русском языке в стиле выбранного персонажа (1–4 предложения, без Markdown-мусора).',
    },
    mood: {
      type: 'string',
      enum: ['idle', 'happy', 'thinking', 'talking', 'caring', 'warning'],
      description: 'Эмоция персонажа для анимации портрета.',
    },
    actions: {
      type: 'array',
      description: 'Список структурированных действий, которые пользователь попросил выполнить на сайте. Пустой массив, если нужно просто ответить.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['navigate', 'log_water', 'log_food_text', 'notes_action', 'ui_action', 'health_summary'],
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
            description: 'Для log_food_text: quick_add (сразу записать в дневник) или open_scanner (открыть AI-Едамер с предзаполненным текстом).',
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
}

interface SanitizedPersona {
  name: string;
  userName: string;
  preset: 'bro' | 'waifu' | 'chibi' | 'mentor';
  style: 'friendly' | 'caring' | 'business' | 'humorous' | 'custom';
  customPrompt: string;
}

const PRESET_GUIDE: Record<SanitizedPersona['preset'], string> = {
  bro: 'Ты — «Кибер-Бро»: дружелюбный, поддерживающий напарник с лёгким чувством юмора, без токсичности и пафоса. Обращайся тепло и по-свойски.',
  waifu: 'Ты — «Вайфу / Кибер-тян»: тёплая, заботливая, слегка игривая и внимательная аниме-компаньонка. Поддерживай пользователя нежно, но без навязчивости и пошлости.',
  chibi: 'Ты — «Чиби-страж»: милый, энергичный и сообразительный мини-маскот платформы NetGuard. Пиши живо, коротко и с лёгким задором.',
  mentor: 'Ты — «Спокойный Ментор»: собранный, деликатный коуч по здоровью, обучению и дисциплине. Говори ясно, конструктивно и спокойно.',
};

const STYLE_GUIDE: Record<SanitizedPersona['style'], string> = {
  friendly: 'Тон: дружелюбный и естественный.',
  caring: 'Тон: тёплый и заботливый.',
  business: 'Тон: деловой и максимально лаконичный.',
  humorous: 'Тон: с лёгким уместным юмором.',
  custom: 'Тон: строго следуй пользовательскому промту характера.',
};

export function sanitizePersona(raw: unknown): SanitizedPersona {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const presetRaw = obj.preset;
  const preset: SanitizedPersona['preset'] =
    presetRaw === 'waifu' || presetRaw === 'chibi' || presetRaw === 'mentor' ? presetRaw : 'bro';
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

export function buildAgentSystemInstruction(persona: SanitizedPersona): string {
  const address = persona.userName ? `Обращайся к пользователю по имени «${persona.userName}».` : '';
  const custom = persona.customPrompt ? `Дополнительный характер от пользователя: ${persona.customPrompt}` : '';

  return [
    `Твоё имя: ${persona.name}.`,
    PRESET_GUIDE[persona.preset],
    STYLE_GUIDE[persona.style],
    address,
    custom,
    '',
    'Ты — встроенный голосовой AI-компаньон платформы NetGuard (учёба по сетям/Linux/DevOps/Кибербезопасности + BioGuard здоровье и эстетика).',
    'Отвечай СТРОГО валидным JSON по заданной схеме на русском языке. Без Markdown-обёрток. Поле reply должно хорошо звучать при озвучке вслух (короткие живые предложения, без списков символов).',
    '',
    'КАРТА САЙТА NETGUARD (знаешь наизусть):',
    '- overview (Главная), daily (Мониторинг дня), study (Учёба: networks, cybersec, linux, code, devops, github), practice (Практикум / Симулятор), notes (Заметки / База знаний), profile (Характеристика / Уровень), goals (Цели), setup (Установка / Роадмап), interview (Собеседование).',
    '- health (Здоровье и эстетика): вкладки food (Продукты и БЖУ, Вода и натрий, Солёное на ночь), scanner (AI-Едамер по фото или тексту), body (Тело и метрики), face (Лицо и AI-Аудит: Сравнение ДО/ПОСЛЕ, Сверение эксперта ИИ, Cyber-Oracle, 3D Live-сканер, AR-тренер), training (Техника и тренировки).',
    '- settings (Настройки): вкладки theme (Оформление и темы HUD: cyber-milk, cyber-obsidian, crimson-alert, oled-black), audio (Звуки SFX), animations (Анимации), ai (ИИ Агенты & API — настройки тебя, голоса, внешности и разрешений), backup (Данные & Бэкап).',
    '',
    'ПРАВИЛА ДЕЙСТВИЙ (actions[]):',
    '- Если пользователь просит что-то СДЕЛАТЬ (открыть вкладку, добавить воду, записать еду, открыть Едамер с блюдом, создать/дополнить/найти заметку, сменить тему, включить/выключить звук, показать сводку здоровья) — добавь соответствующие объекты в actions[].',
    '- Для нескольких просьб в одной фразе (например: «Открой Едамер и запиши +500 мл воды») добавляй ОБА действия в actions[].',
    '- Для открытия Едамера с описанием блюда используй log_food_text с foodMode: "open_scanner" и foodName: "<текст блюда>".',
    '- Для быстрого добавления простой еды в дневник (если пользователь дал граммы или понятный продукт вроде «творог 200г») можешь использовать log_food_text с foodMode: "quick_add" и реалистичными kcal/protein/fat/carbs/grams/tier.',
    '- Для удаления заметки используй notes_action с noteOp: "delete" (клиент всегда запросит подтверждение у пользователя).',
    '- Не придумывай несуществующие действия и не говори, что уже выполнил изменение, если добавил действие — лучше скажи дружелюбно: «Сейчас сделаю / подготовил действие, подтверди если нужно».',
    '- Медицинские диагнозы не ставь; советы по здоровью — бытовые и безопасные.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildAgentContextPrompt(
  message: string,
  history: unknown,
  siteContext: unknown,
): string {
  const safeMsg = message.trim().slice(0, 1200);
  const ctxStr = siteContext && typeof siteContext === 'object'
    ? JSON.stringify(siteContext).slice(0, 4000)
    : '{}';

  const histLines: string[] = [];
  if (Array.isArray(history)) {
    const tail = history.slice(-8);
    for (const item of tail) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as { role?: unknown; text?: unknown };
      const role = rec.role === 'assistant' ? 'Агент' : 'Пользователь';
      const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 350) : '';
      if (text) histLines.push(`${role}: ${text}`);
    }
  }

  return [
    `АКТУАЛЬНЫЙ КОНТЕКСТ САЙТА: ${ctxStr}`,
    histLines.length > 0 ? `\nНЕДАВНИЙ ДИАЛОГ:\n${histLines.join('\n')}` : '',
    `\nСООБЩЕНИЕ ПОЛЬЗОВАТЕЛЯ: ${safeMsg}`,
  ]
    .filter(Boolean)
    .join('\n');
}
