import type { EdemaRisk, FoodTier } from '../data/foodCatalog';
import { buildAiRouterHeaders, type AiRouteMeta } from './aiRouterClient';

export type FoodCuisine = 'home' | 'cafe' | 'fastfood';
export type FoodPlateSize = 'small' | 'medium' | 'large';
export type FoodOilLevel = 'minimal' | 'medium' | 'heavy';
export type FoodConfidence = 'high' | 'medium' | 'low';

export interface FoodScanComponent {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}

export interface FoodScanTotals {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
  sugar: number;
  sodiumMg: number;
}

export interface FoodScanImpact {
  tier: FoodTier;
  bloatRisk: EdemaRisk;
  bloatReason: string;
  extraWaterMl: number;
  advice: string;
}

export interface FoodScanResult {
  dishName: string;
  confidence: FoodConfidence;
  confidencePct: number;
  confidenceNote: string;
  estimatedGrams: number;
  gramsRange: { min: number; max: number };
  components: FoodScanComponent[];
  totals: FoodScanTotals;
  netguardImpact: FoodScanImpact;
  model: string;
  analyzedAt: string;
  durationMs: number;
  routeMeta?: AiRouteMeta;
}

export interface FoodScanHistoryItem {
  id: string;
  createdAt: string;
  inputMode: 'photo' | 'text' | 'hybrid';
  result: FoodScanResult;
}

export interface FoodScanProgressEvent {
  stage: 'connecting' | 'analyzing' | 'generating' | 'failover';
  elapsedMs: number;
  bytes: number;
  approxTokens: number;
  provider?: string;
  model?: string;
  keyLabel?: string;
  maskedKey?: string;
  message?: string;
}

export interface CompressedFoodImage {
  base64: string;
  mimeType: 'image/jpeg';
  previewDataUrl: string;
  width: number;
  height: number;
  kb: number;
}

const VALID_TIERS = new Set<FoodTier>(['S', 'A', 'B', 'C', 'F']);
const VALID_RISKS = new Set<EdemaRisk>(['low', 'medium', 'high']);
const VALID_CONF = new Set<FoodConfidence>(['high', 'medium', 'low']);

const IDLE_TIMEOUT_MS = 35_000;
const MAX_TOTAL_TIMEOUT_MS = 120_000;

function nonNeg(value: unknown, decimals = 1): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
  const factor = 10 ** decimals;
  return Math.round(num * factor) / factor;
}

function clampPct(value: unknown, fallback = 65): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

/**
 * Compresses a food image client-side to max 1024px longest side, JPEG 0.85.
 */
export async function compressFoodImage(
  source: Blob | File,
  maxDim = 1024,
  quality = 0.85,
): Promise<CompressedFoodImage> {
  const objectUrl = URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось прочитать изображение. Попробуйте JPEG, PNG или WebP.'));
      el.src = objectUrl;
    });

    const srcW = Math.max(1, img.naturalWidth || img.width);
    const srcH = Math.max(1, img.naturalHeight || img.height);
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Браузер не смог подготовить холст для сжатия фото.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const previewDataUrl = canvas.toDataURL('image/jpeg', quality);
    const comma = previewDataUrl.indexOf(',');
    const base64 = comma >= 0 ? previewDataUrl.slice(comma + 1) : previewDataUrl;
    const approxBytes = Math.round((base64.length * 3) / 4);

    return {
      base64,
      mimeType: 'image/jpeg',
      previewDataUrl,
      width,
      height,
      kb: Math.max(1, Math.round(approxBytes / 1024)),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Compresses a live <video> frame directly to max 1024px JPEG 0.85.
 */
export function captureVideoFrameCompressed(
  video: HTMLVideoElement,
  maxDim = 1024,
  quality = 0.85,
): CompressedFoodImage {
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH) {
    throw new Error('Камера ещё не готова. Подождите секунду и попробуйте снова.');
  }
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Не удалось захватить кадр с камеры.');
  }
  ctx.drawImage(video, 0, 0, width, height);

  const previewDataUrl = canvas.toDataURL('image/jpeg', quality);
  const comma = previewDataUrl.indexOf(',');
  const base64 = comma >= 0 ? previewDataUrl.slice(comma + 1) : previewDataUrl;
  const approxBytes = Math.round((base64.length * 3) / 4);

  return {
    base64,
    mimeType: 'image/jpeg',
    previewDataUrl,
    width,
    height,
    kb: Math.max(1, Math.round(approxBytes / 1024)),
  };
}

interface RawFoodPayload {
  dishName?: unknown;
  confidence?: unknown;
  confidencePct?: unknown;
  confidenceNote?: unknown;
  estimatedGrams?: unknown;
  gramsRange?: { min?: unknown; max?: unknown };
  components?: Array<{
    name?: unknown;
    grams?: unknown;
    kcal?: unknown;
    protein?: unknown;
    fat?: unknown;
    carbs?: unknown;
  }>;
  totals?: {
    kcal?: unknown;
    protein?: unknown;
    fat?: unknown;
    carbs?: unknown;
    fiber?: unknown;
    sugar?: unknown;
    sodiumMg?: unknown;
  };
  netguardImpact?: {
    tier?: unknown;
    bloatRisk?: unknown;
    bloatReason?: unknown;
    extraWaterMl?: unknown;
    advice?: unknown;
  };
}

function normalizeFoodResult(
  raw: RawFoodPayload,
  meta: { model: string; analyzedAt: string; durationMs: number; routeMeta?: AiRouteMeta },
): FoodScanResult {
  const components: FoodScanComponent[] = Array.isArray(raw.components)
    ? raw.components
        .filter((c) => c && typeof c === 'object' && typeof c.name === 'string' && c.name.trim().length > 0)
        .map((c) => ({
          name: String(c.name).trim(),
          grams: Math.round(nonNeg(c.grams, 0)),
          kcal: Math.round(nonNeg(c.kcal, 0)),
          protein: nonNeg(c.protein, 1),
          fat: nonNeg(c.fat, 1),
          carbs: nonNeg(c.carbs, 1),
        }))
    : [];

  const compSumGrams = components.reduce((acc, c) => acc + c.grams, 0);
  const compSumKcal = components.reduce((acc, c) => acc + c.kcal, 0);
  const compSumP = components.reduce((acc, c) => acc + c.protein, 0);
  const compSumF = components.reduce((acc, c) => acc + c.fat, 0);
  const compSumC = components.reduce((acc, c) => acc + c.carbs, 0);

  const rawTotals = raw.totals ?? {};
  const kcal = Math.round(nonNeg(rawTotals.kcal, 0)) || Math.round(compSumKcal);
  const protein = nonNeg(rawTotals.protein, 1) || nonNeg(compSumP, 1);
  const fat = nonNeg(rawTotals.fat, 1) || nonNeg(compSumF, 1);
  const carbs = nonNeg(rawTotals.carbs, 1) || nonNeg(compSumC, 1);

  const estimatedGrams = Math.round(nonNeg(raw.estimatedGrams, 0)) || Math.round(compSumGrams);
  const rangeMin = raw.gramsRange?.min !== undefined
    ? Math.round(nonNeg(raw.gramsRange.min, 0))
    : Math.max(0, Math.round(estimatedGrams * 0.85));
  const rangeMax = raw.gramsRange?.max !== undefined
    ? Math.max(rangeMin, Math.round(nonNeg(raw.gramsRange.max, 0)))
    : Math.round(estimatedGrams * 1.15);

  const conf: FoodConfidence = VALID_CONF.has(raw.confidence as FoodConfidence)
    ? (raw.confidence as FoodConfidence)
    : 'medium';
  const defaultPct = conf === 'high' ? 84 : conf === 'medium' ? 66 : 38;
  const confidencePct = clampPct(raw.confidencePct, defaultPct);

  const rawImpact = raw.netguardImpact ?? {};
  const tier: FoodTier = VALID_TIERS.has(rawImpact.tier as FoodTier)
    ? (rawImpact.tier as FoodTier)
    : 'B';
  const bloatRisk: EdemaRisk = VALID_RISKS.has(rawImpact.bloatRisk as EdemaRisk)
    ? (rawImpact.bloatRisk as EdemaRisk)
    : 'medium';

  return {
    dishName: typeof raw.dishName === 'string' && raw.dishName.trim() ? raw.dishName.trim() : 'Неопознанное блюдо',
    confidence: conf,
    confidencePct,
    confidenceNote: typeof raw.confidenceNote === 'string' && raw.confidenceNote.trim()
      ? raw.confidenceNote.trim()
      : 'Оценка выполнена по визуальному объёму и стандартной порции.',
    estimatedGrams,
    gramsRange: { min: rangeMin, max: rangeMax },
    components,
    totals: {
      kcal,
      protein,
      fat,
      carbs,
      fiber: nonNeg(rawTotals.fiber, 1),
      sugar: nonNeg(rawTotals.sugar, 1),
      sodiumMg: Math.round(nonNeg(rawTotals.sodiumMg, 0)),
    },
    netguardImpact: {
      tier,
      bloatRisk,
      bloatReason: typeof rawImpact.bloatReason === 'string' && rawImpact.bloatReason.trim()
        ? rawImpact.bloatReason.trim()
        : '—',
      extraWaterMl: Math.min(1500, Math.round(nonNeg(rawImpact.extraWaterMl, 0))),
      advice: typeof rawImpact.advice === 'string' && rawImpact.advice.trim()
        ? rawImpact.advice.trim()
        : '—',
    },
    model: meta.model,
    analyzedAt: meta.analyzedAt,
    durationMs: meta.durationMs,
    routeMeta: meta.routeMeta,
  };
}

/**
 * Calls POST /api/health/food-scan over SSE with 4s keep-alive support.
 */
export async function runFoodScan(input: {
  imageBase64?: string;
  mimeType?: string;
  description?: string;
  cuisine?: FoodCuisine;
  plateSize?: FoodPlateSize;
  oilLevel?: FoodOilLevel;
  deepMode?: boolean;
  signal?: AbortSignal;
  onProgress?: (ev: FoodScanProgressEvent) => void;
}): Promise<FoodScanResult> {
  const controller = new AbortController();
  let abortReason: 'idle' | 'max' | 'user' | null = null;
  let idleTimer: number | undefined;

  const resetIdleTimer = () => {
    if (idleTimer !== undefined) window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      abortReason = 'idle';
      controller.abort();
    }, IDLE_TIMEOUT_MS);
  };

  const maxTimer = window.setTimeout(() => {
    abortReason = 'max';
    controller.abort();
  }, MAX_TOTAL_TIMEOUT_MS);

  const onUserAbort = () => {
    abortReason = 'user';
    controller.abort();
  };
  input.signal?.addEventListener('abort', onUserAbort);
  resetIdleTimer();

  try {
    const response = await fetch('/api/health/food-scan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        ...buildAiRouterHeaders(),
      },
      signal: controller.signal,
      body: JSON.stringify({
        imageBase64: input.imageBase64,
        mimeType: input.mimeType,
        description: input.description,
        cuisine: input.cuisine,
        plateSize: input.plateSize,
        oilLevel: input.oilLevel,
        deepMode: input.deepMode,
      }),
    });

    resetIdleTimer();

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.status === 405) {
        throw new Error('Ошибка 405: запрос не попал в Worker (проверьте wrangler.jsonc run_worker_first: ["/api/*"]).');
      }
      throw new Error(errBody.error ?? `Ошибка сервера (${response.status}).`);
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('text/event-stream') || !response.body) {
      const plain = (await response.json().catch(() => ({}))) as {
        data?: RawFoodPayload;
        model?: string;
        analyzedAt?: string;
        durationMs?: number;
        route?: AiRouteMeta;
        error?: string;
      };
      if (!plain.data) {
        throw new Error(plain.error ?? 'Сервер не вернул результат распознавания.');
      }
      return normalizeFoodResult(plain.data, {
        model: plain.model ?? 'gemini-helium',
        analyzedAt: plain.analyzedAt ?? new Date().toISOString(),
        durationMs: plain.durationMs ?? 0,
        routeMeta: plain.route,
      });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let completed: {
      data: RawFoodPayload;
      model?: string;
      analyzedAt?: string;
      durationMs?: number;
      route?: AiRouteMeta;
    } | null = null;
    let streamError: string | null = null;

    const processBlock = (block: string) => {
      const lines = block.split('\n');
      let eventName = 'message';
      const dataLines: string[] = [];

      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (dataLines.length === 0) return;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      } catch {
        return;
      }

      if (eventName === 'status' || eventName === 'delta') {
        input.onProgress?.({
          stage: (parsed.stage as FoodScanProgressEvent['stage']) ?? (eventName === 'delta' ? 'generating' : 'analyzing'),
          elapsedMs: typeof parsed.elapsedMs === 'number' ? parsed.elapsedMs : 0,
          bytes: typeof parsed.bytes === 'number' ? parsed.bytes : 0,
          approxTokens: typeof parsed.approxTokens === 'number' ? parsed.approxTokens : 0,
          provider: typeof parsed.provider === 'string' ? parsed.provider : undefined,
          model: typeof parsed.model === 'string' ? parsed.model : undefined,
          keyLabel: typeof parsed.keyLabel === 'string' ? parsed.keyLabel : undefined,
          maskedKey: typeof parsed.maskedKey === 'string' ? parsed.maskedKey : undefined,
          message: typeof parsed.message === 'string' ? parsed.message : undefined,
        });
      } else if (eventName === 'complete') {
        completed = parsed as { data: RawFoodPayload; model?: string; analyzedAt?: string; durationMs?: number; route?: AiRouteMeta };
      } else if (eventName === 'error') {
        streamError = typeof parsed.message === 'string' ? parsed.message : 'Ошибка ИИ при анализе блюда.';
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      resetIdleTimer();
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let sep = buffer.indexOf('\n\n');
      while (sep !== -1) {
        processBlock(buffer.slice(0, sep));
        buffer = buffer.slice(sep + 2);
        sep = buffer.indexOf('\n\n');
      }
    }
    if (buffer.trim()) processBlock(buffer);

    if (streamError) throw new Error(streamError);
    if (!completed) throw new Error('Поток ответа завершился преждевременно. Повторите попытку.');

    const done = completed as { data: RawFoodPayload; model?: string; analyzedAt?: string; durationMs?: number; route?: AiRouteMeta };
    return normalizeFoodResult(done.data, {
      model: done.model ?? 'gemini-helium',
      analyzedAt: done.analyzedAt ?? new Date().toISOString(),
      durationMs: done.durationMs ?? 0,
      routeMeta: done.route,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (abortReason === 'idle') throw new Error('Нет ответа от сервера более 35 сек. Повторите попытку.');
      if (abortReason === 'max') throw new Error('Превышен лимит ожидания (2 мин). Попробуйте ещё раз.');
      throw new Error('Анализ отменён.');
    }
    throw err instanceof Error ? err : new Error('Сетевая ошибка при анализе блюда.');
  } finally {
    if (idleTimer !== undefined) window.clearTimeout(idleTimer);
    window.clearTimeout(maxTimer);
    input.signal?.removeEventListener('abort', onUserAbort);
  }
}

/**
 * Pure client-side recalculation when user tweaks portion size, excludes components,
 * or adjusts hidden oil/sauce grams.
 */
export function recalculateAdjustedMeal(
  result: FoodScanResult,
  options: {
    portionMultiplier: number;
    oilDeltaGrams: number;
    disabledComponentIndices: ReadonlySet<number>;
  },
): {
  grams: number;
  totals: FoodScanTotals;
  components: Array<FoodScanComponent & { active: boolean; baseIndex: number }>;
  extraWaterMl: number;
  bloatRisk: EdemaRisk;
} {
  const mult = Math.max(0.1, Math.min(4, options.portionMultiplier));
  const components = result.components.map((c, idx) => {
    const active = !options.disabledComponentIndices.has(idx);
    return {
      baseIndex: idx,
      active,
      name: c.name,
      grams: Math.round(c.grams * mult),
      kcal: Math.round(c.kcal * mult),
      protein: Math.round(c.protein * mult * 10) / 10,
      fat: Math.round(c.fat * mult * 10) / 10,
      carbs: Math.round(c.carbs * mult * 10) / 10,
    };
  });

  const activeFraction = (() => {
    if (result.components.length === 0) return 1;
    const baseTotalKcal = result.components.reduce((acc, c) => acc + Math.max(1, c.kcal), 0);
    const activeKcal = result.components.reduce(
      (acc, c, idx) => (options.disabledComponentIndices.has(idx) ? acc : acc + Math.max(1, c.kcal)),
      0,
    );
    return activeKcal / Math.max(1, baseTotalKcal);
  })();

  const baseActiveGrams = result.components.length > 0
    ? components.reduce((acc, c) => (c.active ? acc + c.grams : acc), 0)
    : Math.round(result.estimatedGrams * mult);

  const oilDelta = Math.round(options.oilDeltaGrams);
  const rawKcal = result.components.length > 0
    ? components.reduce((acc, c) => (c.active ? acc + c.kcal : acc), 0)
    : Math.round(result.totals.kcal * mult);
  const rawProtein = result.components.length > 0
    ? components.reduce((acc, c) => (c.active ? acc + c.protein : acc), 0)
    : result.totals.protein * mult;
  const rawFat = result.components.length > 0
    ? components.reduce((acc, c) => (c.active ? acc + c.fat : acc), 0)
    : result.totals.fat * mult;
  const rawCarbs = result.components.length > 0
    ? components.reduce((acc, c) => (c.active ? acc + c.carbs : acc), 0)
    : result.totals.carbs * mult;

  const adjustedFat = Math.max(0, Math.round((rawFat + oilDelta) * 10) / 10);
  const fatDeltaEffective = adjustedFat - rawFat;
  const adjustedKcal = Math.max(0, Math.round(rawKcal + fatDeltaEffective * 9));
  const adjustedGrams = Math.max(0, Math.round(baseActiveGrams + fatDeltaEffective));
  const adjustedSodium = Math.max(0, Math.round(result.totals.sodiumMg * mult * activeFraction));
  const adjustedFiber = Math.max(0, Math.round(result.totals.fiber * mult * activeFraction * 10) / 10);
  const adjustedSugar = Math.max(0, Math.round(result.totals.sugar * mult * activeFraction * 10) / 10);

  const extraWaterMl = Math.min(
    1500,
    Math.round((result.netguardImpact.extraWaterMl * mult * activeFraction) / 50) * 50,
  );

  let bloatRisk = result.netguardImpact.bloatRisk;
  if (adjustedSodium >= 1500 || (rawCarbs >= 90 && adjustedSodium >= 800)) {
    bloatRisk = 'high';
  } else if (adjustedSodium <= 450 && adjustedSugar <= 12 && rawCarbs <= 40) {
    bloatRisk = 'low';
  }

  return {
    grams: adjustedGrams,
    totals: {
      kcal: adjustedKcal,
      protein: Math.round(rawProtein * 10) / 10,
      fat: adjustedFat,
      carbs: Math.round(rawCarbs * 10) / 10,
      fiber: adjustedFiber,
      sugar: adjustedSugar,
      sodiumMg: adjustedSodium,
    },
    components,
    extraWaterMl,
    bloatRisk,
  };
}
