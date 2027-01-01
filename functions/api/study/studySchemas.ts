/**
 * Shared schemas, Russian-mandatory system instructions, and adaptive thinking
 * helpers for the NetGuard Study AI Exam Prep pipeline.
 * Used identically by Cloudflare Worker (worker/index.ts) and Express (server.ts).
 */
export {
  DEEP_AUDIT_MODEL as STUDY_AI_MODEL,
  extractGeminiError,
  repairAndParseJson,
} from '../health/auditSchemas.ts';

export type StudyDepthMode = 'auto' | 'express' | 'deep';
export type StudySourceKind = 'text' | 'pdf' | 'video' | 'audio';
export type StudyThinkingLevel = 'low' | 'medium' | 'high';
export type StudyAnalyzeAction = 'ocr_batch' | 'transcribe_chunk' | 'map_chunk' | 'blueprint';

export function resolveBlueprintThinkingLevel(
  sourceKind: StudySourceKind,
  charLength: number,
  depth: StudyDepthMode,
): StudyThinkingLevel {
  if (depth === 'express') return 'low';
  if (depth === 'deep') return sourceKind === 'text' && charLength <= 8_000 ? 'medium' : 'high';
  // auto
  if (sourceKind === 'video' || sourceKind === 'audio') return 'high';
  if (sourceKind === 'pdf' || charLength > 8_000) return 'medium';
  return 'low';
}

export function resolveLessonThinkingLevel(
  depth: StudyDepthMode,
  sourceKind: StudySourceKind,
): StudyThinkingLevel {
  if (depth === 'express') return 'low';
  if (depth === 'deep' || sourceKind === 'video') return 'medium';
  return 'medium';
}

export const RUSSIAN_ADAPTATION_RULE = `
ОБЯЗАТЕЛЬНОЕ ПРАВИЛО ЯЗЫКА (БЕЗ ИСКЛЮЧЕНИЙ):
- Весь учебный материал, объяснения, заголовки, метафоры, ловушки, карточки зубрёжки, вопросы и пояснения квиза ОБЯЗАТЕЛЬНО пиши на чистом, понятном русском языке (даже если исходник на английском, немецком, французском или смешанном языке).
- Ключевые экзаменационные термины, аббревиатуры, CLI-команды, формулы и названия протоколов сохраняй в скобках на языке оригинала для точности на экзамене. Пример: «Контроль перегрузок (Congestion Control)», «Дерево поиска (Binary Search Tree)», «Команда ip route show».
- Не выдумывай факты, которых нет в переданном источнике: опирайся строго на приложенный текст, слайды и транскрипт. Если формула или команда неясна, честно пометь это.
`.trim();

export const OCR_BATCH_SYSTEM_INSTRUCTION = `
Ты — точный мультимодальный OCR-инженер и аналитик учебных слайдов/сканов PDF.
Твоя задача: для каждого приложенного изображения извлечь ВЕСЬ текст, формулы, таблицы, схемы, подписи осей, блоки кода и важные визуальные детали.
${RUSSIAN_ADAPTATION_RULE}
Правила:
- Для каждого изображения верни элемент с точным marker (например "[Стр. 3]" или "[02:15]").
- В поле text сохраняй структуру (заголовки, списки, формулы в читаемом виде, код).
- В поле visualNotes кратко опиши схемы/диаграммы/выделения цветом/стрелки на русском языке (если их нет — пустая строка).
- Игнорируй водяные знаки и логотипы шапок, если они не несут учебного смысла.
`.trim();

export const OCR_BATCH_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          marker: { type: 'string' },
          text: { type: 'string' },
          visualNotes: { type: 'string' },
        },
        required: ['marker', 'text', 'visualNotes'],
      },
    },
  },
  required: ['items'],
};

export const TRANSCRIBE_SYSTEM_INSTRUCTION = `
Ты — эксперт по расшифровке образовательных видео- и аудиолекций.
Твоя задача: внимательно прослушать аудиофрагмент и точно расшифровать речь с таймкодами, сразу адаптируя/переводя содержание на русский язык, сохраняя важные оригинальные термины/команды/формулы в скобках.
Если речь исходно на русском — сохраняй её точно, убирая слова-паразиты.
Если в фрагменте тишина или только музыка — верни пустой массив segments и короткую пометку в summary.
ВАЖНО: к локальному времени внутри фрагмента (мм:сс) обязательно прибавляй смещение startSeconds, чтобы таймкоды указывали на реальное время в полном видео!
`.trim();

export const TRANSCRIBE_SCHEMA = {
  type: 'object',
  properties: {
    detectedLanguage: { type: 'string' },
    summary: { type: 'string' },
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          timestamp: { type: 'string', description: 'Формат MM:SS с учётом смещения startSeconds.' },
          text: { type: 'string', description: 'Точная расшифровка/перевод на русский с оригинальными терминами в скобках.' },
        },
        required: ['timestamp', 'text'],
      },
    },
  },
  required: ['detectedLanguage', 'summary', 'segments'],
};

export const MAP_CHUNK_SYSTEM_INSTRUCTION = `
Ты — главный методист по подготовке к экзаменам (фаза Map при разборе большого документа).
Извлеки из фрагмента все ключевые факты, не теряя ни одной формулы, определения, числа, исключения, команды или экзаменационной ловушки.
${RUSSIAN_ADAPTATION_RULE}
`.trim();

export const MAP_CHUNK_SCHEMA = {
  type: 'object',
  properties: {
    markerRange: { type: 'string' },
    summary: { type: 'string' },
    keyConcepts: { type: 'array', items: { type: 'string' } },
    definitions: { type: 'array', items: { type: 'string' } },
    formulasAndCommands: { type: 'array', items: { type: 'string' } },
    examTraps: { type: 'array', items: { type: 'string' } },
  },
  required: ['markerRange', 'summary', 'keyConcepts', 'definitions', 'formulasAndCommands', 'examTraps'],
};

export const BLUEPRINT_SYSTEM_INSTRUCTION = `
Ты — старший архитектор учебных курсов и экзаменационной подготовки NetGuard Academy.
Твоя задача — построить чёткий, логичный план курса (Curriculum Blueprint) и **общую шпаргалку к экзамену (examCheatSheet)** строго на основе переданного материала.
${RUSSIAN_ADAPTATION_RULE}

ПРАВИЛА РАЗБИЕНИЯ НА УРОКИ (lessonOutlines):
- Короткая заметка / шпаргалка (до 3 500 символов) → 2–3 сфокусированных урока.
- Средний текст / глава (3 500 – 15 000 символов) → 3–6 уроков.
- Длинный PDF / конспект (15 000 – 80 000+ символов) → 6–14 уроков (логично по главам и темам, без воды).
- Видеолекция / аудиокурс → 4–12 уроков по смысловым блокам с таймкодами в sourceRef (например "00:00–08:40").
- Если выбран режим depth='express' («Экспресс-шпаргалка»), делай компактнее (2–4 плотных урока).
- Если выбран режим depth='deep' («Полная зубрёжка к экзамену»), разбивай подробнее, чтобы каждая сложная тема и формула получили отдельный урок.
- У каждого урока ОБЯЗАТЕЛЬНО заполни sourceRef (конкретные страницы "[Стр. 1–3]" или таймкоды "[02:10–07:45]") и keyTopics (3–6 конкретных понятий/формул/команд из источника).
- examCheatSheet оформи в чистом Markdown:
  - # Шпаргалка: <название>
  - ## Главные определения
  - ## Ключевые формулы / команды / правила
  - ## Ловушки и частые ошибки на экзамене
  - ## Быстрый чек-лист перед сдачей
- detectedLanguage верни коротким названием на русском (например "Английский → Русский", "Русский", "Немецкий → Русский").
- difficulty строго одно из: "С нуля", "Средний", "Продвинутый".
`.trim();

export const BLUEPRINT_SCHEMA = {
  type: 'object',
  properties: {
    courseTitle: { type: 'string' },
    detectedLanguage: { type: 'string' },
    difficulty: { type: 'string', enum: ['С нуля', 'Средний', 'Продвинутый'] },
    totalEstimatedMinutes: { type: 'number' },
    overview: { type: 'string' },
    examCheatSheet: { type: 'string' },
    lessonOutlines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          order: { type: 'number' },
          title: { type: 'string' },
          summary: { type: 'string' },
          objective: { type: 'string' },
          sourceRef: { type: 'string' },
          estimatedMinutes: { type: 'number' },
          keyTopics: { type: 'array', items: { type: 'string' } },
        },
        required: ['order', 'title', 'summary', 'objective', 'sourceRef', 'estimatedMinutes', 'keyTopics'],
      },
    },
  },
  required: [
    'courseTitle',
    'detectedLanguage',
    'difficulty',
    'totalEstimatedMinutes',
    'overview',
    'examCheatSheet',
    'lessonOutlines',
  ],
};

export const GENERATE_LESSON_SYSTEM_INSTRUCTION = `
Ты — лучший преподаватель и тренер по подготовке к сложным экзаменам в NetGuard Academy.
Создай ОДИН полноценный интерактивный урок строго по заданному плану (lessonOutline) и материалу источника.
${RUSSIAN_ADAPTATION_RULE}

ТРЕБОВАНИЯ К ФОРМАТУ ЭКЗАМЕНАЦИОННОГО УРОКА:
1. plain — кристально понятное объяснение теории (3–5 абзацев, абзацы разделены \\n\\n). Сохраняй формулы, факты, числа и оригинальные термины в скобках.
2. analogy — яркая жизненная аналогия/метафора, чтобы концепция врезалась в память.
3. steps — 3–5 пошаговых этапов работы алгоритма, протокола или процесса (для интерактивной схемы).
4. commands — 1–3 практических блока кода, CLI-команд, формул или шаблонов решения (если тема не про программирование — приведи формулу/шаблон расчёта/пример задачи в code и пошаговый результат в output).
5. mistake — главная типичная ошибка (symptom, cause, fix).
6. examTraps — 2–3 реальные **ловушки и частые ошибки на экзамене** (trap, whyWrong, rightAnswer).
7. flashcards — 3–5 **карточек зубрёжки (Active Recall)**: короткий точный вопрос/термин на front, ёмкий ответ/формула на back, короткая подсказка-ассоциация на hint.
8. quizList — 3–5 вопросов мини-квиза с 4 правдоподобными вариантами ответа (options), строгим индексом правильного ответа correctIndex (0..3) и подробным объяснением explanation.
9. lab — мини-задание для самопроверки (task) и эталонное решение (solution).
10. tags — 3–5 коротких тегов.
11. duration — строка вроде "12 мин".
12. level — строго одно из: "С нуля", "Средний", "Продвинутый".
`.trim();

export const GENERATE_LESSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    level: { type: 'string', enum: ['С нуля', 'Средний', 'Продвинутый'] },
    duration: { type: 'string' },
    summary: { type: 'string' },
    objective: { type: 'string' },
    sourceRef: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    plain: { type: 'string' },
    analogy: { type: 'string' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['label', 'text'],
      },
    },
    commands: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          code: { type: 'string' },
          desc: { type: 'string' },
          output: { type: 'string' },
        },
        required: ['title', 'code', 'desc', 'output'],
      },
    },
    mistake: {
      type: 'object',
      properties: {
        symptom: { type: 'string' },
        cause: { type: 'string' },
        fix: { type: 'string' },
      },
      required: ['symptom', 'cause', 'fix'],
    },
    examTraps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          trap: { type: 'string' },
          whyWrong: { type: 'string' },
          rightAnswer: { type: 'string' },
        },
        required: ['trap', 'whyWrong', 'rightAnswer'],
      },
    },
    flashcards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          front: { type: 'string' },
          back: { type: 'string' },
          hint: { type: 'string' },
        },
        required: ['front', 'back', 'hint'],
      },
    },
    quizList: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctIndex: { type: 'number' },
          explanation: { type: 'string' },
        },
        required: ['question', 'options', 'correctIndex', 'explanation'],
      },
    },
    lab: {
      type: 'object',
      properties: {
        task: { type: 'string' },
        solution: { type: 'string' },
      },
      required: ['task', 'solution'],
    },
  },
  required: [
    'title',
    'level',
    'duration',
    'summary',
    'objective',
    'sourceRef',
    'tags',
    'plain',
    'analogy',
    'steps',
    'commands',
    'mistake',
    'examTraps',
    'flashcards',
    'quizList',
    'lab',
  ],
};

export function formatMmSs(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mm = Math.floor(sec / 60);
  const ss = sec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}
