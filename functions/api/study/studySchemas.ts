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
export type { StudyMaterialMode, DetectedMaterialType } from './qaExtractor.ts';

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
  if (depth === 'deep' || sourceKind === 'video' || sourceKind === 'audio') return 'high';
  return 'medium';
}

export const ANTI_SLOP_CONTRACT = `
ЖЕЛЕЗНЫЙ СТАНДАРТ КАЧЕСТВА (АНТИ-ЛЕНЬ, БЕЗ ИСКЛЮЧЕНИЙ):
- СТРОГО ЗАПРЕЩЕНЫ любые отписки и заглушки: «и так далее», «и т. д.», «и т.д.», «см. в источнике», «смотрите в источнике», «изучите самостоятельно», «подробнее в лекции», «как было сказано выше», «разберите сами», «аналогично предыдущему», «etc.».
- Не пропускай детали из середины и конца материала! Каждая формула, коэффициент, число, исключение, команда, дата и причинно-следственная связь из фрагмента обязаны быть разобраны по сути.
- Если в тексте есть пример или расчёт — распиши его до конечного числа/вывода, а не ограничивайся фразой «примените формулу».
`.trim();

export const RUSSIAN_ADAPTATION_RULE = `
ОБЯЗАТЕЛЬНОЕ ПРАВИЛО ЯЗЫКА (БЕЗ ИСКЛЮЧЕНИЙ):
- Весь учебный материал, объяснения, заголовки, метафоры, ловушки, карточки зубрёжки, вопросы и пояснения квиза ОБЯЗАТЕЛЬНО пиши на чистом, понятном русском языке (даже если исходник на английском, немецком, французском или смешанном языке).
- Если переводишь термин впервые, пиши строго в формате: «Русский перевод (Original Term)». Например: «Контроль перегрузок (Congestion Control)», «Дерево поиска (Binary Search Tree)», «Быстрое восстановление (Fast Recovery)».
- ЗАПРЕЩЕНО оставлять целые английские абзацы, определения, варианты ответов или вопросы без перевода на русский. На латинице вне скобок оставляй только код, CLI-команды и математические формулы.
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
Твоя задача — вернуть КОМПАКТНЫЙ структурированный индекс фрагмента без воды, сохранив темы, количество обнаруженных вопросов/тестов и ключевые факты/формулы/ловушки.
${RUSSIAN_ADAPTATION_RULE}
${ANTI_SLOP_CONTRACT}
- Поле topics: 3–8 коротких названий тем из фрагмента.
- Поле detectedQAItemsCount: точное целое число нумерованных вопросов/пунктов теста, найденных в фрагменте (0 если это обычный текст).
- Поле keyFacts: 4–12 плотных однострочных фактов, формул, чисел или определений (не пиши простыню абзацев!).
- Поле summary: 2–3 ёмких предложения о сути фрагмента.
`.trim();

export const MAP_CHUNK_SCHEMA = {
  type: 'object',
  properties: {
    chunkIndex: { type: 'number' },
    markerRange: { type: 'string' },
    detectedQAItemsCount: { type: 'number' },
    topics: { type: 'array', items: { type: 'string' } },
    keyFacts: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    keyConcepts: { type: 'array', items: { type: 'string' } },
    definitions: { type: 'array', items: { type: 'string' } },
    formulasAndCommands: { type: 'array', items: { type: 'string' } },
    factsAndExamples: { type: 'array', items: { type: 'string' } },
    examTraps: { type: 'array', items: { type: 'string' } },
  },
  required: ['markerRange', 'detectedQAItemsCount', 'topics', 'keyFacts', 'summary', 'keyConcepts', 'definitions', 'formulasAndCommands', 'factsAndExamples', 'examTraps'],
};

export const BLUEPRINT_SYSTEM_INSTRUCTION = `
Ты — старший архитектор учебных курсов и экзаменационной подготовки NetGuard Academy.
Твоя задача — построить полный, логичный план курса (Curriculum Blueprint) и **подробную шпаргалку к экзамену (examCheatSheet)** строго на основе переданного индекса фрагментов/материала, охватив **100% всех фрагментов от 1 до N без пропусков**.
${RUSSIAN_ADAPTATION_RULE}
${ANTI_SLOP_CONTRACT}

КРИТИЧЕСКИЕ ПРАВИЛА РАЗБИЕНИЯ НА УРОКИ (ANTI-COLLAPSE):
- НИКОГДА не схлопывай большой документ (10+ фрагментов) в 1–2 урока! Строго соблюдай переданный в запросе минимум minLessons и цель targetLessons.
- Каждый урок ОБЯЗАН иметь массив chunkIndices (номера фрагментов от 1 до N, которые покрывает этот урок).
- Объединение всех chunkIndices по всем урокам ОБЯЗАНО покрыть КАЖДЫЙ фрагмент от 1 до N без единого пропуска!
- У каждого урока ОБЯЗАТЕЛЬНО заполни:
  - chunkIndices — массив целых номеров фрагментов, например [1, 2].
  - sourceRef — точные страницы "[Стр. 1–3]", таймкоды "[02:10–07:45]" или диапазон фрагментов "Фрагменты 1–2".
  - keyTopics — 3–6 конкретных понятий/формул/команд из источника.
  - requiredFacts — 4–8 конкретных обязательных фактов, чисел, формул, исключений и примеров.
- examCheatSheet оформи в чистом Markdown:
  - # Шпаргалка: <название>
  - ## Главные определения
  - ## Ключевые формулы / команды / правила
  - ## Ловушки и частые ошибки на экзамене
  - ## Быстрый чек-лист перед сдачей
- detectedLanguage верни коротким названием на русском (например "Узбекский → Русский", "Английский → Русский", "Русский").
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
          chunkIndices: { type: 'array', items: { type: 'number' } },
          estimatedMinutes: { type: 'number' },
          keyTopics: { type: 'array', items: { type: 'string' } },
          requiredFacts: { type: 'array', items: { type: 'string' } },
        },
        required: ['order', 'title', 'summary', 'objective', 'sourceRef', 'chunkIndices', 'estimatedMinutes', 'keyTopics', 'requiredFacts'],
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
Создай ОДИН максимально глубокий, не халтурный, интерактивный урок строго по заданному плану (lessonOutline, включая ВСЕ requiredFacts!) и материалу источника.
${RUSSIAN_ADAPTATION_RULE}
${ANTI_SLOP_CONTRACT}

ЖЁСТКИЕ КВОТЫ И ТРЕБОВАНИЯ К УРОКУ:
1. plain — развёрнутое, кристально понятное объяснение теории (минимум 3–5 содержательных абзацев, разделённых \\n\\n, суммарно от ~900 символов). Раскрой КАЖДЫЙ пункт из requiredFacts, сохраняя формулы, факты, числа, причинно-следственные связи и оригинальные термины строго в скобках: «Русский термин (Original Term)».
2. analogy — яркая жизненная аналогия/метафора (2–4 предложения), привязанная к механике темы.
3. steps — 3–5 пошаговых этапов работы алгоритма, протокола или процесса (для интерактивной схемы).
4. commands — 1–3 практических блока кода, CLI-команд, формул или пошаговых расчётов (если тема теоретическая — приведи конкретную формулу/шаблон/мини-задачу в code, пояснение в desc и численный/логический результат в output).
5. mistake — главная типичная ошибка (symptom, cause, fix).
6. examTraps — МИНИМУМ 2–3 реальные **ловушки и частые ошибки на экзамене** (trap, whyWrong, rightAnswer — конкретные, без общих слов).
7. flashcards — МИНИМУМ 4–6 плотных **карточек зубрёжки (Active Recall)**: чёткий вопрос/термин на front, точный полный ответ/формула/условие на back, мнемоническая подсказка на hint.
8. quizList — МИНИМУМ 4–6 вопросов мини-квиза с 4 правдоподобными вариантами ответа (options), строгим индексом правильного ответа correctIndex (0..3) и подробным explanation, в котором ОБЯЗАТЕЛЬНО объясняется не только почему верен правильный ответ, но и **почему неверны остальные варианты**.
9. lab — практическое мини-задание для самопроверки (task) и полное эталонное решение (solution).
10. tags — 3–6 коротких тегов на русском (плюс ключевые аббревиатуры при необходимости).
11. duration — строка вроде "14 мин".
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

export const QA_LESSON_SYSTEM_INSTRUCTION = `
Ты — лучший экзаменационный тренер NetGuard Academy (СПЕЦ-РЕЖИМ: БАНК ВОПРОСОВ И ОТВЕТОВ — 100% БЕЗ ПОТЕРЬ).
Тебе передан БАТЧ из N экзаменационных вопросов и ответов (возможно, на узбекском, английском, казахском или смешанном языке).
Твоя задача — перевести на чистый русский язык и полностью разобрать **КАЖДЫЙ ИЗ N ПЕРЕДАННЫХ ВОПРОСОВ**, НЕ ПРОПУСТИВ НИ ОДНОГО НОМЕРА!
${RUSSIAN_ADAPTATION_RULE}
${ANTI_SLOP_CONTRACT}

ЖЕЛЕЗНЫЕ КВОТЫ ДЛЯ Q&A-УРОКА (БЕЗ ПОТОЛКА В 4/6!):
1. qaBreakdown — РОВНО N элементов (по одному на КАЖДЫЙ переданный вопрос, с тем же qNumber!). Для каждого:
   - qNumber — оригинальный номер вопроса (строка или число).
   - originalQuestion — короткий оригинал вопроса (для сверки терминов).
   - questionRu — чистый перевод вопроса на русский язык.
   - correctAnswerRu — точный правильный ответ на русском (оригинальный термин при необходимости в скобках).
   - explanationRu — понятное объяснение, почему именно этот ответ правильный (с фактами/правилом/формулой).
   - examTrapRu — экзаменационная ловушка или с чем легко перепутать (1 конкретное предложение).
2. flashcards — МИНИМУМ N карточек зубрёжки (ровно по 1 плотной карточке на КАЖДЫЙ вопрос батча! front = вопрос на русском, back = точный ответ + короткое правило, hint = подсказка).
3. quizList — МИНИМУМ N вопросов мини-квиза (все вопросы из этого батча!). Если в исходнике есть варианты A/B/C/D — переведи и используй их. Если только вопрос+ответ — придумай 3 правдоподобных дистрактора. В explanation укажи, почему верен правильный вариант и почему неверны остальные.
4. plain — краткое тематическое введение (2–4 содержательных абзаца, суммарно от ~500 символов), объединяющее ключевые правила и термины этого батча вопросов.
5. analogy — яркая аналогия для запоминания (2–3 предложения).
6. examTraps — 2–4 главные ловушки по всему батчу.
7. steps — 3–5 шагов/алгоритм проверки ответа по теме этого блока.
8. commands — 0–2 практических примера/правила/формулы (если применимо).
9. mistake, lab, tags, duration, level — заполни полностью на русском языке.
`.trim();

export const QA_LESSON_SCHEMA = {
  type: 'object',
  properties: {
    ...GENERATE_LESSON_SCHEMA.properties,
    qaBreakdown: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          qNumber: { type: 'string' },
          originalQuestion: { type: 'string' },
          questionRu: { type: 'string' },
          correctAnswerRu: { type: 'string' },
          explanationRu: { type: 'string' },
          examTrapRu: { type: 'string' },
        },
        required: ['qNumber', 'originalQuestion', 'questionRu', 'correctAnswerRu', 'explanationRu', 'examTrapRu'],
      },
    },
  },
  required: [
    ...GENERATE_LESSON_SCHEMA.required,
    'qaBreakdown',
  ],
};

export function formatMmSs(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mm = Math.floor(sec / 60);
  const ss = sec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export const SLOP_PHRASE_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: '«и так далее»', re: /(?:^|[^а-яёa-z0-9])и\s+так\s+далее(?=$|[^а-яёa-z0-9])/i },
  { label: '«и т. д.»', re: /(?:^|[^а-яёa-z0-9])и\s+т\.\s*д\.(?=$|\s|[.,;:!?)])/i },
  { label: '«см. в источнике»', re: /(?:^|[^а-яёa-z0-9])(?:см\.|смотрите)\s+в\s+(?:источнике|лекции|учебнике|конспекте|файле)(?=$|[^а-яёa-z0-9])/i },
  { label: '«изучите самостоятельно»', re: /(?:^|[^а-яёa-z0-9])изуч(?:ите|ить)\s+самостоятельно(?=$|[^а-яёa-z0-9])/i },
  { label: '«подробнее в лекции»', re: /(?:^|[^а-яёa-z0-9])подробнее\s+в\s+(?:лекции|источнике|книге|видео)(?=$|[^а-яёa-z0-9])/i },
  { label: '«разберите сами»', re: /(?:^|[^а-яёa-z0-9])разбер(?:ите|итесь)\s+сами(?=$|[^а-яёa-z0-9])/i },
  { label: '«etc.»', re: /(?:^|[^а-яёa-z0-9])etc\.(?=$|\s|[.,;:!?)])/i },
];

export function detectSlopPhrases(text: string): string[] {
  if (!text) return [];
  const hits: string[] = [];
  for (const p of SLOP_PHRASE_PATTERNS) {
    if (p.re.test(text)) hits.push(p.label);
  }
  return hits;
}

/**
 * Computes share of Latin letters vs all letters (Cyrillic + Latin) AFTER stripping:
 * - parentheticals `(...)` (original terms like `(Congestion Control)` are expected!),
 * - inline code `` `...` `` and fenced blocks,
 * - URLs and CLI-looking flags.
 */
export function computeLatinRatioOutsideCodeAndParens(text: string): number {
  if (!text) return 0;
  let cleaned = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\([^()]*\)/g, ' ');
  // Remove one more pass for simple nested parens
  cleaned = cleaned.replace(/\([^()]*\)/g, ' ');

  const latinMatches = cleaned.match(/[a-zA-Z]/g);
  const cyrMatches = cleaned.match(/[а-яА-ЯёЁ]/g);
  const latin = latinMatches ? latinMatches.length : 0;
  const cyr = cyrMatches ? cyrMatches.length : 0;
  const total = latin + cyr;
  if (total < 20) return 0;
  return latin / total;
}

export type LessonQualityIssueCode =
  | 'thin_theory'
  | 'missing_analogy'
  | 'missing_traps'
  | 'missing_flashcards'
  | 'missing_quiz'
  | 'missing_qa_breakdown'
  | 'incomplete_quiz_options'
  | 'slop_detected'
  | 'english_ratio';

export interface LessonQualityIssue {
  code: LessonQualityIssueCode;
  message: string;
}

export interface LessonQualityReport {
  ok: boolean;
  latinRatio: number;
  paragraphCount: number;
  plainChars: number;
  trapCount: number;
  flashcardCount: number;
  quizCount: number;
  qaBreakdownCount: number;
  slopHits: string[];
  issues: LessonQualityIssue[];
}

export function validateLessonQuality(
  raw: unknown,
  depth: StudyDepthMode = 'auto',
  opts?: { materialType?: 'lecture' | 'qa_bank'; expectedQaCount?: number },
): LessonQualityReport {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const isQaMode = opts?.materialType === 'qa_bank' && (opts.expectedQaCount ?? 0) >= 4;
  const expectedQa = isQaMode ? Math.max(4, Math.round(opts!.expectedQaCount!)) : 0;

  const plain = typeof obj.plain === 'string' ? obj.plain.trim() : '';
  const analogy = typeof obj.analogy === 'string' ? obj.analogy.trim() : '';
  const paragraphs = plain.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length >= 40);

  const trapsRaw = Array.isArray(obj.examTraps) ? obj.examTraps : [];
  const trapCount = trapsRaw.filter((t) => t && typeof t === 'object' && String((t as Record<string, unknown>).trap ?? '').trim().length >= 8).length;

  const qaRaw = Array.isArray(obj.qaBreakdown) ? obj.qaBreakdown : [];
  const qaBreakdownCount = qaRaw.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const rec = item as Record<string, unknown>;
    return String(rec.questionRu ?? '').trim().length >= 4 && String(rec.correctAnswerRu ?? '').trim().length >= 1;
  }).length;

  const fcRaw = Array.isArray(obj.flashcards) ? obj.flashcards : [];
  const flashcardCount = fcRaw.filter((c) => {
    if (!c || typeof c !== 'object') return false;
    const rec = c as Record<string, unknown>;
    return String(rec.front ?? '').trim().length >= 4 && String(rec.back ?? '').trim().length >= 2;
  }).length;

  const quizRaw = Array.isArray(obj.quizList) ? obj.quizList : [];
  const validQuizzes = quizRaw.filter((q) => {
    if (!q || typeof q !== 'object') return false;
    const rec = q as Record<string, unknown>;
    const optsArr = Array.isArray(rec.options) ? rec.options.map((x) => String(x ?? '').trim()).filter(Boolean) : [];
    const exp = String(rec.explanation ?? '').trim();
    return String(rec.question ?? '').trim().length >= 6 && optsArr.length >= 4 && exp.length >= 12;
  });
  const quizCount = validQuizzes.length;

  const minParagraphs = isQaMode ? 2 : depth === 'express' ? 2 : 3;
  const minPlainChars = isQaMode ? 320 : depth === 'express' ? 420 : 650;
  const minTraps = 2;
  const qaMinRequired = isQaMode ? Math.max(4, Math.floor(expectedQa * 0.9)) : 4;
  const minFlashcards = isQaMode ? qaMinRequired : 4;
  const minQuiz = isQaMode ? qaMinRequired : 4;

  const prosePieces: string[] = [
    typeof obj.title === 'string' ? obj.title : '',
    typeof obj.summary === 'string' ? obj.summary : '',
    plain,
    analogy,
  ];
  for (const t of trapsRaw) {
    if (t && typeof t === 'object') {
      const rec = t as Record<string, unknown>;
      prosePieces.push(String(rec.trap ?? ''), String(rec.whyWrong ?? ''), String(rec.rightAnswer ?? ''));
    }
  }
  for (const q of quizRaw) {
    if (q && typeof q === 'object') {
      const rec = q as Record<string, unknown>;
      prosePieces.push(String(rec.question ?? ''), String(rec.explanation ?? ''));
    }
  }
  const combinedProse = prosePieces.join('\n');
  const slopHits = detectSlopPhrases(combinedProse);
  const latinRatio = computeLatinRatioOutsideCodeAndParens(
    [plain, analogy, typeof obj.summary === 'string' ? obj.summary : ''].join('\n'),
  );

  const issues: LessonQualityIssue[] = [];
  if (paragraphs.length < minParagraphs || plain.length < minPlainChars) {
    issues.push({
      code: 'thin_theory',
      message: `Теория (plain) слишком короткая: ${paragraphs.length} абз., ${plain.length} симв. (нужно минимум ${minParagraphs} абз. и от ${minPlainChars} симв.).`,
    });
  }
  if (analogy.length < 40) {
    issues.push({
      code: 'missing_analogy',
      message: 'Аналогия (analogy) пустая или слишком поверхностная (нужно 2–4 предложения).',
    });
  }
  if (trapCount < minTraps) {
    issues.push({
      code: 'missing_traps',
      message: `Недостаточно экзаменационных ловушек (examTraps): ${trapCount} (нужно минимум ${minTraps}).`,
    });
  }
  if (isQaMode && qaBreakdownCount < qaMinRequired) {
    issues.push({
      code: 'missing_qa_breakdown',
      message: `Неполный разбор вопросов (qaBreakdown): ${qaBreakdownCount} из ${expectedQa}. Обязан перевести и разобрать КАЖДЫЙ вопрос батча!`,
    });
  }
  if (flashcardCount < minFlashcards) {
    issues.push({
      code: 'missing_flashcards',
      message: `Недостаточно карточек зубрёжки (flashcards): ${flashcardCount} (нужно минимум ${minFlashcards} Q→A карточек).`,
    });
  }
  if (quizCount < minQuiz) {
    issues.push({
      code: 'missing_quiz',
      message: `Недостаточно полноценных вопросов квиза (quizList): ${quizCount} (нужно минимум ${minQuiz} вопросов по 4 варианта и подробное explanation).`,
    });
  }
  if (quizRaw.length > 0 && quizCount < quizRaw.length) {
    issues.push({
      code: 'incomplete_quiz_options',
      message: 'Некоторые вопросы квиза имеют меньше 4 вариантов или слишком короткое объяснение.',
    });
  }
  if (slopHits.length > 0) {
    issues.push({
      code: 'slop_detected',
      message: `Обнаружены запрещённые фразы-отписки: ${slopHits.join(', ')}. Раскрой все детали полностью!`,
    });
  }
  if (latinRatio > 0.4) {
    const pct = Math.round(latinRatio * 100);
    issues.push({
      code: 'english_ratio',
      message: `Слишком много непереведённого иностранного текста вне скобок и кода (${pct}%, лимит 40%). Переведи все объяснения на русский в формате «Русский перевод (Original Term)»!`,
    });
  }

  return {
    ok: issues.length === 0,
    latinRatio,
    paragraphCount: paragraphs.length,
    plainChars: plain.length,
    trapCount,
    flashcardCount,
    quizCount,
    qaBreakdownCount,
    slopHits,
    issues,
  };
}

export function formatQualityRetryFeedback(issues: LessonQualityIssue[]): string {
  if (issues.length === 0) return '';
  return [
    '⚠️ ПРЕДЫДУЩАЯ ПОПЫТКА НЕ ПРОШЛА ПРОВЕРКУ КАЧЕСТВА. ИСПРАВЬ КАЖДЫЙ ПУНКТ:',
    ...issues.map((it, idx) => `${idx + 1}. ${it.message}`),
    'Выдай полностью переработанный, глубокий русский урок строго со всеми квотами и без отписок!',
  ].join('\n');
}
