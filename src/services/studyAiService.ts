/**
 * Client-side SSE orchestration service for the Study AI Exam Prep Suite.
 * Implements 45s idle timeout, 300s max total timeout, live HUD telemetry,
 * Map-Reduce chunking, and checkpointed lesson generation (resume anytime).
 */
import {
  formatQualityRetryFeedback,
  validateLessonQuality,
  type StudyDepthMode,
  type StudySourceKind,
} from '../../functions/api/study/studySchemas';
import {
  detectMaterialMode,
  detectSourceLanguageHint,
  extractQaItemsDeterministic,
  type ChunkIndexItem,
  type DetectedMaterialType,
  type ExtractedQaItem,
  type StudyMaterialMode,
} from '../../functions/api/study/qaExtractor';
import { buildAiRouterHeaders } from './aiRouterClient';
import {
  extractAudioChunksClient,
  extractPdfClient,
  extractTextFile,
  extractVideoClient,
  mergeTimestampedNotes,
  selectRelevantContextForOutline,
  splitIntoOverlappingChunks,
  type ExtractedImageFrame,
} from './studySourceExtractor';
import {
  saveGeneratedLesson,
  saveStudySource,
  type GeneratedStudyLesson,
  type LessonOutlineItem,
  type StudyBlueprint,
  type StudyBlueprintCoverage,
  type StudyExamTrap,
  type StudyFlashcard,
  type StudyQaBreakdownItem,
  type StudyQuizItem,
  type StudySourceRecord,
} from './studySourcesDb';

export type PlannedLessonStatus = 'pending' | 'generating' | 'done' | 'error';

export interface PlannedLessonProgressItem {
  order: number;
  title: string;
  sourceRef: string;
  qaCount?: number;
  status: PlannedLessonStatus;
  cardsCount?: number;
  quizCount?: number;
}

export interface StudyProgressUpdate {
  phase: 'extract' | 'ocr' | 'transcribe' | 'map' | 'blueprint' | 'lessons' | 'done' | 'error';
  message: string;
  detail?: string;
  percent: number; // 0..100
  logs?: string[];
  plannedLessons?: PlannedLessonProgressItem[];
  coverageLabel?: string;
}

const IDLE_TIMEOUT_MS = 45_000;
const MAX_TOTAL_TIMEOUT_MS = 300_000;

async function postSseJson<T>(
  url: string,
  payload: Record<string, unknown>,
  onTick?: (info: { stage?: string; approxTokens?: number; elapsedMs?: number; message?: string }) => void,
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const startedAt = Date.now();
  let timedOutReason = '';

  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);

  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const resetIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      timedOutReason = 'Превышено время ожидания ответа от сервера (45 сек без данных).';
      controller.abort();
    }, IDLE_TIMEOUT_MS);
  };
  const maxTimer = setTimeout(() => {
    timedOutReason = 'Превышен максимальный лимит выполнения запроса (5 мин).';
    controller.abort();
  }, MAX_TOTAL_TIMEOUT_MS);

  resetIdle();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...buildAiRouterHeaders() },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      let errMsg = `HTTP ${res.status}: ошибка сервера`;
      try {
        const errBody = (await res.json()) as { error?: string; code?: string };
        if (errBody?.error) {
          errMsg = `HTTP ${res.status}${errBody.code ? ` (${errBody.code})` : ''}: ${errBody.error}`;
        }
      } catch {
        // Ignore parse error
      }
      throw new Error(errMsg);
    }

    if (!res.body) {
      throw new Error('HTTP 502: сервер вернул пустой поток ответа.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalData: T | undefined;
    let streamError = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      resetIdle();
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        const lines = block.split('\n');
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith(':')) continue; // keepalive comment
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length === 0) continue;
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (eventName === 'status' || eventName === 'delta') {
          onTick?.({
            stage: typeof parsed.stage === 'string' ? parsed.stage : undefined,
            approxTokens: typeof parsed.approxTokens === 'number' ? parsed.approxTokens : undefined,
            elapsedMs: typeof parsed.elapsedMs === 'number' ? parsed.elapsedMs : Date.now() - startedAt,
            message: typeof parsed.message === 'string' ? parsed.message : undefined,
          } as { stage?: string; approxTokens?: number; elapsedMs?: number; message?: string });
        } else if (eventName === 'complete') {
          finalData = parsed.data as T;
          const route = parsed.route as { provider?: string; model?: string; maskedKey?: string; endpointUrl?: string; latencyMs?: number } | undefined;
          if (route?.provider) {
            console.info(
              `[study] [provider=${route.provider}] ${route.endpointUrl || ''} · model=${route.model || ''} · key=${route.maskedKey || ''} · HTTP 200 (${route.latencyMs ?? 0}ms)`,
            );
          }
        } else if (eventName === 'error') {
          const status = typeof parsed.status === 'number' ? parsed.status : undefined;
          const code = typeof parsed.code === 'string' ? parsed.code : undefined;
          const rawMessage = typeof parsed.message === 'string' ? parsed.message : 'Ошибка потоковой генерации.';
          streamError = `${status ? `HTTP ${status}` : 'STREAM'}${code ? ` (${code})` : ''}: ${rawMessage}`;
        }
      }
    }

    if (streamError) throw new Error(streamError);
    if (finalData === undefined) throw new Error('JSON_ERROR: поток завершился без итоговых данных.');
    return finalData;
  } catch (err) {
    if (timedOutReason) throw new Error(`HTTP 504 (TIMEOUT): ${timedOutReason}`);
    throw err;
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    clearTimeout(maxTimer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

async function runOcrBatches(
  frames: ExtractedImageFrame[],
  title: string,
  onProgress: (msg: string, ratio: number) => void,
  signal?: AbortSignal,
): Promise<Array<{ marker: string; text: string; visualNotes: string }>> {
  const results: Array<{ marker: string; text: string; visualNotes: string }> = [];
  const batchSize = 3;
  for (let i = 0; i < frames.length; i += batchSize) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const slice = frames.slice(i, i + batchSize);
    const end = Math.min(frames.length, i + batchSize);
    onProgress(`OCR слайдов/страниц: ${i + 1}–${end} из ${frames.length}`, i / Math.max(1, frames.length));
    const resp = await postSseJson<{ items?: Array<{ marker: string; text: string; visualNotes: string }> }>(
      '/api/study/analyze',
      {
        action: 'ocr_batch',
        title,
        images: slice.map((f) => ({ marker: f.marker, base64: f.base64, mimeType: f.mimeType })),
      },
      undefined,
      signal,
    );
    if (Array.isArray(resp.items)) results.push(...resp.items);
  }
  return results;
}

function normalizeDifficulty(raw: unknown): 'С нуля' | 'Средний' | 'Продвинутый' {
  if (raw === 'С нуля' || raw === 'Продвинутый') return raw;
  return 'Средний';
}

function normalizeBlueprint(raw: Partial<StudyBlueprint> & { materialType?: DetectedMaterialType; coverage?: StudyBlueprintCoverage }, fallbackTitle: string): StudyBlueprint {
  const outlinesRaw = Array.isArray(raw.lessonOutlines) ? raw.lessonOutlines : [];
  const lessonOutlines: LessonOutlineItem[] = outlinesRaw.map((o, idx) => ({
    order: typeof o?.order === 'number' && Number.isFinite(o.order) ? o.order : idx + 1,
    title: typeof o?.title === 'string' && o.title.trim() ? o.title.trim() : `Урок ${idx + 1}`,
    summary: typeof o?.summary === 'string' ? o.summary.trim() : '',
    objective: typeof o?.objective === 'string' ? o.objective.trim() : '',
    sourceRef: typeof o?.sourceRef === 'string' ? o.sourceRef.trim() : `Часть ${idx + 1}`,
    estimatedMinutes: typeof o?.estimatedMinutes === 'number' ? Math.max(5, Math.round(o.estimatedMinutes)) : 12,
    keyTopics: Array.isArray(o?.keyTopics) ? o.keyTopics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0) : [],
    requiredFacts: Array.isArray(o?.requiredFacts) ? o.requiredFacts.filter((f): f is string => typeof f === 'string' && f.trim().length > 0) : [],
    chunkIndices: Array.isArray(o?.chunkIndices) ? o.chunkIndices.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : undefined,
    qaIndices: Array.isArray(o?.qaIndices) ? o.qaIndices.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : undefined,
    qaRangeLabel: typeof o?.qaRangeLabel === 'string' ? o.qaRangeLabel.trim() : undefined,
  }));
  return {
    courseTitle: typeof raw.courseTitle === 'string' && raw.courseTitle.trim() ? raw.courseTitle.trim() : fallbackTitle,
    detectedLanguage: typeof raw.detectedLanguage === 'string' && raw.detectedLanguage.trim() ? raw.detectedLanguage.trim() : 'Русский',
    difficulty: normalizeDifficulty(raw.difficulty),
    totalEstimatedMinutes: typeof raw.totalEstimatedMinutes === 'number'
      ? Math.max(10, Math.round(raw.totalEstimatedMinutes))
      : lessonOutlines.reduce((acc, l) => acc + l.estimatedMinutes, 0) || 15,
    overview: typeof raw.overview === 'string' ? raw.overview.trim() : '',
    examCheatSheet: typeof raw.examCheatSheet === 'string' ? raw.examCheatSheet.trim() : `# Шпаргалка: ${fallbackTitle}`,
    lessonOutlines: lessonOutlines.length > 0 ? lessonOutlines : [{
      order: 1,
      title: fallbackTitle,
      summary: 'Обзор ключевых понятий из источника',
      objective: 'Разобрать базовую теорию и экзаменационные ловушки',
      sourceRef: 'Весь материал',
      estimatedMinutes: 12,
      keyTopics: [fallbackTitle],
      requiredFacts: [],
      chunkIndices: [1],
    }],
    materialType: raw.materialType,
    coverage: raw.coverage,
  };
}

function normalizeLesson(
  raw: Record<string, unknown>,
  source: StudySourceRecord,
  outline: LessonOutlineItem,
): GeneratedStudyLesson {
  const safeId = `ai-${source.id.replace(/^src-/, '')}-${String(outline.order).padStart(2, '0')}`;
  const rawTraps = Array.isArray(raw.examTraps) ? raw.examTraps : [];
  const examTraps: StudyExamTrap[] = rawTraps
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t) => ({
      trap: String(t.trap ?? '').trim(),
      whyWrong: String(t.whyWrong ?? '').trim(),
      rightAnswer: String(t.rightAnswer ?? '').trim(),
    }))
    .filter((t) => t.trap);

  const rawCards = Array.isArray(raw.flashcards) ? raw.flashcards : [];
  const flashcards: StudyFlashcard[] = rawCards
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c, idx) => ({
      id: `fc-${idx + 1}`,
      front: String(c.front ?? '').trim(),
      back: String(c.back ?? '').trim(),
      hint: String(c.hint ?? '').trim(),
    }))
    .filter((c) => c.front && c.back);

  const rawQuizList = Array.isArray(raw.quizList) ? raw.quizList : [];
  const quizList: StudyQuizItem[] = rawQuizList
    .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
    .map((q) => {
      const optsRaw = Array.isArray(q.options) ? q.options.map((x) => String(x ?? '').trim()).filter(Boolean) : [];
      while (optsRaw.length < 4) optsRaw.push(`Вариант ${optsRaw.length + 1}`);
      const options = optsRaw.slice(0, 4) as [string, string, string, string];
      const idx = typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < 4 ? Math.floor(q.correctIndex) : 0;
      return {
        question: String(q.question ?? '').trim(),
        options,
        correctIndex: idx,
        explanation: String(q.explanation ?? '').trim(),
      };
    })
    .filter((q) => q.question);

  const primaryQuiz = quizList[0] ?? {
    question: `Какое утверждение лучше всего описывает тему «${outline.title}»?`,
    options: [
      outline.summary || 'Основной принцип из конспекта',
      'Не относится к теме экзамена',
      'Исключительно декоративная настройка',
      'Запрещённая операция',
    ] as [string, string, string, string],
    correctIndex: 0,
    explanation: outline.objective || outline.summary,
  };

  const stepsRaw = Array.isArray(raw.steps) ? raw.steps : [];
  const steps = stepsRaw
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s) => ({ label: String(s.label ?? '').trim(), text: String(s.text ?? '').trim() }))
    .filter((s) => s.label && s.text);

  const cmdsRaw = Array.isArray(raw.commands) ? raw.commands : [];
  const commands = cmdsRaw
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      title: String(c.title ?? 'Пример').trim(),
      code: String(c.code ?? '').trim(),
      desc: String(c.desc ?? '').trim(),
      output: String(c.output ?? '').trim(),
    }))
    .filter((c) => c.code);

  const mistakeObj = raw.mistake && typeof raw.mistake === 'object' ? (raw.mistake as Record<string, unknown>) : {};
  const labObj = raw.lab && typeof raw.lab === 'object' ? (raw.lab as Record<string, unknown>) : {};

  const rawQaBreakdown = Array.isArray(raw.qaBreakdown) ? raw.qaBreakdown : [];
  const qaBreakdown: StudyQaBreakdownItem[] = rawQaBreakdown
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      qNumber: String(item.qNumber ?? idx + 1).trim(),
      originalQuestion: String(item.originalQuestion ?? '').trim(),
      questionRu: String(item.questionRu ?? '').trim(),
      correctAnswerRu: String(item.correctAnswerRu ?? '').trim(),
      explanationRu: String(item.explanationRu ?? '').trim(),
      examTrapRu: String(item.examTrapRu ?? '').trim(),
    }))
    .filter((item) => item.questionRu && item.correctAnswerRu);

  return {
    id: safeId,
    section: source.categoryId,
    sourceId: source.id,
    sourceKind: source.sourceKind,
    sourceRef: typeof raw.sourceRef === 'string' && raw.sourceRef.trim() ? raw.sourceRef.trim() : outline.sourceRef,
    outlineOrder: outline.order,
    order: outline.order,
    materialType: source.materialType,
    qaBreakdown: qaBreakdown.length > 0 ? qaBreakdown : undefined,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : outline.title,
    level: normalizeDifficulty(raw.level ?? source.difficulty),
    duration: typeof raw.duration === 'string' && raw.duration.trim() ? raw.duration.trim() : `${outline.estimatedMinutes} мин`,
    summary: typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim() : outline.summary,
    objective: typeof raw.objective === 'string' && raw.objective.trim() ? raw.objective.trim() : outline.objective,
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 6) : outline.keyTopics.slice(0, 4),
    plain: typeof raw.plain === 'string' && raw.plain.trim() ? raw.plain.trim() : outline.summary,
    analogy: typeof raw.analogy === 'string' ? raw.analogy.trim() : '',
    steps: steps.length > 0 ? steps : [{ label: 'Шаг 1', text: outline.summary }],
    commands,
    mistake: {
      symptom: String(mistakeObj.symptom ?? 'Частая путаница на экзамене'),
      cause: String(mistakeObj.cause ?? 'Недостаточное внимание к определениям и исключениям'),
      fix: String(mistakeObj.fix ?? 'Сверьтесь с карточками зубрёжки и шпаргалкой раздела'),
    },
    lab: {
      task: String(labObj.task ?? `Сформулируйте своими словами ключевой принцип темы «${outline.title}» и приведите пример.`),
      solution: String(labObj.solution ?? outline.objective),
    },
    quiz: primaryQuiz,
    source: { title: `${source.title} · ${outline.sourceRef}`, url: '#study-source' },
    examTraps,
    flashcards,
    quizList: quizList.length > 0 ? quizList : [primaryQuiz],
    createdAt: Date.now(),
  };
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Cancelled', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface RunIngestOptions {
  file?: File;
  pastedText?: string;
  customTitle?: string;
  categoryId: string;
  categoryName: string;
  sourceKind: StudySourceKind;
  depthMode: StudyDepthMode;
  materialMode?: StudyMaterialMode;
  onProgress: (update: StudyProgressUpdate) => void;
  onSourceCreated?: (source: StudySourceRecord) => void;
  onLessonSaved?: (lesson: GeneratedStudyLesson, updatedSource: StudySourceRecord) => void;
  signal?: AbortSignal;
}

export async function runStudyIngestPipeline(opts: RunIngestOptions): Promise<{
  source: StudySourceRecord;
  lessons: GeneratedStudyLesson[];
}> {
  const logs: string[] = [];
  const pushLog = (line: string, phase: StudyProgressUpdate['phase'], percent: number, detail?: string) => {
    logs.push(line);
    opts.onProgress({ phase, message: line, detail, percent: Math.round(percent), logs: [...logs] });
  };

  const rawTitle = opts.customTitle?.trim()
    || (opts.file ? opts.file.name.replace(/\.[^.]+$/, '') : '')
    || 'Новый учебный материал';

  let extractedText = '';
  let totalPages: number | undefined;
  let durationSeconds: number | undefined;

  if (opts.file) {
    if (opts.sourceKind === 'text') {
      pushLog(`Чтение текстового файла (${opts.file.name})…`, 'extract', 10);
      const res = await extractTextFile(opts.file);
      extractedText = res.text;
      pushLog(`Текст декодирован (${res.encoding.toUpperCase()}, ${extractedText.length.toLocaleString('ru-RU')} симв.)`, 'extract', 18);
    } else if (opts.sourceKind === 'pdf') {
      const pdfRes = await extractPdfClient(
        opts.file,
        (msg, ratio) => opts.onProgress({ phase: 'extract', message: msg, percent: Math.round(5 + ratio * 22), logs: [...logs] }),
        opts.signal,
      );
      totalPages = pdfRes.totalPages;
      extractedText = pdfRes.text;
      pushLog(
        `Извлечено ${pdfRes.totalPages} стр., ${pdfRes.extractedChars.toLocaleString('ru-RU')} символов${pdfRes.isScannedLikely ? ' (обнаружен скан)' : ''}${pdfRes.workerMode === 'fallback' ? ' [без worker]' : ''}`,
        'extract',
        26,
      );

      if (pdfRes.ocrPages.length > 0) {
        const ocrItems = await runOcrBatches(
          pdfRes.ocrPages,
          rawTitle,
          (msg, ratio) => opts.onProgress({ phase: 'ocr', message: msg, percent: Math.round(26 + ratio * 18), logs: [...logs] }),
          opts.signal,
        );
        for (const item of ocrItems) {
          const pageMatch = item.marker.match(/\d+/);
          const merged = item.visualNotes ? `${item.text}\n[Схема: ${item.visualNotes}]` : item.text;
          if (pageMatch) {
            extractedText = extractedText.replace(`{{OCR_PENDING_${pageMatch[0]}}}`, merged);
          } else {
            extractedText += `\n\n${item.marker}\n${merged}`;
          }
        }
        extractedText = extractedText.replace(/\{\{OCR_PENDING_\d+\}\}/g, '[Пустая страница / изображение не распознано]');
        pushLog(`Vision OCR завершён: ${ocrItems.length} стр. распознано (${extractedText.length.toLocaleString('ru-RU')} симв.)`, 'ocr', 44);
      }
    } else if (opts.sourceKind === 'video') {
      const vidRes = await extractVideoClient(
        opts.file,
        (msg, ratio) => opts.onProgress({ phase: 'extract', message: msg, percent: Math.round(5 + ratio * 25), logs: [...logs] }),
        opts.signal,
      );
      durationSeconds = vidRes.durationSeconds;
      if (vidRes.audioFallbackNote) pushLog(`⚠ ${vidRes.audioFallbackNote}`, 'extract', 28);

      const slideItems = vidRes.keyframes.length > 0
        ? await runOcrBatches(
            vidRes.keyframes,
            rawTitle,
            (msg, ratio) => opts.onProgress({ phase: 'ocr', message: msg, percent: Math.round(30 + ratio * 15), logs: [...logs] }),
            opts.signal,
          )
        : [];
      if (slideItems.length > 0) {
        pushLog(`Распознано слайдов/кадров: ${slideItems.length}`, 'ocr', 45);
      }

      const transcriptSegments: Array<{ timestamp: string; text: string }> = [];
      for (let i = 0; i < vidRes.audioChunks.length; i += 1) {
        if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        const chunk = vidRes.audioChunks[i];
        pushLog(`Транскрибация и перевод аудио: чанк ${i + 1}/${vidRes.audioChunks.length}`, 'transcribe', 45 + ((i + 1) / vidRes.audioChunks.length) * 18);
        try {
          const tr = await postSseJson<{ segments?: Array<{ timestamp: string; text: string }> }>(
            '/api/study/analyze',
            {
              action: 'transcribe_chunk',
              title: rawTitle,
              audioBase64: chunk.base64,
              audioMimeType: chunk.mimeType,
              startSeconds: chunk.startSeconds,
              chunkIndex: chunk.index,
              totalChunks: chunk.total,
            },
            (tick) => opts.onProgress({
              phase: 'transcribe',
              message: `Транскрибация чанка ${i + 1}/${vidRes.audioChunks.length}…`,
              detail: tick.approxTokens ? `~${tick.approxTokens} ток.` : undefined,
              percent: Math.round(45 + ((i + 0.5) / vidRes.audioChunks.length) * 18),
              logs: [...logs],
            }),
            opts.signal,
          );
          if (Array.isArray(tr.segments)) transcriptSegments.push(...tr.segments);
        } catch (chunkErr) {
          if (chunkErr instanceof DOMException && chunkErr.name === 'AbortError') throw chunkErr;
          const msg = chunkErr instanceof Error ? chunkErr.message : 'сбой аудиочанка';
          pushLog(`[ERROR] Аудиочанк ${i + 1}/${vidRes.audioChunks.length} пропущен: ${msg}`, 'transcribe', 45 + ((i + 1) / vidRes.audioChunks.length) * 18);
        }
      }

      extractedText = mergeTimestampedNotes(slideItems, transcriptSegments);
      pushLog(`Слайды и речь объединены (${extractedText.length.toLocaleString('ru-RU')} симв.)`, 'transcribe', 63);
    } else if (opts.sourceKind === 'audio') {
      const audRes = await extractAudioChunksClient(
        opts.file,
        (msg, ratio) => opts.onProgress({ phase: 'extract', message: msg, percent: Math.round(5 + ratio * 22), logs: [...logs] }),
        opts.signal,
      );
      durationSeconds = audRes.durationSeconds;
      if (audRes.fallbackNote) pushLog(`⚠ ${audRes.fallbackNote}`, 'extract', 26);
      const transcriptSegments: Array<{ timestamp: string; text: string }> = [];
      for (let i = 0; i < audRes.chunks.length; i += 1) {
        if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        const chunk = audRes.chunks[i];
        pushLog(`Транскрибация аудио: чанк ${i + 1}/${audRes.chunks.length}`, 'transcribe', 27 + ((i + 1) / audRes.chunks.length) * 32);
        const tr = await postSseJson<{ segments?: Array<{ timestamp: string; text: string }> }>(
          '/api/study/analyze',
          {
            action: 'transcribe_chunk',
            title: rawTitle,
            audioBase64: chunk.base64,
            audioMimeType: chunk.mimeType,
            startSeconds: chunk.startSeconds,
            chunkIndex: chunk.index,
            totalChunks: chunk.total,
          },
          undefined,
          opts.signal,
        );
        if (Array.isArray(tr.segments)) transcriptSegments.push(...tr.segments);
      }
      extractedText = mergeTimestampedNotes([], transcriptSegments);
    }
  } else {
    extractedText = (opts.pastedText ?? '').trim();
    pushLog(`Принят вставленный текст (${extractedText.length.toLocaleString('ru-RU')} симв.)`, 'extract', 18);
  }

  if (!extractedText.trim()) {
    throw new Error('Не удалось извлечь учебный текст из файла. Попробуйте другой файл или вставьте текст вручную.');
  }

  // Deterministic Q&A bank + language detection right after extraction
  const userMaterialMode: StudyMaterialMode = opts.materialMode ?? 'auto';
  const extractedQaItems: ExtractedQaItem[] = extractQaItemsDeterministic(extractedText, 10_000);
  const detection = detectMaterialMode(extractedText, userMaterialMode, extractedQaItems.length);
  const detectedMaterialType: DetectedMaterialType = detection.mode;
  const languageHint = detectSourceLanguageHint(extractedText);

  pushLog(
    detectedMaterialType === 'qa_bank'
      ? `Режим: Банк вопросов и ответов (100% без потерь) · Распознано вопросов: ${extractedQaItems.length} · Язык: ${languageHint}`
      : `Режим: Учебник / Лекция · Объём: ${extractedText.length.toLocaleString('ru-RU')} симв. · Язык: ${languageHint}`,
    'extract',
    63,
  );

  // Full Map-Reduce for large docs (> 12 000 chars) returning COMPACT structured chunk index!
  const MAP_REDUCE_THRESHOLD = 12_000;
  const MAX_MAP_CHUNKS = 36;
  const allChunks = splitIntoOverlappingChunks(extractedText, 10_000, 1_000);
  const chunks = allChunks.slice(0, MAX_MAP_CHUNKS);
  const chunksCount = Math.max(1, chunks.length);

  let blueprintInputText = extractedText;
  let mapSummary: string | undefined;
  let chunkIndexItems: ChunkIndexItem[] = [];

  const MAP_CHECKPOINT_KEY = 'netguard_study_map_checkpoint_v2';
  const buildDocFingerprint = (title: string, text: string): string => {
    const sample = `${title}|${text.length}|${text.slice(0, 180)}|${text.slice(-180)}`;
    let hash = 2166136261;
    for (let i = 0; i < sample.length; i += 1) {
      hash ^= sample.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return `mr_${(hash >>> 0).toString(36)}_${text.length}`;
  };
  const loadMapCheckpoint = (fp: string): ChunkIndexItem[] => {
    try {
      const raw = window.localStorage.getItem(MAP_CHECKPOINT_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as { fp?: string; items?: unknown };
      if (parsed.fp !== fp || !Array.isArray(parsed.items)) return [];
      return parsed.items.filter((s): s is ChunkIndexItem => Boolean(s && typeof s === 'object' && typeof (s as ChunkIndexItem).chunkIndex === 'number'));
    } catch {
      return [];
    }
  };
  const saveMapCheckpoint = (fp: string, items: ChunkIndexItem[]) => {
    try {
      window.localStorage.setItem(MAP_CHECKPOINT_KEY, JSON.stringify({ fp, items, updatedAt: Date.now() }));
    } catch {
      // Non-fatal if storage quota is full
    }
  };
  const clearMapCheckpoint = () => {
    try {
      window.localStorage.removeItem(MAP_CHECKPOINT_KEY);
    } catch {
      // Non-fatal
    }
  };

  let mapFingerprint = '';
  const skipSlowMapForExactQa = detectedMaterialType === 'qa_bank' && extractedQaItems.length >= 8;

  if (skipSlowMapForExactQa) {
    // Build instant local chunk index from extracted questions so blueprint never drops a question or hits 524
    const byChunk = new Map<number, ExtractedQaItem[]>();
    for (const q of extractedQaItems) {
      const ci = Math.min(chunksCount, Math.max(1, q.chunkIndex));
      const arr = byChunk.get(ci) ?? [];
      arr.push(q);
      byChunk.set(ci, arr);
    }
    chunkIndexItems = chunks.map((ch) => {
      const qs = byChunk.get(ch.index) ?? [];
      return {
        chunkIndex: ch.index,
        markerRange: ch.markerRange,
        detectedQAItemsCount: qs.length,
        topics: qs.slice(0, 5).map((q) => q.question.slice(0, 64)),
        keyFacts: qs.slice(0, 6).map((q) => `#${q.sourceNumber || q.qIndex}: ${q.question.slice(0, 90)}`),
        summary: `${qs.length} вопросов в фрагменте ${ch.index}`,
      };
    });
    mapSummary = chunkIndexItems.map((c) => `[${c.chunkIndex}] ${c.markerRange}: ${c.detectedQAItemsCount} вопр.`).join('\n');
    blueprintInputText = '';
    pushLog(`Индексация Q&A банка мгновенно завершена: ${extractedQaItems.length} вопросов в ${chunksCount} фрагментах → строим план без потерь…`, 'blueprint', 78);
  } else if (extractedText.length > MAP_REDUCE_THRESHOLD) {
    if (allChunks.length > MAX_MAP_CHUNKS) {
      pushLog(`⚠ Документ очень большой (${allChunks.length} фрагментов): разобраны первые ${MAX_MAP_CHUNKS}.`, 'map', 64);
    }
    mapFingerprint = buildDocFingerprint(rawTitle, extractedText);
    chunkIndexItems = loadMapCheckpoint(mapFingerprint).slice(0, chunks.length);
    if (chunkIndexItems.length > 0 && chunkIndexItems.length < chunks.length) {
      pushLog(`↻ Восстановлен чекпоинт Map-Reduce: продолжение с ${chunkIndexItems.length + 1}/${chunks.length} фрагмента`, 'map', Math.round(64 + (chunkIndexItems.length / chunks.length) * 14));
    } else if (chunkIndexItems.length >= chunks.length) {
      pushLog(`↻ Все ${chunks.length}/${chunks.length} фрагментов найдены в чекпоинте — переходим к плану курса`, 'map', 78);
    } else {
      pushLog(`Компактный Map-Reduce индекс (${chunks.length} перекрывающихся фрагментов, ротация ключей)…`, 'map', 64);
    }

    const MAX_CHUNK_RETRIES = 2;
    for (let i = chunkIndexItems.length; i < chunks.length; i += 1) {
      if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const chunk = chunks[i];
      opts.onProgress({
        phase: 'map',
        message: `Индексация фактов: фрагмент ${i + 1}/${chunks.length} (${chunk.markerRange})…`,
        percent: Math.round(64 + ((i + 1) / chunks.length) * 14),
        logs: [...logs],
      });

      let mapped: {
        chunkIndex?: number;
        markerRange?: string;
        detectedQAItemsCount?: number;
        topics?: string[];
        keyFacts?: string[];
        summary?: string;
        keyConcepts?: string[];
        factsAndExamples?: string[];
      } | null = null;
      let lastChunkErr = '';

      for (let attempt = 0; attempt <= MAX_CHUNK_RETRIES; attempt += 1) {
        if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        if (attempt > 0) {
          const isRateLimit = /429|RATE_LIMIT|quota/i.test(lastChunkErr);
          const backoffMs = isRateLimit ? Math.min(8000, 3500 * attempt) : 1500 * attempt;
          pushLog(`↻ Пауза ${Math.round(backoffMs / 1000)}с и повтор ${attempt}/${MAX_CHUNK_RETRIES} для фрагмента ${i + 1}/${chunks.length}…`, 'map', Math.round(64 + (i / chunks.length) * 14));
          await waitMs(backoffMs, opts.signal);
        }
        try {
          mapped = await postSseJson(
            '/api/study/analyze',
            {
              action: 'map_chunk',
              sourceKind: opts.sourceKind,
              title: rawTitle,
              chunkIndex: chunk.index,
              markerRange: chunk.markerRange,
              chunkText: chunk.text,
            },
            (tick) => {
              if ((tick.stage === 'failover' || tick.stage === 'retrying') && tick.message) {
                pushLog(tick.message, 'map', Math.round(64 + ((i + 0.5) / chunks.length) * 14));
              }
            },
            opts.signal,
          );
          break;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          lastChunkErr = err instanceof Error ? err.message : 'ошибка фрагмента';
          pushLog(`[WARN] Фрагмент ${i + 1}/${chunks.length}, попытка ${attempt + 1}: ${lastChunkErr}`, 'map', Math.round(64 + (i / chunks.length) * 14));
        }
      }

      if (!mapped) {
        saveMapCheckpoint(mapFingerprint, chunkIndexItems);
        throw new Error(
          `Прогресс сохранён (${chunkIndexItems.length}/${chunks.length} фрагментов). Повторите запуск, чтобы продолжить с ${chunkIndexItems.length + 1}/${chunks.length}. Причина: ${lastChunkErr}`,
        );
      }

      const topics = Array.isArray(mapped.topics) && mapped.topics.length > 0
        ? mapped.topics.slice(0, 8)
        : (mapped.keyConcepts ?? []).slice(0, 6);
      const keyFacts = Array.isArray(mapped.keyFacts) && mapped.keyFacts.length > 0
        ? mapped.keyFacts.slice(0, 12)
        : (mapped.factsAndExamples ?? []).slice(0, 10);

      chunkIndexItems.push({
        chunkIndex: chunk.index,
        markerRange: mapped.markerRange || chunk.markerRange,
        detectedQAItemsCount: typeof mapped.detectedQAItemsCount === 'number' ? mapped.detectedQAItemsCount : 0,
        topics,
        keyFacts,
        summary: mapped.summary?.slice(0, 280),
      });
      saveMapCheckpoint(mapFingerprint, chunkIndexItems);
    }

    mapSummary = chunkIndexItems.map((c) => [
      `### [${c.chunkIndex}] ${c.markerRange}`,
      c.summary || '',
      c.topics.length ? `Темы: ${c.topics.join(', ')}` : '',
      c.keyFacts.length ? `Факты:\n- ${c.keyFacts.join('\n- ')}` : '',
    ].filter(Boolean).join('\n')).join('\n\n');
    blueprintInputText = '';
    pushLog(`Компактный индекс всех ${chunks.length} фрагментов готов (${mapSummary.length.toLocaleString('ru-RU')} симв.), строим иерархический план…`, 'blueprint', 78);
  } else {
    pushLog('Перевод на русский, построение плана курса и шпаргалки…', 'blueprint', 68);
  }

  const rawBlueprint = await postSseJson<Partial<StudyBlueprint> & { materialType?: DetectedMaterialType; coverage?: StudyBlueprintCoverage }>(
    '/api/study/analyze',
    {
      action: 'blueprint',
      sourceKind: opts.sourceKind,
      depth: opts.depthMode,
      materialMode: userMaterialMode,
      title: rawTitle,
      categoryName: opts.categoryName,
      totalPages,
      durationSeconds,
      totalChars: extractedText.length,
      chunksCount,
      chunkIndexItems: chunkIndexItems.length > 0 ? chunkIndexItems : undefined,
      qaItems: detectedMaterialType === 'qa_bank' ? extractedQaItems : undefined,
      detectedQACount: extractedQaItems.length,
      languageHint,
      text: blueprintInputText || undefined,
    },
    (tick) => opts.onProgress({
      phase: 'blueprint',
      message: tick.message || 'AI строит структуру уроков, охват фрагментов и шпаргалку…',
      detail: tick.approxTokens ? `~${tick.approxTokens} ток.` : undefined,
      percent: 78,
      logs: [...logs],
    }),
    opts.signal,
  );

  const MAX_STORED_TEXT = 300_000;
  if (extractedText.length > MAX_STORED_TEXT) {
    pushLog(`⚠ Исходник длиннее ${MAX_STORED_TEXT.toLocaleString('ru-RU')} симв. — в базе сохранены первые ${MAX_STORED_TEXT.toLocaleString('ru-RU')} симв.`, 'blueprint', 80);
  }

  const blueprint = normalizeBlueprint(rawBlueprint, rawTitle);
  const finalMaterialType: DetectedMaterialType = blueprint.materialType ?? detectedMaterialType;
  const cov = blueprint.coverage;
  const finalChunksCount = cov?.chunksCount ?? chunksCount;
  const finalCoveredChunks = cov?.coveredChunksCount ?? chunksCount;
  const finalQaCount = cov?.detectedQACount ?? extractedQaItems.length;
  const coveragePct = Math.min(100, Math.round((finalCoveredChunks / Math.max(1, finalChunksCount)) * 100));

  const source: StudySourceRecord = {
    id: `src-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    categoryId: opts.categoryId,
    title: blueprint.courseTitle,
    sourceKind: opts.sourceKind,
    materialMode: userMaterialMode,
    materialType: finalMaterialType,
    fileName: opts.file?.name ?? 'Вставленный текст',
    sizeBytes: opts.file?.size ?? new Blob([extractedText]).size,
    detectedLanguage: blueprint.detectedLanguage,
    difficulty: blueprint.difficulty,
    depthMode: opts.depthMode,
    totalPages,
    durationSeconds,
    chunksCount: finalChunksCount,
    coveredChunksCount: finalCoveredChunks,
    detectedQACount: finalQaCount,
    qaItems: finalMaterialType === 'qa_bank' ? extractedQaItems : undefined,
    blueprint,
    cheatSheet: blueprint.examCheatSheet,
    extractedText: extractedText.slice(0, MAX_STORED_TEXT),
    mapSummary: mapSummary?.slice(0, 60_000),
    status: 'generating',
    completedOutlineOrders: [],
    failedOutlineOrders: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  await saveStudySource(source);
  if (mapFingerprint) clearMapCheckpoint();
  opts.onSourceCreated?.(source);

  const coverageBanner = [
    `План готов: ${blueprint.lessonOutlines.length} уроков`,
    `Охват: ${finalCoveredChunks}/${finalChunksCount} фрагментов (${coveragePct}%)`,
    finalQaCount > 0 ? `Вопросов распознано: ${finalQaCount}` : '',
    `Перевод: ${blueprint.detectedLanguage}`,
  ].filter(Boolean).join(' · ');

  pushLog(coverageBanner, 'lessons', 82);
  if (cov?.repairedDeterministically) {
    pushLog(`🛡 Включён серверный anti-collapse: план расширен до ${blueprint.lessonOutlines.length} уроков для 100% охвата.`, 'lessons', 82);
  }

  const lessons = await generateRemainingLessons(source, {
    categoryName: opts.categoryName,
    onProgress: (upd) => opts.onProgress({ ...upd, logs: [...logs, ...(upd.logs ?? [])] }),
    onLessonSaved: opts.onLessonSaved,
    signal: opts.signal,
  });

  return { source, lessons };
}

const MAX_CLIENT_LESSON_RETRIES = 2;

export async function generateRemainingLessons(
  source: StudySourceRecord,
  opts: {
    categoryName: string;
    onProgress: (update: StudyProgressUpdate) => void;
    onLessonSaved?: (lesson: GeneratedStudyLesson, updatedSource: StudySourceRecord) => void;
    signal?: AbortSignal;
  },
): Promise<GeneratedStudyLesson[]> {
  const outlines = source.blueprint.lessonOutlines;
  const doneSet = new Set(source.completedOutlineOrders);
  const failedSet = new Set<number>();
  const savedLessons: GeneratedStudyLesson[] = [];
  const stepLogs: string[] = [];

  const isQaSource = source.materialType === 'qa_bank' && Array.isArray(source.qaItems) && source.qaItems.length > 0;
  const qaByIndex = new Map<number, ExtractedQaItem>();
  if (isQaSource && source.qaItems) {
    for (const q of source.qaItems) qaByIndex.set(q.qIndex, q);
  }

  const plannedLessons: PlannedLessonProgressItem[] = outlines.map((o) => ({
    order: o.order,
    title: o.title,
    sourceRef: o.sourceRef,
    qaCount: o.qaIndices?.length,
    status: doneSet.has(o.order) ? 'done' : 'pending',
  }));
  const coverageLabel = [
    `${outlines.length} уроков`,
    source.chunksCount ? `Охват: ${source.coveredChunksCount ?? source.chunksCount}/${source.chunksCount} фрагм.` : '',
    source.detectedQACount ? `Вопросов: ${source.detectedQACount}` : '',
    source.detectedLanguage,
  ].filter(Boolean).join(' · ');

  let totalCardsSaved = 0;
  let totalQuizSaved = 0;
  let totalQaSaved = 0;

  for (let i = 0; i < outlines.length; i += 1) {
    const outline = outlines[i];
    if (doneSet.has(outline.order)) continue;
    if (opts.signal?.aborted) {
      stepLogs.push(`⚠ Остановлено пользователем на уроке ${i + 1} из ${outlines.length}. Прогресс сохранён.`);
      break;
    }

    plannedLessons[i].status = 'generating';
    const basePct = 82 + (i / Math.max(1, outlines.length)) * 17;
    opts.onProgress({
      phase: 'lessons',
      message: `Генерация урока ${i + 1} из ${outlines.length}: «${outline.title}»`,
      percent: Math.round(basePct),
      logs: [...stepLogs],
      plannedLessons: plannedLessons.map((p) => ({ ...p })),
      coverageLabel,
    });

    const batchQaItems = isQaSource && outline.qaIndices?.length
      ? outline.qaIndices.map((idx) => qaByIndex.get(idx)).filter((x): x is ExtractedQaItem => Boolean(x))
      : [];

    const context = batchQaItems.length > 0
      ? batchQaItems.map((q) => `#${q.sourceNumber || q.qIndex} ${q.question} → ${q.answer}`).join('\n')
      : selectRelevantContextForOutline(
          source.extractedText,
          outline,
          outlines.length,
          source.mapSummary,
          24_000,
        );

    const qualityOpts = batchQaItems.length > 0
      ? { materialType: 'qa_bank' as const, expectedQaCount: batchQaItems.length }
      : undefined;

    let bestRaw: Record<string, unknown> | null = null;
    let bestIssueCount = Number.POSITIVE_INFINITY;
    let retryFeedback = '';
    let lastError = '';
    let aborted = false;

    for (let attempt = 0; attempt <= MAX_CLIENT_LESSON_RETRIES; attempt += 1) {
      if (opts.signal?.aborted) {
        aborted = true;
        break;
      }

      if (attempt > 0) {
        stepLogs.push(`↻ Повтор ${attempt}/${MAX_CLIENT_LESSON_RETRIES} для урока ${i + 1}…`);
        opts.onProgress({
          phase: 'lessons',
          message: `Повторная попытка ${attempt}/${MAX_CLIENT_LESSON_RETRIES} урока ${i + 1}: «${outline.title}»`,
          percent: Math.round(basePct + 1),
          logs: [...stepLogs],
          plannedLessons: plannedLessons.map((p) => ({ ...p })),
          coverageLabel,
        });
        await waitMs(800 * attempt, opts.signal).catch(() => { aborted = true; });
        if (aborted) break;
      }

      try {
        const rawLesson = await postSseJson<Record<string, unknown>>(
          '/api/study/generate-lesson',
          {
            courseTitle: source.title,
            categoryName: opts.categoryName,
            sourceKind: source.sourceKind,
            depth: source.depthMode,
            materialType: batchQaItems.length > 0 ? 'qa_bank' : 'lecture',
            qaItems: batchQaItems.length > 0 ? batchQaItems : undefined,
            outline,
            sourceContext: context,
            lessonIndex: i + 1,
            totalLessons: outlines.length,
            retryFeedback: retryFeedback || undefined,
          },
          (tick) => opts.onProgress({
            phase: 'lessons',
            message: tick.message || `Генерация урока ${i + 1} из ${outlines.length}: «${outline.title}»`,
            detail: tick.approxTokens ? `~${tick.approxTokens} ток.` : undefined,
            percent: Math.round(basePct + 2),
            logs: [...stepLogs],
            plannedLessons: plannedLessons.map((p) => ({ ...p })),
            coverageLabel,
          }),
          opts.signal,
        );

        const quality = validateLessonQuality(rawLesson, source.depthMode, qualityOpts);
        if (quality.issues.length < bestIssueCount) {
          bestRaw = rawLesson;
          bestIssueCount = quality.issues.length;
        }

        if (quality.ok) break;

        retryFeedback = formatQualityRetryFeedback(quality.issues);
        const summary = quality.issues.map((q) => q.code).join(', ');
        if (attempt < MAX_CLIENT_LESSON_RETRIES) {
          stepLogs.push(`[ERROR] Урок ${i + 1} не прошёл контроль качества (${summary}) — перегенерируем…`);
        } else {
          stepLogs.push(`⚠ Урок ${i + 1} сохранён с замечаниями (${summary}).`);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          aborted = true;
          break;
        }
        lastError = err instanceof Error ? err.message : 'неизвестный сбой генерации';
        stepLogs.push(`[ERROR] Урок ${i + 1}, попытка ${attempt + 1}: ${lastError}`);
      }
    }

    if (aborted) {
      plannedLessons[i].status = 'pending';
      stepLogs.push(`⚠ Пауза на уроке ${i + 1}. Все готовые уроки сохранены в базе.`);
      break;
    }

    if (bestRaw) {
      const lesson = normalizeLesson(bestRaw, source, outline);
      await saveGeneratedLesson(lesson);
      doneSet.add(outline.order);
      plannedLessons[i].status = 'done';
      plannedLessons[i].cardsCount = lesson.flashcards.length;
      plannedLessons[i].quizCount = lesson.quizList.length;
      totalCardsSaved += lesson.flashcards.length;
      totalQuizSaved += lesson.quizList.length;
      totalQaSaved += lesson.qaBreakdown?.length ?? 0;

      source = {
        ...source,
        completedOutlineOrders: Array.from(doneSet).sort((a, b) => a - b),
        failedOutlineOrders: Array.from(failedSet).sort((a, b) => a - b),
        status: doneSet.size >= outlines.length ? 'ready' : 'generating',
        updatedAt: Date.now(),
      };
      await saveStudySource(source);
      savedLessons.push(lesson);
      stepLogs.push(
        `✓ Урок ${i + 1} из ${outlines.length} сохранён (карточек: ${lesson.flashcards.length}, квиз: ${lesson.quizList.length}${lesson.qaBreakdown?.length ? `, разбор Q&A: ${lesson.qaBreakdown.length}` : ''})`,
      );
      opts.onLessonSaved?.(lesson, source);
    } else {
      failedSet.add(outline.order);
      plannedLessons[i].status = 'error';
      stepLogs.push(`[ERROR] Урок ${i + 1} отложен после ${MAX_CLIENT_LESSON_RETRIES + 1} попыток: ${lastError || 'пустой ответ'}`);
      source = {
        ...source,
        completedOutlineOrders: Array.from(doneSet).sort((a, b) => a - b),
        failedOutlineOrders: Array.from(failedSet).sort((a, b) => a - b),
        status: 'partial',
        updatedAt: Date.now(),
      };
      await saveStudySource(source);
    }
  }

  const allDone = doneSet.size >= outlines.length;
  if (!allDone && source.status !== 'partial') {
    source = { ...source, status: 'partial', updatedAt: Date.now() };
    await saveStudySource(source);
  }

  const doneStats = [
    `${doneSet.size}/${outlines.length} уроков`,
    totalQaSaved > 0 ? `разбор Q&A: ${totalQaSaved}${source.detectedQACount ? `/${source.detectedQACount}` : ''}` : '',
    `карточек: ${totalCardsSaved}`,
    `квиз: ${totalQuizSaved}`,
  ].filter(Boolean).join(' · ');

  opts.onProgress({
    phase: allDone ? 'done' : 'error',
    message: allDone
      ? `Готово! ${doneStats}.`
      : `Сохранено ${doneSet.size} из ${outlines.length} уроков. Остальные можно догенерировать.`,
    percent: allDone ? 100 : Math.round(82 + (doneSet.size / Math.max(1, outlines.length)) * 17),
    logs: [...stepLogs],
    plannedLessons: plannedLessons.map((p) => ({ ...p })),
    coverageLabel,
  });

  return savedLessons;
}
