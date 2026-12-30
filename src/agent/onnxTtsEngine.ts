/**
 * Client-side ONNX/WASM TTS Engine (Web Worker backed with persistent warm session)
 * + External RVC/TTS Endpoint Client with fast session circuit breaker.
 */
import type { AnimeTunerConfig } from './audioDsp';
import type { OnnxWorkerRequest, OnnxWorkerResponse } from './onnxWorker';
import { getVoicePackFileBlob, type VoicePackRecord } from './voicePackDb';

const synthesisCache = new Map<string, Blob>(); // Bounded LRU cache for instant 0–20 ms replays
const MAX_SYNTH_CACHE = 48;

let onnxWorker: Worker | null = null;
let warmedPackId: string | null = null;
let warmupPromise: Promise<void> | null = null;
let warmupPromisePackId: string | null = null;
const pendingWorkerRequests = new Map<
  string,
  { resolve: (msg: OnnxWorkerResponse) => void; reject: (err: Error) => void }
>();

// Session circuit breaker for optional external RVC/TTS endpoint (prevents 5-10s timeout stalls per sentence!)
let trippedExternalUrl: string | null = null;
let trippedExternalReason: string | null = null;

// Session circuit breaker for optional Microsoft Edge Neural endpoint (cloud IPs may get HTTP 403)
let edgeNeuralTripped = false;
let edgeNeuralTripReason: string | null = null;

export function isEdgeNeuralTripped(): { tripped: boolean; reason: string | null } {
  return { tripped: edgeNeuralTripped, reason: edgeNeuralTripReason };
}

export function tripEdgeNeural(reason: string): void {
  edgeNeuralTripped = true;
  edgeNeuralTripReason = reason;
}

export function resetEdgeNeuralCircuitBreaker(): void {
  edgeNeuralTripped = false;
  edgeNeuralTripReason = null;
}

const DIGIT_WORDS_RU: Record<string, string> = {
  '0': 'ноль',
  '1': 'один',
  '2': 'два',
  '3': 'три',
  '4': 'четыре',
  '5': 'пять',
  '6': 'шесть',
  '7': 'семь',
  '8': 'восемь',
  '9': 'девять',
  '10': 'десять',
};

/**
 * Expands common NetGuard Russian abbreviations, units, and ratings (e.g. `5.3/10`)
 * before TTS so neural voices sound crisp and never stumble on symbols.
 */
export function expandUnitsForSpeech(raw: string): string {
  return raw
    // Ratings like `5.3/10` -> `пять и три из десяти`
    .replace(/(\d+)[.,](\d+)\s*\/\s*10(?![0-9])/g, (_m, a: string, b: string) => {
      const wA = DIGIT_WORDS_RU[a] ?? a;
      const wB = DIGIT_WORDS_RU[b] ?? b;
      return `${wA} и ${wB} из десяти`;
    })
    .replace(/(\d+)\s*\/\s*10(?![0-9])/g, (_m, a: string) => {
      const wA = DIGIT_WORDS_RU[a] ?? a;
      return `${wA} из десяти`;
    })
    .replace(/(\d+)\s*мл(?![а-яёa-z])/gi, '$1 миллилитров')
    .replace(/(\d+)\s*ккал(?![а-яёa-z])/gi, '$1 килокалорий')
    .replace(/(\d+)\s*кг(?![а-яёa-z])/gi, '$1 килограммов')
    .replace(/(\d+)\s*мг(?![а-яёa-z])/gi, '$1 миллиграммов')
    .replace(/(\d+)\s*см(?![а-яёa-z])/gi, '$1 сантиметров')
    .replace(/(\d+)\s*мин\.?(?![а-яёa-z])/gi, '$1 минут')
    .replace(/(\d+)\s*сек\.?(?![а-яёa-z])/gi, '$1 секунд')
    .replace(/(\d+)\s*г(?![а-яёa-z])/gi, '$1 граммов')
    .replace(/(\d+)\s*%/g, '$1 процентов')
    .replace(/(\d+)\s*°[cс]/gi, '$1 градусов')
    .replace(/(?<![а-яёa-z])БЖУ(?![а-яёa-z])/gi, 'бэ жэ у')
    .replace(/(?<![а-яёa-z])ЖКТ(?![а-яёa-z])/gi, 'жэ ка тэ')
    .replace(/\bBMR\b/g, 'базовый обмен')
    .replace(/\bTDEE\b/g, 'суточный расход')
    .replace(/\bSFX\b/g, 'эс эф икс')
    .replace(/\bAI\b/g, 'эй ай')
    .replace(/\bTTS\b/g, 'ти ти эс')
    .replace(/\s+/g, ' ')
    .trim();
}

function getOrCreateOnnxWorker(): Worker {
  if (!onnxWorker) {
    onnxWorker = new Worker(new URL('./onnxWorker.ts', import.meta.url), { type: 'module' });
    onnxWorker.onmessage = (event: MessageEvent<OnnxWorkerResponse>) => {
      const msg = event.data;
      if (!msg || !('requestId' in msg)) return;
      const waiter = pendingWorkerRequests.get(msg.requestId);
      if (!waiter) return;
      pendingWorkerRequests.delete(msg.requestId);
      if (msg.type === 'error') {
        waiter.reject(new Error(msg.message));
      } else {
        waiter.resolve(msg);
      }
    };
    onnxWorker.onerror = () => {
      for (const [, waiter] of pendingWorkerRequests) {
        waiter.reject(new Error('Фоновый ONNX-воркер остановлен.'));
      }
      pendingWorkerRequests.clear();
      warmedPackId = null;
      onnxWorker?.terminate();
      onnxWorker = null;
    };
  }
  return onnxWorker;
}

function sendWorkerMessage(req: OnnxWorkerRequest, transfer?: Transferable[]): Promise<OnnxWorkerResponse> {
  const worker = getOrCreateOnnxWorker();
  const requestId = 'requestId' in req ? req.requestId : '';
  return new Promise<OnnxWorkerResponse>((resolve, reject) => {
    if (requestId) {
      pendingWorkerRequests.set(requestId, { resolve, reject });
    }
    if (transfer && transfer.length > 0) {
      worker.postMessage(req, transfer);
    } else {
      worker.postMessage(req);
    }
  });
}

/**
 * Lazily warms up one ONNX voice pack in the dedicated Web Worker so replies don't
 * pay disk-read + WASM compile overhead on every message.
 */
export async function warmupOnnxPack(pack: VoicePackRecord): Promise<void> {
  if (typeof Worker === 'undefined' || !pack.onnxModelPath) return;
  if (warmedPackId === pack.id && onnxWorker) return;
  if (warmupPromise && warmupPromisePackId === pack.id) return warmupPromise;

  warmupPromisePackId = pack.id;
  warmupPromise = (async () => {
    const modelBlob = await getVoicePackFileBlob(pack.id, pack.onnxModelPath!);
    if (!modelBlob) {
      throw new Error('Файл весов .onnx не найден в хранилище. Переимпортируйте .zip.');
    }
    let configJson = '';
    if (pack.onnxConfigPath) {
      const cfgBlob = await getVoicePackFileBlob(pack.id, pack.onnxConfigPath);
      if (cfgBlob) configJson = await cfgBlob.text();
    }
    const modelBytes = await modelBlob.arrayBuffer();
    const res = await sendWorkerMessage(
      {
        type: 'warmup',
        requestId: crypto.randomUUID(),
        packId: pack.id,
        modelBytes,
        configJson,
      },
      [modelBytes], // Zero-copy transfer into Worker!
    );
    if (res.type === 'warmed') {
      warmedPackId = pack.id;
    }
  })().finally(() => {
    if (warmupPromisePackId === pack.id) {
      warmupPromise = null;
      warmupPromisePackId = null;
    }
  });

  return warmupPromise;
}

export function clearOnnxCachesForPack(packId?: string): void {
  if (!packId) {
    synthesisCache.clear();
    warmedPackId = null;
    onnxWorker?.postMessage({ type: 'evict' } satisfies OnnxWorkerRequest);
    return;
  }
  if (warmedPackId === packId) {
    warmedPackId = null;
    onnxWorker?.postMessage({ type: 'evict', packId } satisfies OnnxWorkerRequest);
  }
  const prefix = `${packId}::`;
  for (const key of synthesisCache.keys()) {
    if (key.startsWith(prefix)) synthesisCache.delete(key);
  }
}

export interface OnnxSynthesizeResult {
  blob: Blob;
  prepMs: number;
  synthesisMs: number;
  dspMs: number;
  sampleRate: number;
  cached: boolean;
}

/**
 * Synthesizes speech in the persistent Web Worker ONNX session with bounded LRU cache
 * and optional in-worker WSOLA pitch shift + Anime Presence EQ.
 */
export async function synthesizeWithOnnxPack(
  pack: VoicePackRecord,
  rawText: string,
  options: { speakerId?: number; rate?: number; animeTuner?: AnimeTunerConfig },
): Promise<OnnxSynthesizeResult> {
  const prepStart = performance.now();
  const normalized = expandUnitsForSpeech(rawText);
  if (!normalized) throw new Error('Пустой текст для ONNX-синтеза.');
  if (!pack.onnxModelPath) throw new Error('В выбранном пакете отсутствует файл весов .onnx.');

  const speakerId = Math.max(0, Math.round(options.speakerId ?? 0));
  const rate = Math.max(0.6, Math.min(1.6, options.rate ?? 1));
  const tuner = options.animeTuner;
  const tunerSig = tuner ? `${tuner.semitones.toFixed(1)}_${tuner.tempo.toFixed(2)}_${tuner.eq}` : 'raw';
  const cacheKey = `${pack.id}::${speakerId}::${rate.toFixed(2)}::${tunerSig}::${normalized}`;
  const hit = synthesisCache.get(cacheKey);
  if (hit) {
    synthesisCache.delete(cacheKey);
    synthesisCache.set(cacheKey, hit);
    return {
      blob: hit,
      prepMs: Math.round(performance.now() - prepStart),
      synthesisMs: 0,
      dspMs: 0,
      sampleRate: pack.sampleRate ?? 22050,
      cached: true,
    };
  }

  await warmupOnnxPack(pack);
  const prepMs = Math.round(performance.now() - prepStart);

  const res = await sendWorkerMessage({
    type: 'synth',
    requestId: crypto.randomUUID(),
    packId: pack.id,
    text: normalized,
    speakerId,
    rate,
    defaultSampleRate: pack.sampleRate ?? 22050,
    animeTuner: tuner,
  });

  if (res.type !== 'synth_done') {
    throw new Error('Неожиданный ответ ONNX-воркера.');
  }

  const blob = new Blob([res.wavBuffer], { type: 'audio/wav' });
  if (synthesisCache.size >= MAX_SYNTH_CACHE) {
    const oldest = synthesisCache.keys().next().value;
    if (oldest) synthesisCache.delete(oldest);
  }
  synthesisCache.set(cacheKey, blob);

  return {
    blob,
    prepMs,
    synthesisMs: res.synthesisMs,
    dspMs: res.dspMs,
    sampleRate: res.sampleRate,
    cached: false,
  };
}

/**
 * Validates optional external RVC / XTTS / Piper HTTP endpoint URL (`http://` or `https://`).
 */
export function validateExternalTtsUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isExternalEndpointTripped(url: string): { tripped: boolean; reason: string | null } {
  const safe = validateExternalTtsUrl(url);
  if (!safe) return { tripped: false, reason: null };
  if (trippedExternalUrl === safe) {
    return { tripped: true, reason: trippedExternalReason };
  }
  return { tripped: false, reason: null };
}

export function resetExternalCircuitBreaker(): void {
  trippedExternalUrl = null;
  trippedExternalReason = null;
}

/**
 * Calls user-provided local/cloud RVC or TTS endpoint with a fast timeout and session circuit breaker.
 */
export async function synthesizeWithExternalEndpoint(
  endpointUrl: string,
  text: string,
  options: { packId?: string; packName?: string; speakerId?: number; rate?: number; pitch?: number; signal?: AbortSignal },
): Promise<{ blob: Blob; synthesisMs: number }> {
  const safeUrl = validateExternalTtsUrl(endpointUrl);
  if (!safeUrl) {
    throw new Error('URL внешнего TTS/RVC-сервера не настроен.');
  }

  if (trippedExternalUrl === safeUrl) {
    throw new Error(trippedExternalReason || 'Внешний TTS/RVC недоступен в этой сессии (fast-fallback).');
  }

  const startedAt = performance.now();
  const timeoutCtrl = new AbortController();
  const timerId = window.setTimeout(() => timeoutCtrl.abort(), 3200);
  const forwardAbort = () => timeoutCtrl.abort();
  options.signal?.addEventListener('abort', forwardAbort, { once: true });

  try {
    const res = await fetch(safeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: expandUnitsForSpeech(text),
        voicePackId: options.packId,
        voiceName: options.packName,
        speakerId: options.speakerId ?? 0,
        rate: options.rate ?? 1,
        pitch: options.pitch ?? 1,
      }),
      signal: timeoutCtrl.signal,
    });

    if (!res.ok) {
      const msg = `Внешний TTS/RVC-сервер вернул HTTP ${res.status}.`;
      trippedExternalUrl = safeUrl;
      trippedExternalReason = msg;
      throw new Error(msg);
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.startsWith('audio/')) {
      const blob = await res.blob();
      if (blob.size === 0) throw new Error('Внешний сервер вернул пустой аудиофайл.');
      return { blob, synthesisMs: Math.round(performance.now() - startedAt) };
    }

    const json = (await res.json().catch(() => ({}))) as { audioBase64?: string; mimeType?: string; error?: string };
    if (!json.audioBase64) {
      throw new Error(json.error || 'Внешний сервер не вернул аудио.');
    }
    const binary = atob(json.audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return {
      blob: new Blob([bytes], { type: json.mimeType || 'audio/wav' }),
      synthesisMs: Math.round(performance.now() - startedAt),
    };
  } catch (err: unknown) {
    if (options.signal?.aborted) throw err;
    const msg =
      err instanceof DOMException && err.name === 'AbortError'
        ? 'Внешний TTS/RVC-сервер не ответил за 3.2 с — включён мгновенный fallback на текущую сессию.'
        : err instanceof Error
          ? err.message
          : 'Ошибка запроса к внешнему TTS/RVC-серверу.';
    trippedExternalUrl = safeUrl;
    trippedExternalReason = msg;
    throw new Error(msg);
  } finally {
    window.clearTimeout(timerId);
    options.signal?.removeEventListener('abort', forwardAbort);
  }
}
