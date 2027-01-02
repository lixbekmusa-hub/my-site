/**
 * Pure shared Q&A Exam Bank detector, deterministic question extractor,
 * anti-collapse lesson quota calculator, and blueprint coverage guardrail.
 * Zero external dependencies: runs identically in Cloudflare Workers, Express, and Browser.
 */

export type StudyDepthModeShared = 'auto' | 'express' | 'deep';
export type StudyMaterialMode = 'auto' | 'lecture' | 'qa_bank';
export type DetectedMaterialType = 'lecture' | 'qa_bank';

export interface ExtractedQaItem {
  qIndex: number; // 1-based sequential index across entire document
  sourceNumber?: string; // original question number from source text (e.g. "142")
  question: string;
  options?: string[];
  answer: string;
  chunkIndex: number; // 1-based approximate chunk index
}

export interface ChunkIndexItem {
  chunkIndex: number;
  markerRange: string;
  topics: string[];
  detectedQAItemsCount: number;
  keyFacts: string[];
  summary?: string;
}

export interface MaterialDetectionResult {
  mode: DetectedMaterialType;
  confidence: number;
  qaSignalCount: number;
  numberedItemCount: number;
  questionMarkCount: number;
  reason: string;
}

export interface LessonQuotaResult {
  minLessons: number;
  targetLessons: number;
  itemsPerLesson: number;
}

export interface BlueprintCoverageReport {
  ok: boolean;
  chunksCount: number;
  coveredChunks: number[];
  missingChunks: number[];
  lessonCount: number;
  minLessons: number;
  targetLessons: number;
  shortfall: number;
  reasons: string[];
}

export interface DeterministicOutlineDraft {
  order: number;
  title: string;
  summary: string;
  objective: string;
  sourceRef: string;
  estimatedMinutes: number;
  keyTopics: string[];
  requiredFacts: string[];
  chunkIndices: number[];
  qaIndices?: number[];
  qaRangeLabel?: string;
}

/**
 * Heuristic language detector returning a human-readable Russian translation label.
 */
export function detectSourceLanguageHint(text: string): string {
  const sample = text.slice(0, 24_000);
  const lower = sample.toLowerCase();

  // Kazakh Cyrillic markers
  const kazakhChars = (sample.match(/[қғңүұөәіһ]/gi) ?? []).length;
  if (kazakhChars >= 6) return 'Казахский → Русский';

  // Uzbek Latin strong indicators (handles straight and curly apostrophes)
  const uzbekNorm = lower.replace(/[’`ʻʼ‘]/g, "'");
  const uzbekWords = uzbekNorm.match(/\b(savol|javob|to'g'ri|nima|uchun|qanday|qaysi|bilan|bo'lgan|bo'ladi|kerak|mumkin|emas|haqida|yoki|agar|uchun|va|bu|qilinadi|beriladi|hisoblanadi|deganda|tushuniladi|usuli|tizimi|xavfsizlik|montaj|tayyorgarlik)\b/g) ?? [];
  const uzbekApostrophes = (uzbekNorm.match(/(?:o'|g')/g) ?? []).length;
  const cyrCount = (sample.match(/[а-яА-ЯёЁ]/g) ?? []).length;
  const latCount = (sample.match(/[a-zA-Z]/g) ?? []).length;

  if (uzbekWords.length >= 6 || (uzbekApostrophes >= 8 && uzbekWords.length >= 3)) {
    if (cyrCount > latCount * 0.6) return 'Узбекский / Русский';
    return 'Узбекский → Русский';
  }

  // Uzbek Cyrillic
  const uzbekCyrChars = (sample.match(/[ўқғҳ]/gi) ?? []).length;
  if (uzbekCyrChars >= 5) return 'Узбекский (кир.) → Русский';

  if (latCount > cyrCount * 1.4 && latCount > 40) {
    return 'Английский → Русский';
  }

  if (cyrCount > 40) return 'Русский';
  return 'Русский';
}

const QUESTION_START_RE = /^\s*(?:(?:savol|вопрос|question|q|№|#)\s*)?(\d{1,4})\s*(?:[-–]\s*(?:savol|вопрос)\s*)?[.):\-–]\s+(\S[\s\S]*)$/i;
const EXPLICIT_QA_LABEL_RE = /^\s*(savol|вопрос|question|javob|ответ|answer|to['’`ʻʼ]?g['’`ʻʼ]?ri\s+javob|правильный\s+ответ|верны[йе]\s+ответ)\s*[:\-–.]\s*/i;
const OPTION_LINE_RE = /^\s*(?:\(?([A-Da-dА-Га-г1-4])\s*[).:\]]\s+)(\S[\s\S]*)$/;
const ANSWER_LINE_RE = /^\s*(?:(?:to['’`ʻʼ]?g['’`ʻʼ]?ri\s+javob|javobi?|правильный\s+ответ|верный\s+ответ|ответ|answer|ans|key|kalit)\s*[:\-–.]\s*)([\s\S]+)$/i;

/**
 * Splits text into numbered question blocks cleanly while preserving exact source ordering.
 */
function parseQuestionBlocksFromLines(lines: string[]): Array<{
  sourceNumber?: string;
  bodyLines: string[];
  startCharOffset: number;
}> {
  const blocks: Array<{ sourceNumber?: string; bodyLines: string[]; startCharOffset: number }> = [];
  let current: { sourceNumber?: string; bodyLines: string[]; startCharOffset: number } | null = null;
  let offset = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '');
    const trimmed = line.trim();
    const startMatch = trimmed.match(/^\s*(?:(?:savol|вопрос|question|№)\s*)?(\d{1,4})\s*(?:[-–]\s*(?:savol|вопрос)\s*)?[.)]\s+(\S.*)/i);
    const labeledStart = trimmed.match(/^\s*(?:savol|вопрос|question)\s*(\d{1,4})?\s*[:\-–.]\s+(\S.*)/i);

    let isNew = false;
    let srcNum: string | undefined;
    let firstText = trimmed;

    if (labeledStart) {
      isNew = true;
      srcNum = labeledStart[1] || undefined;
      firstText = labeledStart[2].trim();
    } else if (startMatch) {
      const numVal = Number(startMatch[1]);
      const rest = startMatch[2].trim();
      const prevNum = current?.sourceNumber ? Number(current.sourceNumber) : 0;
      const isOptionNumber = /^[1-4]$/.test(startMatch[1]) && current && prevNum > 0 && numVal <= 4 && prevNum > numVal;
      const looksLikeSubNumber = prevNum > 0 && numVal === prevNum + 1;
      const isAnswerLine = ANSWER_LINE_RE.test(trimmed);
      const lastLine = current?.bodyLines[current.bodyLines.length - 1] ?? '';
      const insideOptions = Boolean(current && /^\s*[A-Da-d]\)/.test(lastLine));
      // Prevent numbered sub-items inside an answer ("Javob:\n1. ...\n2. ...\n3. ...") from splitting into fake questions
      const insideAnswer = Boolean(current && current.bodyLines.some((l) => ANSWER_LINE_RE.test(l.trim())));
      const looksLikeResetSubList = insideAnswer && !looksLikeSubNumber && numVal <= 6 && !rest.includes('?') && !ANSWER_LINE_RE.test(rest);
      const startsWithExplicitKeyword = /^\s*(?:savol|вопрос|question|№)\s*\d/i.test(trimmed);
      if (
        !isOptionNumber
        && !isAnswerLine
        && (startsWithExplicitKeyword || !looksLikeResetSubList)
        && (looksLikeSubNumber || numVal >= 1)
        && rest.length >= 4
      ) {
        if (!insideOptions || looksLikeSubNumber || numVal > 4) {
          isNew = true;
          srcNum = startMatch[1];
          firstText = rest;
        }
      }
    }

    if (isNew) {
      if (current && current.bodyLines.join('\n').trim().length > 0) {
        blocks.push(current);
      }
      current = { sourceNumber: srcNum, bodyLines: [firstText], startCharOffset: offset };
    } else if (current) {
      current.bodyLines.push(line);
    }

    offset += rawLine.length + 1;
  }

  if (current && current.bodyLines.join('\n').trim().length > 0) {
    blocks.push(current);
  }

  return blocks;
}

/**
 * Deterministic extractor for exam Q&A banks.
 * Handles:
 * - Multi-line MCQ (`1. Question\nA) ...\nB) ...\nC) ...\nD) ...\nJavob: B`)
 * - Multi-line open Q&A (`1. Savol?\nJavob: ...` or `1. Вопрос?\nОтвет: ...`)
 * - Inline Q&A (`1. Question? Javob: Answer` or `1. Question? - Answer`)
 * - Marked correct option (`*B)`, `B) ... (to'g'ri)`, `B) ... ✓`, `[x] B)`)
 */
export function extractQaItemsDeterministic(
  text: string,
  chunkSize = 10_000,
): ExtractedQaItem[] {
  const clean = text.trim();
  if (!clean) return [];
  const lines = clean.split('\n');
  const rawBlocks = parseQuestionBlocksFromLines(lines);

  const items: ExtractedQaItem[] = [];
  const totalStep = Math.max(1_000, chunkSize - 1_000);

  for (const blk of rawBlocks) {
    const joined = blk.bodyLines.join('\n').trim();
    if (joined.length < 6) continue;

    // Skip pure TOC / non-question prose lines that have neither '?', nor answer label, nor options
    const hasAnswerKeyword = /\b(?:javobi?|ответ|answer|to['’`ʻʼ]?g['’`ʻʼ]?ri\s+javob|правильный\s+ответ|верный\s+ответ|kalit)\s*[:\-–.]/i.test(joined);
    const hasQuestionMark = joined.includes('?');
    const hasOptions = blk.bodyLines.some((l) => OPTION_LINE_RE.test(l));
    const hasMarkedCorrect = /[✓✔✅]|\(\s*to['’`ʻʼ]?g['’`ʻʼ]?ri\s*\)|\(\s*верн|\(\s*правильн|\[\s*x\s*\]|\*\s*[A-Da-d]\)/i.test(joined);

    if (!hasAnswerKeyword && !hasQuestionMark && !hasOptions && !hasMarkedCorrect) {
      // Allow inline "Question — Answer" only if sourceNumber exists and clearly has separator
      if (!blk.sourceNumber || !/\s[—–-]\s+\S{3,}/.test(joined)) continue;
    }

    const questionLines: string[] = [];
    const options: string[] = [];
    const answerLines: string[] = [];
    let markedOptionText = '';
    let state: 'q' | 'opt' | 'ans' = 'q';

    for (const rawLine of blk.bodyLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      // Explicit answer label line
      const ansMatch = trimmed.match(ANSWER_LINE_RE);
      if (ansMatch) {
        state = 'ans';
        const val = ansMatch[1].trim();
        if (val) answerLines.push(val);
        continue;
      }

      // Check inline "Question? Javob: Answer" inside single line
      if (state === 'q') {
        const inlineAns = trimmed.match(/^([\s\S]*?\??)\s+(?:to['’`ʻʼ]?g['’`ʻʼ]?ri\s+javob|javobi?|правильный\s+ответ|верный\s+ответ|ответ|answer|ans)\s*[:\-–.]\s*([\s\S]+)$/i);
        if (inlineAns) {
          if (inlineAns[1].trim()) questionLines.push(inlineAns[1].trim());
          if (inlineAns[2].trim()) answerLines.push(inlineAns[2].trim());
          state = 'ans';
          continue;
        }
      }

      // MCQ option line
      const optCheck = trimmed.replace(/^(\*|✅|✔|✓|\[\s*x\s*\])\s*/i, '');
      const isPrefixMarked = optCheck !== trimmed;
      const optMatch = optCheck.match(OPTION_LINE_RE);
      if (optMatch && (state !== 'ans' || options.length < 6)) {
        const optLabel = optMatch[1].toUpperCase();
        let optBody = optMatch[2].trim();
        const isSuffixMarked = /[✓✔✅]\s*$|\(\s*(?:to['’`ʻʼ]?g['’`ʻʼ]?ri|верно|правильно|\+)\s*\)\s*$/i.test(optBody);
        optBody = optBody.replace(/[✓✔✅]\s*$|\(\s*(?:to['’`ʻʼ]?g['’`ʻʼ]?ri|верно|правильно|\+)\s*\)\s*$/i, '').trim();
        const fullOpt = `${optLabel}) ${optBody}`;
        options.push(fullOpt);
        if (isPrefixMarked || isSuffixMarked) {
          markedOptionText = fullOpt;
        }
        state = 'opt';
        continue;
      }

      if (state === 'ans') {
        answerLines.push(trimmed);
      } else if (state === 'opt' && options.length > 0 && !trimmed.includes('?')) {
        // Continuation of previous option
        options[options.length - 1] = `${options[options.length - 1]} ${trimmed}`;
      } else {
        questionLines.push(trimmed);
      }
    }

    let question = questionLines
      .join(' ')
      .replace(EXPLICIT_QA_LABEL_RE, '')
      .replace(QUESTION_START_RE, '$2')
      .replace(/\s+/g, ' ')
      .trim();
    let answer = answerLines.join(' ').replace(/\s+/g, ' ').trim();

    // If no explicit Javob:/Ответ: line, check for marked option
    if (!answer && markedOptionText) {
      answer = markedOptionText;
    }

    // If single line contains "Question? Answer..." or "Question — Answer..."
    if (!answer && question.includes('?')) {
      const qIdx = question.indexOf('?');
      const afterQ = question.slice(qIdx + 1).replace(/^[\s—–:\-]+/, '').trim();
      if (afterQ.length >= 2 && options.length === 0) {
        answer = afterQ;
        question = question.slice(0, qIdx + 1).trim();
      }
    } else if (!answer && options.length === 0 && /\s+[—–]\s+/.test(question)) {
      const parts = question.split(/\s+[—–]\s+/);
      if (parts.length >= 2) {
        question = parts[0].trim();
        answer = parts.slice(1).join(' — ').trim();
      }
    }

    if (!question || question.length < 4) continue;

    // Resolve letter-only answer like "B" -> full option text "B) ..."
    if (answer && options.length > 0 && /^[A-Da-dА-Га-г1-4]\s*[).]?$/.test(answer)) {
      const letter = answer.replace(/[^A-Za-zА-Яа-я0-9]/g, '').toUpperCase();
      const matchedOpt = options.find((o) => o.toUpperCase().startsWith(`${letter})`));
      if (matchedOpt) answer = matchedOpt;
    }

    const chunkIndex = Math.max(1, Math.floor(blk.startCharOffset / totalStep) + 1);
    items.push({
      qIndex: items.length + 1,
      sourceNumber: blk.sourceNumber,
      question: question.slice(0, 600),
      options: options.length >= 2 ? options.slice(0, 6).map((o) => o.slice(0, 260)) : undefined,
      answer: (answer || '').slice(0, 900),
      chunkIndex,
    });
  }

  return items;
}

/**
 * Detects whether a document is a structured Q&A / exam question bank or a prose lecture/textbook.
 */
export function detectMaterialMode(
  text: string,
  userMode: StudyMaterialMode = 'auto',
  preExtractedQaCount?: number,
): MaterialDetectionResult {
  const sample = text || '';
  const questionMarkCount = (sample.match(/\?/g) ?? []).length;
  const labelMatches = (sample.match(/(?:^|\n)\s*(?:savol|javob|вопрос|ответ|question|answer|to['’`ʻʼ]?g['’`ʻʼ]?ri\s+javob|правильный\s+ответ)\s*[:\-–.]/gim) ?? []).length;
  const numberedLines = (sample.match(/(?:^|\n)\s*(?:(?:savol|вопрос|question)\s*)?\d{1,4}\s*[.)]\s+\S/gim) ?? []).length;
  const optionLines = (sample.match(/(?:^|\n)\s*[A-Da-dА-Га-г]\)\s+\S/gm) ?? []).length;
  const extractedCount = typeof preExtractedQaCount === 'number'
    ? preExtractedQaCount
    : extractQaItemsDeterministic(sample).length;

  const qaSignalCount = Math.max(extractedCount, Math.floor((labelMatches + optionLines * 0.5) / 2));

  if (userMode === 'lecture') {
    return {
      mode: 'lecture',
      confidence: 1,
      qaSignalCount,
      numberedItemCount: numberedLines,
      questionMarkCount,
      reason: 'Выбрано пользователем: Учебник / Лекция',
    };
  }
  if (userMode === 'qa_bank') {
    return {
      mode: 'qa_bank',
      confidence: 1,
      qaSignalCount,
      numberedItemCount: numberedLines,
      questionMarkCount,
      reason: `Выбрано пользователем: Банк вопросов (${extractedCount} шт.)`,
    };
  }

  const isQaBank =
    extractedCount >= 8
    || (labelMatches >= 6 && questionMarkCount >= 4)
    || (numberedLines >= 10 && (questionMarkCount >= 6 || optionLines >= 12 || labelMatches >= 4))
    || (questionMarkCount >= 18 && numberedLines >= 6);

  if (isQaBank) {
    return {
      mode: 'qa_bank',
      confidence: Math.min(0.99, 0.65 + Math.min(0.34, extractedCount * 0.008)),
      qaSignalCount: Math.max(extractedCount, Math.floor(labelMatches / 2)),
      numberedItemCount: numberedLines,
      questionMarkCount,
      reason: `Авто-детект Q&A банка: ${extractedCount} вопр., ${labelMatches} меток Savol/Javob/Вопрос/Ответ, ${optionLines} вариантов A–D`,
    };
  }

  return {
    mode: 'lecture',
    confidence: 0.85,
    qaSignalCount,
    numberedItemCount: numberedLines,
    questionMarkCount,
    reason: 'Авто-детект: связный учебник / лекция / конспект',
  };
}

/**
 * Strict mathematical lesson count quotas preventing 21 chunks / 200 questions from collapsing into 1 lesson.
 */
export function computeLessonQuota(params: {
  totalChars: number;
  chunksCount: number;
  detectedQACount: number;
  depth: StudyDepthModeShared;
  materialType: DetectedMaterialType;
}): LessonQuotaResult {
  const chunksCount = Math.max(1, Math.round(params.chunksCount));
  const qaCount = Math.max(0, Math.round(params.detectedQACount));

  if (params.depth === 'express') {
    const min = Math.min(chunksCount, 3);
    const target = Math.max(min, Math.min(5, chunksCount <= 3 ? chunksCount : 4));
    const itemsPerLesson = qaCount > 0 ? Math.max(1, Math.ceil(qaCount / target)) : 0;
    return { minLessons: min, targetLessons: target, itemsPerLesson };
  }

  if (params.materialType === 'qa_bank' && qaCount >= 8) {
    if (params.depth === 'deep') {
      // Full cramming: 10–15 questions per lesson (298 Q&As -> 25 lessons at 12/lesson)
      const itemsPerLesson = qaCount >= 100 ? 12 : Math.min(12, Math.max(8, Math.ceil(qaCount / 10)));
      const target = Math.max(1, Math.ceil(qaCount / itemsPerLesson));
      return { minLessons: target, targetLessons: target, itemsPerLesson };
    }
    // Auto (smart): 18–25 questions per lesson (298 Q&As -> 15 lessons at 20/lesson, saves ~32% calls!)
    const itemsPerLesson = qaCount >= 200 ? 20 : qaCount >= 90 ? 18 : qaCount >= 36 ? 15 : Math.min(12, qaCount);
    const target = Math.max(1, Math.ceil(qaCount / itemsPerLesson));
    const min = Math.max(1, Math.ceil(qaCount / 25));
    return { minLessons: Math.min(min, target), targetLessons: target, itemsPerLesson };
  }

  // Lecture / textbook mode
  if (params.depth === 'deep') {
    const min = chunksCount <= 2 ? chunksCount : Math.max(2, Math.ceil(chunksCount * 0.9));
    return { minLessons: min, targetLessons: chunksCount, itemsPerLesson: 0 };
  }

  // Auto lecture: for 21 chunks -> min 11, target 14!
  if (chunksCount <= 1) {
    const shortTarget = params.totalChars > 3_500 ? 3 : 2;
    return { minLessons: params.totalChars > 1_200 ? 2 : 1, targetLessons: shortTarget, itemsPerLesson: 0 };
  }
  const min = Math.max(Math.min(chunksCount, 4), Math.ceil(chunksCount * 0.5));
  const target = Math.max(min, Math.min(chunksCount, Math.ceil(chunksCount * 0.67)));
  return { minLessons: min, targetLessons: target, itemsPerLesson: 0 };
}

/**
 * Normalizes a lesson outline's `chunkIndices` strictly inside [1..chunksCount].
 */
export function normalizeChunkIndices(raw: unknown, chunksCount: number): number[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<number>();
  for (const item of raw) {
    const n = typeof item === 'number' ? Math.round(item) : Number(String(item).trim());
    if (Number.isFinite(n) && n >= 1 && n <= chunksCount) {
      out.add(n);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

/**
 * Checks whether a blueprint honors `minLessons` AND covers 100% of chunks `1..chunksCount`.
 */
export function evaluateBlueprintCoverage(
  outlines: Array<{ chunkIndices?: unknown }>,
  chunksCount: number,
  minLessons: number,
  targetLessons: number,
): BlueprintCoverageReport {
  const safeChunks = Math.max(1, chunksCount);
  const coveredSet = new Set<number>();
  for (const o of outlines) {
    for (const ci of normalizeChunkIndices(o.chunkIndices, safeChunks)) {
      coveredSet.add(ci);
    }
  }
  const missingChunks: number[] = [];
  for (let i = 1; i <= safeChunks; i += 1) {
    if (!coveredSet.has(i)) missingChunks.push(i);
  }
  const lessonCount = outlines.length;
  const shortfall = Math.max(0, minLessons - lessonCount);
  const reasons: string[] = [];
  if (shortfall > 0) {
    reasons.push(`Мало уроков: модель вернула ${lessonCount}, минимум по объёму — ${minLessons} (цель ${targetLessons}).`);
  }
  if (missingChunks.length > 0) {
    reasons.push(`Пропущены фрагменты (${missingChunks.length}/${safeChunks}): ${missingChunks.join(', ')}.`);
  }
  return {
    ok: shortfall === 0 && missingChunks.length === 0,
    chunksCount: safeChunks,
    coveredChunks: Array.from(coveredSet).sort((a, b) => a - b),
    missingChunks,
    lessonCount,
    minLessons,
    targetLessons,
    shortfall,
    reasons,
  };
}

/**
 * Deterministically slices extracted Q&A items into sequential zero-loss lessons.
 */
export function buildDeterministicQaOutlines(
  qaItems: ExtractedQaItem[],
  itemsPerLesson: number,
  languageHint: string,
): DeterministicOutlineDraft[] {
  const step = Math.max(4, Math.min(60, Math.round(itemsPerLesson)));
  const outlines: DeterministicOutlineDraft[] = [];

  for (let start = 0; start < qaItems.length; start += step) {
    const batch = qaItems.slice(start, start + step);
    if (batch.length === 0) continue;
    const first = batch[0];
    const last = batch[batch.length - 1];
    // Use strict sequential 1-based range (qIndex) unless sourceNumber is cleanly monotonic matching batch length.
    // This guarantees we NEVER emit corrupted headers like "Вопросы 1-3" or "Вопросы 15-3".
    const firstSrcNum = first.sourceNumber && /^\d+$/.test(first.sourceNumber.trim()) ? Number(first.sourceNumber.trim()) : NaN;
    const lastSrcNum = last.sourceNumber && /^\d+$/.test(last.sourceNumber.trim()) ? Number(last.sourceNumber.trim()) : NaN;
    const sourceRangeIsConsistent =
      Number.isFinite(firstSrcNum)
      && Number.isFinite(lastSrcNum)
      && firstSrcNum >= 1
      && lastSrcNum >= firstSrcNum
      && (lastSrcNum - firstSrcNum + 1) === batch.length;
    const firstLabel = sourceRangeIsConsistent ? String(firstSrcNum) : String(start + 1);
    const lastLabel = sourceRangeIsConsistent ? String(lastSrcNum) : String(start + batch.length);
    const rangeLabel = firstLabel === lastLabel
      ? `Вопрос ${firstLabel}`
      : `Вопросы ${firstLabel}–${lastLabel}`;
    const chunkSet = new Set(batch.map((q) => Math.max(1, q.chunkIndex)));
    const order = outlines.length + 1;

    outlines.push({
      order,
      title: `Урок ${order}: ${rangeLabel}`,
      summary: `Полный разбор, перевод (${languageHint}) и закрепление ${batch.length} экзаменационных вопросов (${rangeLabel}).`,
      objective: `Освоить точные правильные ответы, ловушки и карточки зубрёжки для всех ${batch.length} вопросов блока.`,
      sourceRef: rangeLabel,
      estimatedMinutes: Math.max(8, Math.round(batch.length * 1.2)),
      keyTopics: batch.slice(0, 6).map((q) => q.question.slice(0, 72)),
      requiredFacts: [],
      chunkIndices: Array.from(chunkSet).sort((a, b) => a - b),
      qaIndices: batch.map((q) => q.qIndex),
      qaRangeLabel: rangeLabel,
    });
  }

  return outlines;
}

/**
 * Deterministic fallback when LLM collapses a lecture plan or drops chunks:
 * slices `1..chunksCount` evenly into non-empty lessons guaranteeing 100% coverage.
 */
export function buildDeterministicChunkOutlines(
  chunksCount: number,
  targetLessons: number,
  chunkIndexes: ChunkIndexItem[] = [],
  courseTitle = 'Учебный курс',
): DeterministicOutlineDraft[] {
  const total = Math.max(1, chunksCount);
  const desired = Math.max(1, Math.min(total, targetLessons));
  const indexMap = new Map<number, ChunkIndexItem>();
  for (const item of chunkIndexes) indexMap.set(item.chunkIndex, item);

  const outlines: DeterministicOutlineDraft[] = [];
  for (let l = 0; l < desired; l += 1) {
    const startIdx = Math.floor((l * total) / desired) + 1;
    const endIdx = Math.floor(((l + 1) * total) / desired);
    if (endIdx < startIdx) continue;
    const chunkIndices: number[] = [];
    const topics: string[] = [];
    const facts: string[] = [];
    const markers: string[] = [];
    for (let c = startIdx; c <= endIdx; c += 1) {
      chunkIndices.push(c);
      const meta = indexMap.get(c);
      if (meta) {
        if (meta.markerRange) markers.push(meta.markerRange);
        for (const t of meta.topics ?? []) {
          if (t && !topics.includes(t) && topics.length < 6) topics.push(t);
        }
        for (const f of meta.keyFacts ?? []) {
          if (f && !facts.includes(f) && facts.length < 8) facts.push(f);
        }
      }
    }
    const order = outlines.length + 1;
    const sourceRef = markers.length > 0
      ? (markers.length === 1 ? markers[0] : `${markers[0]} — ${markers[markers.length - 1]}`)
      : (startIdx === endIdx ? `Фрагмент ${startIdx}` : `Фрагменты ${startIdx}–${endIdx}`);
    const titleTopic = topics[0] ? `: ${topics[0].slice(0, 64)}` : `: Блок ${order} (${sourceRef})`;

    outlines.push({
      order,
      title: `Урок ${order}${titleTopic}`,
      summary: `Детальный разбор материала (${sourceRef}) из курса «${courseTitle}» без сокращений.`,
      objective: `Разобрать ключевые определения, факты и экзаменационные ловушки для фрагментов ${startIdx}–${endIdx}.`,
      sourceRef,
      estimatedMinutes: Math.max(10, chunkIndices.length * 8),
      keyTopics: topics.length > 0 ? topics : [`Фрагменты ${startIdx}–${endIdx}`],
      requiredFacts: facts.length > 0 ? facts : [`Полный разбор всех фактов из ${sourceRef}`],
      chunkIndices,
    });
  }

  return outlines;
}

/**
 * Formats a compact Markdown cheat sheet from extracted Q&A items when building fallback blueprints.
 */
export function buildCompactQaCheatSheet(
  courseTitle: string,
  qaItems: ExtractedQaItem[],
  languageHint: string,
): string {
  const sample = qaItems.slice(0, 25);
  const lines = [
    `# Шпаргалка: ${courseTitle}`,
    '',
    `## Обзор банка вопросов`,
    `- Всего распознано вопросов: **${qaItems.length}**`,
    `- Языковой маршрут: **${languageHint}**`,
    `- Все вопросы распределены по последовательным урокам без пропусков.`,
    '',
    `## Первые ключевые вопросы (быстрый ориентир)`,
    ...sample.map((q) => `- **#${q.sourceNumber || q.qIndex}:** ${q.question.slice(0, 140)}${q.answer ? ` → *${q.answer.slice(0, 120)}*` : ''}`),
    '',
    `## Быстрый чек-лист перед экзаменом`,
    `- Пройти карточки зубрёжки (Active Recall) в каждом уроке.`,
    `- Проверить ответы в мини-квизе (по всем ${qaItems.length} вопросам).`,
    `- Особое внимание уделить ловушкам и похожим формулировкам.`,
  ];
  return lines.join('\n');
}

/**
 * Pure zero-LLM blueprint builder for `qa_bank` sources (< 5 ms, 0 API tokens spent!).
 * Skips both map_chunk AND blueprint LLM calls completely.
 */
export function buildCompactQaBlueprint(params: {
  title: string;
  qaItems: ExtractedQaItem[];
  totalChars: number;
  chunksCount: number;
  depth: StudyDepthModeShared;
  languageHint: string;
}): {
  courseTitle: string;
  detectedLanguage: string;
  difficulty: 'С нуля' | 'Средний' | 'Продвинутый';
  totalEstimatedMinutes: number;
  overview: string;
  examCheatSheet: string;
  lessonOutlines: DeterministicOutlineDraft[];
  materialType: 'qa_bank';
  coverage: {
    materialType: 'qa_bank';
    chunksCount: number;
    coveredChunksCount: number;
    detectedQACount: number;
    lessonCount: number;
    minLessons: number;
    targetLessons: number;
    repairedDeterministically: boolean;
    languageHint: string;
  };
} {
  const quota = computeLessonQuota({
    totalChars: params.totalChars,
    chunksCount: params.chunksCount,
    detectedQACount: params.qaItems.length,
    depth: params.depth,
    materialType: 'qa_bank',
  });
  const outlines = buildDeterministicQaOutlines(
    params.qaItems,
    quota.itemsPerLesson || 20,
    params.languageHint,
  );
  const courseTitle = params.title.trim() || 'Экзаменационный банк вопросов';
  return {
    courseTitle,
    detectedLanguage: params.languageHint,
    difficulty: params.qaItems.length >= 120 ? 'Продвинутый' : 'Средний',
    totalEstimatedMinutes: outlines.reduce((acc, o) => acc + o.estimatedMinutes, 0),
    overview: `Мгновенно нарезанный экзаменационный курс: ${params.qaItems.length} вопросов в ${outlines.length} уроках без потерь (${params.languageHint}). План построен локально за 0 LLM-запросов.`,
    examCheatSheet: buildCompactQaCheatSheet(courseTitle, params.qaItems, params.languageHint),
    lessonOutlines: outlines,
    materialType: 'qa_bank',
    coverage: {
      materialType: 'qa_bank',
      chunksCount: params.chunksCount,
      coveredChunksCount: params.chunksCount,
      detectedQACount: params.qaItems.length,
      lessonCount: outlines.length,
      minLessons: quota.minLessons,
      targetLessons: quota.targetLessons,
      repairedDeterministically: false,
      languageHint: params.languageHint,
    },
  };
}

