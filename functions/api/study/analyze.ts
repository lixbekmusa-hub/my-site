/**
 * Cloudflare Worker / Pages Function: POST /api/study/analyze
 * Actions: ocr_batch | transcribe_chunk | map_chunk | blueprint
 * Streams SSE with `: keepalive` heartbeats every 4s to prevent Cloudflare 524 timeouts.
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
import type { AiCapability } from '../_shared/aiTypes.ts';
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
const MAX_TEXT_CHARS = 120_000;

interface AnalyzeBody {
  action?: unknown;
  sourceKind?: unknown;
  depth?: unknown;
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

function safeAction(raw: unknown): StudyAnalyzeAction {
  if (raw === 'ocr_batch' || raw === 'transcribe_chunk' || raw === 'map_chunk' || raw === 'blueprint') {
    return raw;
  }
  return 'blueprint';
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
  const titleHint = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
  const categoryHint = typeof body.categoryName === 'string' ? body.categoryName.trim().slice(0, 80) : '';

  let systemInstruction: string;
  let schema: Record<string, unknown>;
  let thinkingLevel: StudyThinkingLevel;
  let maxOutputTokens: number;
  let inputBlocks: InputBlock[] = [];

  if (action === 'ocr_batch') {
    if (!Array.isArray(body.images) || body.images.length === 0) {
      return jsonResponse({ error: 'Для OCR-распознавания передайте хотя бы одно изображение.' }, 400);
    }
    const items = body.images.slice(0, 5);
    let totalB64 = 0;
    const markers: string[] = [];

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
      inputBlocks.push({ type: 'text', text: `Изображение ${marker}:` });
      inputBlocks.push({ type: 'image', mime_type: mimeType, data: base64 });
    }

    if (markers.length === 0) {
      return jsonResponse({ error: 'Не найдено корректных изображений в батче.' }, 400);
    }

    inputBlocks.push({
      type: 'text',
      text: `Извлеки текст, формулы, таблицы и описание схем для следующих маркеров: ${markers.join(', ')}. Сохрани точные маркеры.`,
    });
    systemInstruction = OCR_BATCH_SYSTEM_INSTRUCTION;
    schema = OCR_BATCH_SCHEMA;
    thinkingLevel = 'low';
    maxOutputTokens = 4096;
  } else if (action === 'transcribe_chunk') {
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const rawMime = typeof body.audioMimeType === 'string' ? body.audioMimeType.trim().toLowerCase().split(';')[0] : 'audio/wav';
    const mimeType = rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime;
    if (!audioBase64) {
      return jsonResponse({ error: 'Аудиочанк пустой.' }, 400);
    }
    if (!ALLOWED_AUDIO_MIMES.has(rawMime)) {
      return jsonResponse({ error: `Неподдерживаемый формат аудио: ${rawMime}` }, 400);
    }
    if (audioBase64.length > MAX_MEDIA_B64_TOTAL) {
      return jsonResponse({ error: 'Аудиочанк слишком большой. Уменьшите длительность сегмента.' }, 413);
    }
    const startSec = typeof body.startSeconds === 'number' && Number.isFinite(body.startSeconds)
      ? Math.max(0, Math.floor(body.startSeconds))
      : 0;
    const chunkIdx = typeof body.chunkIndex === 'number' ? Math.max(1, Math.floor(body.chunkIndex)) : 1;
    const totalChunks = typeof body.totalChunks === 'number' ? Math.max(chunkIdx, Math.floor(body.totalChunks)) : 1;

    inputBlocks = [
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
    systemInstruction = TRANSCRIBE_SYSTEM_INSTRUCTION;
    schema = TRANSCRIBE_SCHEMA;
    thinkingLevel = 'low';
    maxOutputTokens = 4096;
  } else if (action === 'map_chunk') {
    const chunkText = typeof body.chunkText === 'string' ? body.chunkText.trim() : '';
    if (!chunkText) {
      return jsonResponse({ error: 'Фрагмент текста пустой.' }, 400);
    }
    if (chunkText.length > 40_000) {
      return jsonResponse({ error: 'Фрагмент слишком большой для map-обработки.' }, 413);
    }
    const markerRange = typeof body.markerRange === 'string' ? body.markerRange.trim().slice(0, 80) : 'фрагмент';
    inputBlocks = [
      {
        type: 'text',
        text: [
          `Источник: ${titleHint || 'Учебный материал'} (${sourceKind}). Диапазон: ${markerRange}.`,
          'Разбери фрагмент ДОСЛОВНО И БЕЗ ПОТЕРЬ: сохрани все определения, термины, формулы, числа, даты, команды, примеры, причинно-следственные связи и экзаменационные ловушки.',
          '--- НАЧАЛО ФРАГМЕНТА ---',
          chunkText,
          '--- КОНЕЦ ФРАГМЕНТА ---',
        ].join('\n'),
      },
    ];
    systemInstruction = MAP_CHUNK_SYSTEM_INSTRUCTION;
    schema = MAP_CHUNK_SCHEMA;
    thinkingLevel = chunkText.length > 9_000 ? 'medium' : 'low';
    maxOutputTokens = 4096;
  } else {
    // blueprint
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) {
      return jsonResponse({ error: 'Нет текста для анализа. Загрузите файл или вставьте конспект.' }, 400);
    }
    const clampedText = text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}\n\n[Материал сокращён до ${MAX_TEXT_CHARS} символов]` : text;
    const totalPages = typeof body.totalPages === 'number' && Number.isFinite(body.totalPages) ? Math.round(body.totalPages) : undefined;
    const durationSec = typeof body.durationSeconds === 'number' && Number.isFinite(body.durationSeconds) ? Math.round(body.durationSeconds) : undefined;

    thinkingLevel = resolveBlueprintThinkingLevel(sourceKind, text.length, depth);
    systemInstruction = BLUEPRINT_SYSTEM_INSTRUCTION;
    schema = BLUEPRINT_SCHEMA;
    maxOutputTokens = depth === 'express' ? 4096 : 8192;

    inputBlocks = [
      {
        type: 'text',
        text: [
          `Тип источника: ${sourceKind}`,
          `Режим глубины: ${depth}`,
          titleHint ? `Название файла/источника: ${titleHint}` : '',
          categoryHint ? `Целевой раздел: ${categoryHint}` : '',
          totalPages ? `Количество страниц PDF: ${totalPages}` : '',
          durationSec ? `Длительность медиа: ${formatMmSs(durationSec)}` : '',
          `Объём извлечённого материала: ${text.length} символов.`,
          'Построй план курса (lessonOutlines) и подробную шпаргалку (examCheatSheet) строго на основе этого материала.',
          '--- МАТЕРИАЛ ---',
          clampedText,
          '--- КОНЕЦ МАТЕРИАЛА ---',
        ].filter(Boolean).join('\n'),
      },
    ];
  }

  const encoder = new TextEncoder();
  let cancelled = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const startedAt = Date.now();
      let accumulated = '';
      let thoughtTicks = 0;
      let lastDeltaEmit = 0;
      let activeModel = candidates[0]?.model ?? STUDY_AI_MODEL;
      let activeProvider = candidates[0]?.provider ?? 'gemini';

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
        const result = await streamTextWithRouter(
          context.env,
          pool,
          {
            systemInstruction,
            input: inputBlocks,
            jsonSchema: schema,
            expectJson: true,
            thinkingLevel,
            maxOutputTokens,
            capabilities,
            strategyOverride: action === 'map_chunk' ? 'round_robin' : undefined,
            ttfbTimeoutMs: action === 'blueprint' ? 18_000 : 12_000,
          },
          (event) => {
            if (cancelled) return;
            if (event.type === 'failover' && event.failover) {
              activeModel = event.failover.toModel;
              activeProvider = event.failover.toProvider;
              safeEnqueue(formatSse('status', {
                action,
                stage: 'failover',
                thinkingLevel,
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
                  stage: 'generating',
                  thinkingLevel,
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

        if (cancelled) return;
        const parsed = repairAndParseJson(result.text);
        if (!parsed.ok) {
          safeEnqueue(formatSse('error', {
            action,
            status: 502,
            code: 'JSON_PARSE_ERROR',
            message: `Ошибка структуры JSON (${action}): ${parsed.error}`,
            retryable: true,
            route: result.meta,
          }));
          closeStream();
          return;
        }

        safeEnqueue(formatSse('complete', {
          action,
          data: parsed.value,
          repaired: parsed.repaired,
          thinkingLevel,
          model: result.meta.model,
          route: result.meta,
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
