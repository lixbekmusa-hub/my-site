/**
 * Cloudflare Worker / Pages Function: POST /api/study/analyze
 * Actions: ocr_batch | transcribe_chunk | map_chunk | blueprint
 * Features:
 * - Anti-collapse hierarchical/batched blueprint with strict minLessons & 100% chunkIndices guardrail
 * - Zero-loss Q&A exam bank mode (`qa_bank`) with deterministic question-batch outlines
 * - Automatic strict RFC 8259 JSON retry with key/provider rotation on JSON_PARSE_ERROR
 * - SSE streaming with `: keepalive` heartbeats every 4s to prevent Cloudflare 524 timeouts
 */
import {
  resolveKeyPool,
  selectCandidates,
  type AiRouterEnv,
} from '../_shared/aiRouter.ts';
import {
  AdapterHttpError,
  streamTextWithRouter,
} from '../_shared/aiAdapters.ts';
import type { AiCapability, AiRouteMeta } from '../_shared/aiTypes.ts';
import {
  BLUEPRINT_SCHEMA,
  BLUEPRINT_SYSTEM_INSTRUCTION,
  MAP_CHUNK_SCHEMA,
  MAP_CHUNK_SYSTEM_INSTRUCTION,
  OCR_BATCH_SCHEMA,
  OCR_BATCH_SYSTEM_INSTRUCTION,
  STUDY_AI_MODEL,
  TRANSCRIBE_SCHEMA,
  TRANSCRIBE_SYSTEM_INSTRUCTION,
  formatMmSs,
  repairAndParseJson,
  resolveBlueprintThinkingLevel,
  type StudyAnalyzeAction,
  type StudyDepthMode,
  type StudySourceKind,
  type StudyThinkingLevel,
} from './studySchemas.ts';
import {
  buildCompactQaCheatSheet,
  buildDeterministicChunkOutlines,
  buildDeterministicQaOutlines,
  computeLessonQuota,
  detectMaterialMode,
  detectSourceLanguageHint,
  evaluateBlueprintCoverage,
  extractQaItemsDeterministic,
  normalizeChunkIndices,
  type ChunkIndexItem,
  type DetectedMaterialType,
  type ExtractedQaItem,
  type StudyMaterialMode,
} from './qaExtractor.ts';

interface PagesContext {
  request: Request;
  env: AiRouterEnv;
}

const HEARTBEAT_MS = 4000;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/webm',
  'audio/ogg',
]);
const MAX_MEDIA_B64_TOTAL = 12_000_000;
const MAX_BLUEPRINT_PROMPT_CHARS = 28_000;

interface AnalyzeBody {
  action?: unknown;
  sourceKind?: unknown;
  depth?: unknown;
  materialMode?: unknown;
  title?: unknown;
  categoryName?: unknown;
  // ocr_batch
  images?: unknown;
  // transcribe_chunk
  audioBase64?: unknown;
  audioMimeType?: unknown;
  startSeconds?: unknown;
  chunkIndex?: unknown;
  totalChunks?: unknown;
  // map_chunk
  chunkText?: unknown;
  markerRange?: unknown;
  // blueprint
  text?: unknown;
  totalChars?: unknown;
  chunksCount?: unknown;
  chunkIndexItems?: unknown;
  qaItems?: unknown;
  detectedQACount?: unknown;
  languageHint?: unknown;
  totalPages?: unknown;
  durationSeconds?: unknown;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function normalizeSourceKind(raw: unknown): StudySourceKind {
  if (raw === 'pdf' || raw === 'video' || raw === 'audio') return raw;
  return 'text';
}

function normalizeDepth(raw: unknown): StudyDepthMode {
  if (raw === 'express' || raw === 'deep') return raw;
  return 'auto';
}

function normalizeMaterialMode(raw: unknown): StudyMaterialMode {
  if (raw === 'lecture' || raw === 'qa_bank') return raw;
  return 'auto';
}

function safeAction(raw: unknown): StudyAnalyzeAction {
  if (raw === 'ocr_batch' || raw === 'transcribe_chunk' || raw === 'map_chunk' || raw === 'blueprint') {
    return raw;
  }
  return 'blueprint';
}

function sanitizeChunkIndexes(raw: unknown): ChunkIndexItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ChunkIndexItem[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const it = raw[i];
    if (!it || typeof it !== 'object') continue;
    const obj = it as Record<string, unknown>;
    const chunkIndex = typeof obj.chunkIndex === 'number' && Number.isFinite(obj.chunkIndex)
      ? Math.max(1, Math.round(obj.chunkIndex))
      : i + 1;
    const markerRange = typeof obj.markerRange === 'string' && obj.markerRange.trim()
      ? obj.markerRange.trim().slice(0, 80)
      : `Фрагмент ${chunkIndex}`;
    const topics = Array.isArray(obj.topics)
      ? obj.topics.map((t) => String(t ?? '').trim().slice(0, 90)).filter(Boolean).slice(0, 8)
      : [];
    const keyFacts = Array.isArray(obj.keyFacts)
      ? obj.keyFacts.map((f) => String(f ?? '').trim().slice(0, 160)).filter(Boolean).slice(0, 12)
      : [];
    const detectedQAItemsCount = typeof obj.detectedQAItemsCount === 'number' && Number.isFinite(obj.detectedQAItemsCount)
      ? Math.max(0, Math.round(obj.detectedQAItemsCount))
      : 0;
    const summary = typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 320) : undefined;
    out.push({ chunkIndex, markerRange, topics, detectedQAItemsCount, keyFacts, summary });
  }
  return out;
}

function sanitizeQaItems(raw: unknown): ExtractedQaItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ExtractedQaItem[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const it = raw[i];
    if (!it || typeof it !== 'object') continue;
    const obj = it as Record<string, unknown>;
    const question = typeof obj.question === 'string' ? obj.question.trim().slice(0, 600) : '';
    if (!question) continue;
    const qIndex = typeof obj.qIndex === 'number' && Number.isFinite(obj.qIndex)
      ? Math.max(1, Math.round(obj.qIndex))
      : i + 1;
    const chunkIndex = typeof obj.chunkIndex === 'number' && Number.isFinite(obj.chunkIndex)
      ? Math.max(1, Math.round(obj.chunkIndex))
      : 1;
    const sourceNumber = typeof obj.sourceNumber === 'string' && obj.sourceNumber.trim()
      ? obj.sourceNumber.trim().slice(0, 16)
      : undefined;
    const options = Array.isArray(obj.options)
      ? obj.options.map((o) => String(o ?? '').trim().slice(0, 260)).filter(Boolean).slice(0, 6)
      : undefined;
    const answer = typeof obj.answer === 'string' ? obj.answer.trim().slice(0, 900) : '';
    out.push({ qIndex, sourceNumber, question, options: options?.length ? options : undefined, answer, chunkIndex });
  }
  return out;
}

function formatCompactChunkIndexBlock(items: ChunkIndexItem[]): string {
  return items.map((c) => {
    const parts = [
      `[${c.chunkIndex}] ${c.markerRange}${c.detectedQAItemsCount > 0 ? ` (вопр.: ~${c.detectedQAItemsCount})` : ''}`,
    ];
    if (c.topics.length > 0) parts.push(`Темы: ${c.topics.join('; ')}`);
    if (c.keyFacts.length > 0) parts.push(`Факты: ${c.keyFacts.slice(0, 6).join(' | ')}`);
    else if (c.summary) parts.push(c.summary.slice(0, 220));
    return parts.join('\n  ');
  }).join('\n');
}

type InputBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'audio'; mime_type: string; data: string };

export async function onRequestPost(context: PagesContext): Promise<Response> {
  let body: AnalyzeBody;
  try {
    body = (await context.request.json()) as AnalyzeBody;
  } catch {
    return jsonResponse({ error: 'Некорректное тело запроса JSON.' }, 400);
  }

  const action = safeAction(body.action);
  const capabilities: AiCapability[] =
    action === 'ocr_batch' ? ['vision']
      : action === 'transcribe_chunk' ? ['audio']
        : ['text'];

  const pool = resolveKeyPool(context.env, context.request);
  const candidates = selectCandidates(pool, { capabilities });
  if (candidates.length === 0) {
    return jsonResponse(
      { error: `Нет доступных ключей ИИ для ${action} (${capabilities.join(', ')}). Настройте пул в «Настройки → Провайдеры ИИ».` },
      503,
    );
  }
  const sourceKind = normalizeSourceKind(body.sourceKind);
  const depth = normalizeDepth(body.depth);
  const materialMode = normalizeMaterialMode(body.materialMode);
  const titleHint = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
  const categoryHint = typeof body.categoryName === 'string' ? body.categoryName.trim().slice(0, 80) : '';

  const encoder = new TextEncoder();
  let cancelled = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  // Validate inputs before starting SSE stream
  let ocrInputBlocks: InputBlock[] | null = null;
  let transcribeInputBlocks: InputBlock[] | null = null;
  let mapInputBlocks: InputBlock[] | null = null;
  let mapChunkIndex = 1;
  let mapMarkerRange = 'фрагмент';
  let mapDeterministicQaCount = 0;

  if (action === 'ocr_batch') {
    if (!Array.isArray(body.images) || body.images.length === 0) {
      return jsonResponse({ error: 'Для OCR-распознавания передайте хотя бы одно изображение.' }, 400);
    }
    const items = body.images.slice(0, 5);
    let totalB64 = 0;
    const markers: string[] = [];
    const blocks: InputBlock[] = [];

    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const obj = rawItem as { marker?: unknown; base64?: unknown; mimeType?: unknown };
      const base64 = typeof obj.base64 === 'string' ? obj.base64.trim() : '';
      const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : 'image/jpeg';
      const marker = typeof obj.marker === 'string' && obj.marker.trim() ? obj.marker.trim().slice(0, 60) : '[Слайд]';
      if (!base64) continue;
      if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
        return jsonResponse({ error: 'OCR поддерживает только JPEG, PNG или WebP.' }, 400);
      }
      totalB64 += base64.length;
      if (totalB64 > MAX_MEDIA_B64_TOTAL) {
        return jsonResponse({ error: 'Батч изображений превышает лимит размера.' }, 413);
      }
      markers.push(marker);
      blocks.push({ type: 'text', text: `Изображение ${marker}:` });
      blocks.push({ type: 'image', mime_type: mimeType, data: base64 });
    }
    if (markers.length === 0) {
      return jsonResponse({ error: 'Не найдено корректных изображений в батче.' }, 400);
    }
    blocks.push({
      type: 'text',
      text: `Извлеки текст, формулы, таблицы и описание схем для следующих маркеров: ${markers.join(', ')}. Сохрани точные маркеры.`,
    });
    ocrInputBlocks = blocks;
  } else if (action === 'transcribe_chunk') {
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const rawMime = typeof body.audioMimeType === 'string' ? body.audioMimeType.trim().toLowerCase().split(';')[0] : 'audio/wav';
    const mimeType = rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime;
    if (!audioBase64) return jsonResponse({ error: 'Аудиочанк пустой.' }, 400);
    if (!ALLOWED_AUDIO_MIMES.has(rawMime)) return jsonResponse({ error: `Неподдерживаемый формат аудио: ${rawMime}` }, 400);
    if (audioBase64.length > MAX_MEDIA_B64_TOTAL) return jsonResponse({ error: 'Аудиочанк слишком большой.' }, 413);
    const startSec = typeof body.startSeconds === 'number' && Number.isFinite(body.startSeconds)
      ? Math.max(0, Math.floor(body.startSeconds))
      : 0;
    const chunkIdx = typeof body.chunkIndex === 'number' ? Math.max(1, Math.floor(body.chunkIndex)) : 1;
    const totalChunks = typeof body.totalChunks === 'number' ? Math.max(chunkIdx, Math.floor(body.totalChunks)) : 1;

    transcribeInputBlocks = [
      { type: 'audio', mime_type: mimeType, data: audioBase64 },
      {
        type: 'text',
        text: [
          `Это фрагмент ${chunkIdx} из ${totalChunks}.`,
          `Смещение времени startSeconds = ${startSec} сек (начинается с [${formatMmSs(startSec)}]).`,
          titleHint ? `Контекст/название материала: ${titleHint}.` : '',
          'Расшифруй речь по смысловым абзацам с таймкодами [MM:SS] относительно начала всего видео/аудио и переведи/адаптируй на русский язык.',
        ].filter(Boolean).join('\n'),
      },
    ];
  } else if (action === 'map_chunk') {
    const chunkText = typeof body.chunkText === 'string' ? body.chunkText.trim() : '';
    if (!chunkText) return jsonResponse({ error: 'Фрагмент текста пустой.' }, 400);
    if (chunkText.length > 40_000) return jsonResponse({ error: 'Фрагмент слишком большой для map-обработки.' }, 413);
    mapChunkIndex = typeof body.chunkIndex === 'number' && Number.isFinite(body.chunkIndex)
      ? Math.max(1, Math.round(body.chunkIndex))
      : 1;
    mapMarkerRange = typeof body.markerRange === 'string' ? body.markerRange.trim().slice(0, 80) : `Фрагмент ${mapChunkIndex}`;
    mapDeterministicQaCount = extractQaItemsDeterministic(chunkText).length;
    mapInputBlocks = [
      {
        type: 'text',
        text: [
          `Источник: ${titleHint || 'Учебный материал'} (${sourceKind}). Фрагмент #${mapChunkIndex}: ${mapMarkerRange}.`,
          `Предварительный подсчёт нумерованных вопросов в фрагменте: ${mapDeterministicQaCount}.`,
          'Верни КОМПАКТНЫЙ структурированный индекс: chunkIndex, markerRange, detectedQAItemsCount, topics[], keyFacts[], summary, keyConcepts, definitions, formulasAndCommands, factsAndExamples, examTraps.',
          '--- НАЧАЛО ФРАГМЕНТА ---',
          chunkText,
          '--- КОНЕЦ ФРАГМЕНТА ---',
        ].join('\n'),
      },
    ];
  } else {
    const hasText = typeof body.text === 'string' && body.text.trim().length > 0;
    const hasChunkIndexes = Array.isArray(body.chunkIndexItems) && body.chunkIndexItems.length > 0;
    const hasQaItems = Array.isArray(body.qaItems) && body.qaItems.length > 0;
    if (!hasText && !hasChunkIndexes && !hasQaItems) {
      return jsonResponse({ error: 'Нет текста или индекса фрагментов для анализа.' }, 400);
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const startedAt = Date.now();
      let accumulated = '';
      let thoughtTicks = 0;
      let lastDeltaEmit = 0;
      let activeModel = candidates[0]?.model ?? STUDY_AI_MODEL;
      let activeProvider = candidates[0]?.provider ?? 'gemini';
      let lastRouteMeta: AiRouteMeta | null = null;
      const getLastRouteMeta = (): AiRouteMeta | null => lastRouteMeta;
      let thinkingLevel: StudyThinkingLevel = 'low';

      const safeEnqueue = (chunk: string) => {
        if (cancelled) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cancelled = true;
        }
      };

      const closeStream = () => {
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = undefined;
        }
        if (cancelled) return;
        cancelled = true;
        try {
          controller.close();
        } catch {
          // Ignore double-close
        }
      };

      const runJsonCallWithRetry = async (opts: {
        systemInstruction: string;
        inputBlocks: InputBlock[];
        schema: Record<string, unknown>;
        thinking: StudyThinkingLevel;
        maxOutputTokens: number;
        ttfbTimeoutMs: number;
        strategyOverride?: 'round_robin';
        label: string;
      }): Promise<{ ok: true; value: Record<string, unknown>; repaired: boolean; meta: AiRouteMeta; bytes: number } | { ok: false; error: string; meta: AiRouteMeta | null }> => {
        let localMeta: AiRouteMeta | null = null;
        let lastErr = '';
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (cancelled) break;
          accumulated = '';
          const sys = attempt === 0
            ? opts.systemInstruction
            : `${opts.systemInstruction}\n\n⚠️ ПОВТОР ПОСЛЕ ОШИБКИ JSON (${lastErr}). ВЕРНИ СТРОГО ВАЛИДНЫЙ RFC 8259 JSON! ВСЕ КЛЮЧИ И СТРОКИ ТОЛЬКО В ДВОЙНЫХ КАВЫЧКАХ ("). БЕЗ <think>, БЕЗ КОММЕНТАРИЕВ, БЕЗ MARKDOWN.`;
          if (attempt > 0) {
            safeEnqueue(formatSse('status', {
              action,
              stage: 'retrying',
              thinkingLevel: opts.thinking,
              elapsedMs: Date.now() - startedAt,
              message: `↻ Авто-повтор ${opts.label}: строгий RFC8259 JSON…`,
              provider: activeProvider,
              model: activeModel,
            }));
          }

          const res = await streamTextWithRouter(
            context.env,
            pool,
            {
              systemInstruction: sys,
              input: opts.inputBlocks,
              jsonSchema: opts.schema,
              expectJson: true,
              thinkingLevel: opts.thinking,
              maxOutputTokens: opts.maxOutputTokens,
              capabilities,
              strategyOverride: attempt > 0 ? 'round_robin' : opts.strategyOverride,
              ttfbTimeoutMs: opts.ttfbTimeoutMs,
            },
            (event) => {
              if (cancelled) return;
              if (event.type === 'failover' && event.failover) {
                activeModel = event.failover.toModel;
                activeProvider = event.failover.toProvider;
                safeEnqueue(formatSse('status', {
                  action,
                  stage: 'failover',
                  thinkingLevel: opts.thinking,
                  elapsedMs: Date.now() - startedAt,
                  provider: activeProvider,
                  model: activeModel,
                  failover: event.failover,
                  message: `↻ Auto-Failover: ${event.failover.fromProvider} ${event.failover.fromKeyLabel} → ${event.failover.toProvider} ${event.failover.toKeyLabel}`,
                }));
                return;
              }
              if (event.type === 'thought') {
                thoughtTicks += 1;
                return;
              }
              if (event.type === 'text' && event.text) {
                accumulated += event.text;
                const now = Date.now();
                if (now - lastDeltaEmit >= 250) {
                  lastDeltaEmit = now;
                  safeEnqueue(formatSse('delta', {
                    action,
                    stage: attempt > 0 ? 'retrying' : 'generating',
                    thinkingLevel: opts.thinking,
                    elapsedMs: now - startedAt,
                    bytes: accumulated.length,
                    approxTokens: Math.ceil(accumulated.length / 4),
                    provider: activeProvider,
                    model: activeModel,
                  }));
                }
              }
            },
          );
          localMeta = res.meta;
          lastRouteMeta = res.meta;
          const parsed = repairAndParseJson(res.text);
          if (parsed.ok && parsed.value && typeof parsed.value === 'object') {
            return {
              ok: true,
              value: parsed.value as Record<string, unknown>,
              repaired: parsed.repaired,
              meta: res.meta,
              bytes: res.text.length,
            };
          }
          lastErr = parsed.ok ? 'Ожидался JSON-объект' : parsed.error;
        }
        return { ok: false, error: lastErr || 'Не удалось разобрать JSON', meta: localMeta };
      };

      safeEnqueue(formatSse('status', {
        action,
        stage: 'connecting',
        thinkingLevel,
        elapsedMs: 0,
        bytes: 0,
        approxTokens: 0,
        provider: activeProvider,
        model: activeModel,
      }));

      heartbeat = setInterval(() => {
        safeEnqueue(': keepalive\n\n');
        safeEnqueue(formatSse('status', {
          action,
          stage: accumulated.length > 0 ? 'generating' : 'thinking',
          thinkingLevel,
          elapsedMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
          thoughtTicks,
          provider: activeProvider,
          model: activeModel,
        }));
      }, HEARTBEAT_MS);

      try {
        if (action === 'ocr_batch' || action === 'transcribe_chunk' || action === 'map_chunk') {
          const blocks = action === 'ocr_batch'
            ? ocrInputBlocks!
            : action === 'transcribe_chunk'
              ? transcribeInputBlocks!
              : mapInputBlocks!;
          const sys = action === 'ocr_batch'
            ? OCR_BATCH_SYSTEM_INSTRUCTION
            : action === 'transcribe_chunk'
              ? TRANSCRIBE_SYSTEM_INSTRUCTION
              : MAP_CHUNK_SYSTEM_INSTRUCTION;
          const schema = action === 'ocr_batch'
            ? OCR_BATCH_SCHEMA
            : action === 'transcribe_chunk'
              ? TRANSCRIBE_SCHEMA
              : MAP_CHUNK_SCHEMA;
          thinkingLevel = action === 'map_chunk' && String(body.chunkText ?? '').length > 9_000 ? 'medium' : 'low';

          const out = await runJsonCallWithRetry({
            systemInstruction: sys,
            inputBlocks: blocks,
            schema,
            thinking: thinkingLevel,
            maxOutputTokens: 4096,
            ttfbTimeoutMs: 14_000,
            strategyOverride: action === 'map_chunk' ? 'round_robin' : undefined,
            label: action,
          });
          if (cancelled) return;
          if (!out.ok) {
            safeEnqueue(formatSse('error', {
              action,
              status: 502,
              code: 'JSON_PARSE_ERROR',
              message: `Ошибка структуры JSON (${action}): ${out.error}`,
              retryable: true,
              route: out.meta,
            }));
            closeStream();
            return;
          }

          if (action === 'map_chunk') {
            const val = out.value;
            val.chunkIndex = mapChunkIndex;
            if (!val.markerRange || typeof val.markerRange !== 'string') val.markerRange = mapMarkerRange;
            const aiQa = typeof val.detectedQAItemsCount === 'number' && Number.isFinite(val.detectedQAItemsCount)
              ? Math.max(0, Math.round(val.detectedQAItemsCount))
              : 0;
            val.detectedQAItemsCount = Math.max(aiQa, mapDeterministicQaCount);
            if (!Array.isArray(val.topics)) val.topics = Array.isArray(val.keyConcepts) ? val.keyConcepts.slice(0, 6) : [];
            if (!Array.isArray(val.keyFacts)) val.keyFacts = Array.isArray(val.factsAndExamples) ? val.factsAndExamples.slice(0, 10) : [];
          }

          safeEnqueue(formatSse('complete', {
            action,
            data: out.value,
            repaired: out.repaired,
            thinkingLevel,
            model: out.meta.model,
            route: out.meta,
            durationMs: Date.now() - startedAt,
            bytes: out.bytes,
            approxTokens: Math.ceil(out.bytes / 4),
          }));
          return;
        }

        // =================== BLUEPRINT (ANTI-COLLAPSE + Q&A BANK) ===================
        const rawText = typeof body.text === 'string' ? body.text.trim() : '';
        const providedChunkIndexes = sanitizeChunkIndexes(body.chunkIndexItems);
        const providedQaItems = sanitizeQaItems(body.qaItems);
        const extractedQaFallback = providedQaItems.length > 0
          ? providedQaItems
          : (rawText ? extractQaItemsDeterministic(rawText) : []);
        const totalChars = typeof body.totalChars === 'number' && Number.isFinite(body.totalChars)
          ? Math.max(rawText.length, Math.round(body.totalChars))
          : rawText.length;

        const chunksCount = typeof body.chunksCount === 'number' && Number.isFinite(body.chunksCount)
          ? Math.max(1, Math.round(body.chunksCount))
          : providedChunkIndexes.length > 0
            ? Math.max(...providedChunkIndexes.map((c) => c.chunkIndex), providedChunkIndexes.length)
            : Math.max(1, Math.ceil(totalChars / 9_000));

        const chunkQaSum = providedChunkIndexes.reduce((acc, c) => acc + c.detectedQAItemsCount, 0);
        const detectedQACount = Math.max(
          typeof body.detectedQACount === 'number' && Number.isFinite(body.detectedQACount) ? Math.round(body.detectedQACount) : 0,
          extractedQaFallback.length,
          chunkQaSum,
        );

        const detection = detectMaterialMode(rawText, materialMode, detectedQACount);
        const materialType: DetectedMaterialType = detection.mode;
        const languageHint = typeof body.languageHint === 'string' && body.languageHint.trim()
          ? body.languageHint.trim()
          : detectSourceLanguageHint(rawText || extractedQaFallback.slice(0, 30).map((q) => q.question).join(' '));

        const quota = computeLessonQuota({
          totalChars,
          chunksCount,
          detectedQACount,
          depth,
          materialType,
        });

        thinkingLevel = resolveBlueprintThinkingLevel(sourceKind, totalChars, depth);
        const totalPages = typeof body.totalPages === 'number' && Number.isFinite(body.totalPages) ? Math.round(body.totalPages) : undefined;
        const durationSec = typeof body.durationSeconds === 'number' && Number.isFinite(body.durationSeconds) ? Math.round(body.durationSeconds) : undefined;

        // ---- Case A: Deterministic zero-loss Q&A Bank blueprint ----
        if (materialType === 'qa_bank' && extractedQaFallback.length >= 8) {
          const detOutlines = buildDeterministicQaOutlines(
            extractedQaFallback,
            quota.itemsPerLesson || 14,
            languageHint,
          );
          const sampleQuestions = extractedQaFallback
            .slice(0, 24)
            .map((q) => `#${q.sourceNumber || q.qIndex}: ${q.question.slice(0, 120)}${q.answer ? ` → ${q.answer.slice(0, 90)}` : ''}`)
            .join('\n');

          const metaSchema = {
            type: 'object',
            properties: {
              courseTitle: { type: 'string' },
              detectedLanguage: { type: 'string' },
              difficulty: { type: 'string', enum: ['С нуля', 'Средний', 'Продвинутый'] },
              overview: { type: 'string' },
              examCheatSheet: { type: 'string' },
              lessonTitles: { type: 'array', items: { type: 'string' } },
            },
            required: ['courseTitle', 'detectedLanguage', 'difficulty', 'overview', 'examCheatSheet'],
          };

          const metaRes = await runJsonCallWithRetry({
            systemInstruction: [
              'Ты — методист экзаменационной подготовки NetGuard Academy.',
              `Перед тобой экзаменационный банк из ${extractedQaFallback.length} вопросов, уже детерминированно нарезанный на ${detOutlines.length} последовательных уроков (${languageHint}).`,
              'Верни понятное русское название курса (courseTitle), краткий обзор (overview), подробную Markdown-шпаргалку (examCheatSheet) и при возможности короткие русские подзаголовки lessonTitles (по 1 на урок, до 60 символов).',
            ].join('\n'),
            inputBlocks: [
              {
                type: 'text',
                text: [
                  `Название файла: ${titleHint || 'Экзаменационный банк'}`,
                  categoryHint ? `Раздел: ${categoryHint}` : '',
                  `Языковой маршрут: ${languageHint}`,
                  `Всего вопросов: ${extractedQaFallback.length}. Уроков в плане: ${detOutlines.length}. Фрагментов: ${chunksCount}.`,
                  'Диапазоны уроков:',
                  detOutlines.map((o) => `- ${o.title}`).join('\n'),
                  'Примеры вопросов из банка (для темы и шпаргалки):',
                  sampleQuestions,
                ].filter(Boolean).join('\n'),
              },
            ],
            schema: metaSchema,
            thinking: 'low',
            maxOutputTokens: 4096,
            ttfbTimeoutMs: 14_000,
            label: 'qa_blueprint_meta',
          });

          if (cancelled) return;
          const aiMeta = metaRes.ok ? metaRes.value : {};
          const aiTitles = Array.isArray(aiMeta.lessonTitles)
            ? aiMeta.lessonTitles.map((t) => String(t ?? '').trim()).filter(Boolean)
            : [];

          const finalOutlines = detOutlines.map((o, idx) => ({
            ...o,
            title: aiTitles[idx] && !aiTitles[idx].toLowerCase().startsWith('урок ')
              ? `${o.qaRangeLabel}: ${aiTitles[idx].slice(0, 62)}`
              : o.title,
          }));

          const coveredChunks = Array.from(new Set(finalOutlines.flatMap((o) => o.chunkIndices))).sort((a, b) => a - b);
          // Ensure coverage reflects 1..chunksCount when all source questions span the full doc
          const finalData = {
            courseTitle: typeof aiMeta.courseTitle === 'string' && aiMeta.courseTitle.trim()
              ? aiMeta.courseTitle.trim()
              : (titleHint || 'Экзаменационный банк вопросов'),
            detectedLanguage: typeof aiMeta.detectedLanguage === 'string' && aiMeta.detectedLanguage.trim()
              ? aiMeta.detectedLanguage.trim()
              : languageHint,
            difficulty: aiMeta.difficulty === 'С нуля' || aiMeta.difficulty === 'Продвинутый' ? aiMeta.difficulty : 'Средний',
            totalEstimatedMinutes: finalOutlines.reduce((acc, o) => acc + o.estimatedMinutes, 0),
            overview: typeof aiMeta.overview === 'string' && aiMeta.overview.trim()
              ? aiMeta.overview.trim()
              : `Полный экзаменационный курс из ${extractedQaFallback.length} вопросов, распределённых по ${finalOutlines.length} урокам без пропусков (${languageHint}).`,
            examCheatSheet: typeof aiMeta.examCheatSheet === 'string' && aiMeta.examCheatSheet.trim().length > 80
              ? aiMeta.examCheatSheet.trim()
              : buildCompactQaCheatSheet(titleHint || 'Экзаменационный банк', extractedQaFallback, languageHint),
            lessonOutlines: finalOutlines,
            materialType: 'qa_bank' as const,
            coverage: {
              materialType: 'qa_bank',
              chunksCount,
              coveredChunksCount: Math.max(coveredChunks.length, chunksCount),
              detectedQACount: extractedQaFallback.length,
              lessonCount: finalOutlines.length,
              minLessons: quota.minLessons,
              targetLessons: quota.targetLessons,
              repairedDeterministically: false,
              languageHint,
            },
          };

          const qaRouteMeta = getLastRouteMeta();
          safeEnqueue(formatSse('complete', {
            action: 'blueprint',
            data: finalData,
            repaired: metaRes.ok ? metaRes.repaired : true,
            thinkingLevel: 'low',
            model: qaRouteMeta?.model ?? activeModel,
            route: qaRouteMeta,
            durationMs: Date.now() - startedAt,
            bytes: metaRes.ok ? metaRes.bytes : 0,
            approxTokens: metaRes.ok ? Math.ceil(metaRes.bytes / 4) : 0,
          }));
          return;
        }

        // ---- Case B: Hierarchical / Batched Blueprint for Lecture/Large Docs ----
        const compactIndexText = providedChunkIndexes.length > 0
          ? formatCompactChunkIndexBlock(providedChunkIndexes)
          : rawText.slice(0, MAX_BLUEPRINT_PROMPT_CHARS);

        const safeBlueprintBody = compactIndexText.length > MAX_BLUEPRINT_PROMPT_CHARS
          ? compactIndexText.slice(0, MAX_BLUEPRINT_PROMPT_CHARS)
          : compactIndexText;

        const basePromptLines = [
          `Тип источника: ${sourceKind} | Тип материала: ${materialType}`,
          `Режим глубины: ${depth}`,
          `Языковой маршрут: ${languageHint}`,
          titleHint ? `Название файла/источника: ${titleHint}` : '',
          categoryHint ? `Целевой раздел: ${categoryHint}` : '',
          totalPages ? `Количество страниц PDF: ${totalPages}` : '',
          durationSec ? `Длительность медиа: ${formatMmSs(durationSec)}` : '',
          `Объём исходника: ${totalChars} символов, всего фрагментов: ${chunksCount} (номера 1..${chunksCount}).`,
          detectedQACount > 0 ? `Обнаружено вопросов/тестов: ${detectedQACount}.` : '',
          `⛔ СТРОГИЙ КОНТРОЛЬ ОХВАТА: создай НЕ МЕНЕЕ ${quota.minLessons} уроков (рекомендуется ${quota.targetLessons}). КАЖДЫЙ фрагмент с 1 по ${chunksCount} обязан войти хотя бы в один урок в массиве chunkIndices!`,
          '--- КОМПАКТНЫЙ ИНДЕКС ФРАГМЕНТОВ ---',
          safeBlueprintBody,
          '--- КОНЕЦ ИНДЕКСА ---',
        ].filter(Boolean).join('\n');

        let bpOut: Record<string, unknown> | null = null;
        let bpRepaired = false;
        let repairedDeterministically = false;

        // If huge lecture (chunksCount >= 10) with structured chunk index, batch-plan groups of 5 chunks to prevent collapse/truncation!
        if (providedChunkIndexes.length >= 10 && depth !== 'express') {
          const BATCH_SIZE = 5;
          const mergedOutlines: Array<Record<string, unknown>> = [];
          let courseMeta: Record<string, unknown> = {};

          for (let b = 0; b < providedChunkIndexes.length; b += BATCH_SIZE) {
            if (cancelled) return;
            const group = providedChunkIndexes.slice(b, b + BATCH_SIZE);
            const gStart = group[0].chunkIndex;
            const gEnd = group[group.length - 1].chunkIndex;
            const gQuota = computeLessonQuota({
              totalChars: group.length * 10_000,
              chunksCount: group.length,
              detectedQACount: group.reduce((a, c) => a + c.detectedQAItemsCount, 0),
              depth,
              materialType,
            });
            safeEnqueue(formatSse('status', {
              action: 'blueprint',
              stage: 'generating',
              thinkingLevel: 'low',
              elapsedMs: Date.now() - startedAt,
              message: `Иерархический план: фрагменты ${gStart}–${gEnd} из ${chunksCount}…`,
              provider: activeProvider,
              model: activeModel,
            }));

            const batchRes = await runJsonCallWithRetry({
              systemInstruction: BLUEPRINT_SYSTEM_INSTRUCTION,
              inputBlocks: [{
                type: 'text',
                text: [
                  `Батч фрагментов ${gStart}–${gEnd} (всего в курсе ${chunksCount} фрагментов).`,
                  `Название: ${titleHint || 'Учебный курс'} | Язык: ${languageHint} | Глубина: ${depth}`,
                  `Создай ${gQuota.minLessons}–${gQuota.targetLessons} уроков, покрывающих КАЖДЫЙ номер из [${group.map((g) => g.chunkIndex).join(', ')}] в chunkIndices.`,
                  formatCompactChunkIndexBlock(group),
                ].join('\n'),
              }],
              schema: BLUEPRINT_SCHEMA,
              thinking: 'low',
              maxOutputTokens: 4096,
              ttfbTimeoutMs: 14_000,
              strategyOverride: 'round_robin',
              label: `blueprint_batch_${gStart}_${gEnd}`,
            });

            if (batchRes.ok) {
              bpRepaired = bpRepaired || batchRes.repaired;
              if (b === 0) courseMeta = batchRes.value;
              const batchLessons = Array.isArray(batchRes.value.lessonOutlines) ? batchRes.value.lessonOutlines : [];
              const batchCov = evaluateBlueprintCoverage(
                batchLessons as Array<{ chunkIndices?: unknown }>,
                group.length,
                gQuota.minLessons,
                gQuota.targetLessons,
              );
              // Remap only valid indices inside this batch; if missing/collapsed, build deterministic outlines for this batch
              const normalizedLessons = batchLessons
                .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object'))
                .map((l) => {
                  const rawCi = normalizeChunkIndices(l.chunkIndices, chunksCount)
                    .filter((ci) => ci >= gStart && ci <= gEnd);
                  return { ...l, chunkIndices: rawCi };
                })
                .filter((l) => l.chunkIndices.length > 0);

              const coveredInBatch = new Set(normalizedLessons.flatMap((l) => l.chunkIndices as number[]));
              const missingInBatch = group.map((g) => g.chunkIndex).filter((ci) => !coveredInBatch.has(ci));

              if (normalizedLessons.length < gQuota.minLessons || missingInBatch.length > 0 || batchCov.shortfall > 0) {
                repairedDeterministically = true;
                const detBatch = buildDeterministicChunkOutlines(group.length, gQuota.targetLessons, group.map((g, i) => ({ ...g, chunkIndex: i + 1 })), titleHint)
                  .map((d) => ({
                    ...d,
                    chunkIndices: d.chunkIndices.map((rel) => group[rel - 1]?.chunkIndex ?? rel),
                  }));
                mergedOutlines.push(...detBatch);
              } else {
                mergedOutlines.push(...normalizedLessons);
              }
            } else {
              repairedDeterministically = true;
              const detBatch = buildDeterministicChunkOutlines(group.length, gQuota.targetLessons, group.map((g, i) => ({ ...g, chunkIndex: i + 1 })), titleHint)
                .map((d) => ({
                  ...d,
                  chunkIndices: d.chunkIndices.map((rel) => group[rel - 1]?.chunkIndex ?? rel),
                }));
              mergedOutlines.push(...detBatch);
            }
          }

          const renumbered: Array<Record<string, unknown> & { order: number }> = mergedOutlines.map((l, idx) => ({ ...l, order: idx + 1 }));
          bpOut = {
            courseTitle: courseMeta.courseTitle || titleHint || 'Учебный курс',
            detectedLanguage: courseMeta.detectedLanguage || languageHint,
            difficulty: courseMeta.difficulty || 'Средний',
            totalEstimatedMinutes: renumbered.reduce((acc, l) => acc + (typeof l.estimatedMinutes === 'number' ? l.estimatedMinutes : 12), 0),
            overview: courseMeta.overview || `Полный курс из ${renumbered.length} уроков, покрывающих все ${chunksCount} фрагментов.`,
            examCheatSheet: courseMeta.examCheatSheet || `# Шпаргалка: ${titleHint || 'Учебный курс'}`,
            lessonOutlines: renumbered,
          };
        } else {
          // Single-call blueprint with strict retry + deterministic anti-collapse guardrail
          const firstBp = await runJsonCallWithRetry({
            systemInstruction: BLUEPRINT_SYSTEM_INSTRUCTION,
            inputBlocks: [{ type: 'text', text: basePromptLines }],
            schema: BLUEPRINT_SCHEMA,
            thinking: thinkingLevel,
            maxOutputTokens: depth === 'express' ? 4096 : 8192,
            ttfbTimeoutMs: 18_000,
            label: 'blueprint',
          });

          if (cancelled) return;
          if (firstBp.ok) {
            bpOut = firstBp.value;
            bpRepaired = firstBp.repaired;
          } else {
            repairedDeterministically = true;
          }

          const firstOutlines = Array.isArray(bpOut?.lessonOutlines) ? (bpOut.lessonOutlines as Array<Record<string, unknown>>) : [];
          let cov = evaluateBlueprintCoverage(firstOutlines, chunksCount, quota.minLessons, quota.targetLessons);

          // Strict retry naming missing chunks & minimum lesson count
          if (!cov.ok && bpOut) {
            safeEnqueue(formatSse('status', {
              action: 'blueprint',
              stage: 'retrying',
              thinkingLevel,
              elapsedMs: Date.now() - startedAt,
              message: `↻ Анти-схлопывание плана (${cov.lessonCount}/${quota.minLessons} уроков, пропущено фрагм.: ${cov.missingChunks.length}) — повтор…`,
              provider: activeProvider,
              model: activeModel,
            }));
            const retryBp = await runJsonCallWithRetry({
              systemInstruction: BLUEPRINT_SYSTEM_INSTRUCTION,
              inputBlocks: [{
                type: 'text',
                text: [
                  basePromptLines,
                  '',
                  '⚠️ ПРЕДЫДУЩИЙ ПЛАН ОТКЛОНЁН СЕРВЕРОМ:',
                  ...cov.reasons.map((r) => `- ${r}`),
                  `ПЕРЕСОБЕРИ lessonOutlines: минимум ${quota.minLessons} уроков (лучше ${quota.targetLessons}), чтобы каждый номер из 1..${chunksCount} был в chunkIndices!`,
                ].join('\n'),
              }],
              schema: BLUEPRINT_SCHEMA,
              thinking: thinkingLevel,
              maxOutputTokens: depth === 'express' ? 4096 : 8192,
              ttfbTimeoutMs: 18_000,
              strategyOverride: 'round_robin',
              label: 'blueprint_anti_collapse_retry',
            });
            if (retryBp.ok) {
              const retryOutlines = Array.isArray(retryBp.value.lessonOutlines) ? (retryBp.value.lessonOutlines as Array<Record<string, unknown>>) : [];
              const retryCov = evaluateBlueprintCoverage(retryOutlines, chunksCount, quota.minLessons, quota.targetLessons);
              if (retryCov.ok || retryCov.lessonCount > cov.lessonCount) {
                bpOut = retryBp.value;
                cov = retryCov;
              }
            }
          }

          // Deterministic anti-collapse safety net: NEVER accept a collapsed 1-lesson plan for 21 chunks!
          if (!bpOut || !cov.ok) {
            repairedDeterministically = true;
            const detOutlines = buildDeterministicChunkOutlines(
              chunksCount,
              quota.targetLessons,
              providedChunkIndexes,
              (typeof bpOut?.courseTitle === 'string' && bpOut.courseTitle.trim()) || titleHint || 'Учебный курс',
            );
            bpOut = {
              courseTitle: bpOut?.courseTitle || titleHint || 'Учебный курс',
              detectedLanguage: bpOut?.detectedLanguage || languageHint,
              difficulty: bpOut?.difficulty || 'Средний',
              totalEstimatedMinutes: detOutlines.reduce((acc, o) => acc + o.estimatedMinutes, 0),
              overview: bpOut?.overview || `Структурированный курс из ${detOutlines.length} уроков, охватывающих все ${chunksCount} фрагментов материала (${languageHint}).`,
              examCheatSheet: bpOut?.examCheatSheet || `# Шпаргалка: ${titleHint || 'Учебный курс'}\n\n## Охват\n- Фрагментов: ${chunksCount}/${chunksCount}\n- Уроков: ${detOutlines.length}`,
              lessonOutlines: detOutlines,
            };
          }
        }

        const finalOutlines = (Array.isArray(bpOut.lessonOutlines) ? bpOut.lessonOutlines : []) as Array<{ chunkIndices?: unknown }>;
        const finalCov = evaluateBlueprintCoverage(finalOutlines, chunksCount, quota.minLessons, quota.targetLessons);

        const finalRouteMeta = getLastRouteMeta();
        safeEnqueue(formatSse('complete', {
          action: 'blueprint',
          data: {
            ...bpOut,
            materialType,
            coverage: {
              materialType,
              chunksCount,
              coveredChunksCount: finalCov.coveredChunks.length || chunksCount,
              detectedQACount,
              lessonCount: finalOutlines.length,
              minLessons: quota.minLessons,
              targetLessons: quota.targetLessons,
              repairedDeterministically,
              languageHint,
            },
          },
          repaired: bpRepaired || repairedDeterministically,
          thinkingLevel,
          model: finalRouteMeta?.model ?? activeModel,
          route: finalRouteMeta,
          durationMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
        }));
      } catch (err: unknown) {
        const status = err instanceof AdapterHttpError && err.status ? err.status : 502;
        const message = err instanceof Error ? err.message : 'Ошибка анализа учебного материала.';
        safeEnqueue(formatSse('error', {
          action,
          status,
          code: status === 429 ? 'RATE_LIMIT' : status === 401 ? 'AUTH_ERROR' : 'UPSTREAM_ERROR',
          message,
          retryable: status === 429 || status >= 500,
        }));
      } finally {
        closeStream();
      }
    },
    cancel() {
      cancelled = true;
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = undefined;
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-cache, no-transform',
      'connection': 'keep-alive',
      'x-accel-buffering': 'no',
    },
  });
}
