import type { FaceAngle } from '../components/health/healthPhotoDb';
import { buildAiRouterHeaders, type AiRouteMeta } from './aiRouterClient';
import { formatBiometrics3DSummary, type Biometrics3D } from './faceBiometrics3D';
import {
  buildCalibrated3DSummary,
  capStrictConfidence,
  deriveStrictTier,
  enforceStrictPotential,
  reconcileAiOverallScore,
  strictStatusForScore,
} from './strictCalibration';
import type {
  AscendProtocolStep,
  BiometricMetricId,
  BiometricMetricItem,
  BiometricMetricStatus,
  DeepPhysiologicalAnalysis,
  DeficiencyPriority,
  DeficiencyZoneId,
  DeficiencyZoneItem,
  FaceAuditPlanTask,
  FaceAuditRecord,
  FaceCompareKeyChange,
  FaceCompareMetricDelta,
  FaceCompareRecord,
  FaceCompareVerdict,
  GroomingAdvice,
  MorphologyBreakdown,
  SystemDiagnosticItem,
} from '../components/health/healthStorage';

export interface PreflightReport {
  durationMs: number;
  width: number;
  height: number;
  kb: number;
  brightness: number; // 0..255
  contrast: number; // std dev approx
  exposureNote: string;
  healthContext7d: {
    saltyNight: boolean;
    waterTodayMl: number;
    avgSleep7d: number;
    workouts7d: number;
  };
}

export interface SseProgressEvent {
  phase: 1 | 2;
  stage: 'connecting' | 'thinking' | 'generating' | 'failover';
  elapsedMs: number;
  bytes: number;
  approxTokens: number;
  thoughtTicks?: number;
  provider?: string;
  model?: string;
  keyLabel?: string;
  maskedKey?: string;
  message?: string;
}

export class AuditPhaseError extends Error {
  phase: 1 | 2;
  status: number;
  code: string;
  retryable: boolean;

  constructor(phase: 1 | 2, status: number, code: string, message: string, retryable: boolean) {
    super(message);
    this.name = 'AuditPhaseError';
    this.phase = phase;
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

interface RawMetric {
  id?: string;
  name?: string;
  score?: number;
  status?: string;
  findings?: string;
  verdict?: string;
  physiologicalCause?: string;
}

interface RawDeficiencyZone {
  zone?: string;
  priority?: string;
  title?: string;
  reason?: string;
  mechanism?: string;
  fix?: string;
}

interface RawDefectCheckEntry {
  severity?: string;
  evidence?: string;
}

interface Phase1RawPayload {
  defectChecklist?: Record<string, RawDefectCheckEntry | undefined>;
  currentScore?: number;
  overallScore?: number;
  potentialScore?: number;
  currentTier?: string;
  tier?: string;
  potentialTier?: string;
  confidence?: number;
  focalLengthWarning?: string;
  summary?: string;
  morphologyBreakdown?: Partial<MorphologyBreakdown>;
  metrics?: RawMetric[];
  deficiencyZones?: RawDeficiencyZone[];
}

interface Phase2RawPayload {
  deepAnalysis?: Partial<DeepPhysiologicalAnalysis>;
  systemDiagnostics?: Array<{
    system?: string;
    cause?: string;
    mechanism?: string;
    fix?: string;
  }>;
  ascendPrescription?: Array<{
    target?: string;
    timeframe?: string;
    protocol?: string;
    impact?: string;
  }>;
  groomingAdvice?: Partial<GroomingAdvice>;
}

const VALID_ZONE_IDS = new Set<DeficiencyZoneId>([
  'orbital',
  'midface_edema',
  'jawline_ramus',
  'chin_projection',
  'neck_fhp',
  'skin_dermal',
  'asymmetry',
]);

const VALID_PRIORITIES = new Set<DeficiencyPriority>(['critical', 'moderate', 'minor']);

const VALID_METRIC_IDS = new Set<BiometricMetricId>([
  'debloat',
  'jawline',
  'jawline_ramus',
  'eyes',
  'orbital_vector',
  'midface',
  'posture',
  'neck_cervical',
  'skin',
  'dermal_matrix',
]);

const DEFAULT_METRIC_NAMES: Record<BiometricMetricId, string> = {
  debloat: 'Отёки и водный баланс',
  jawline: 'Контур челюсти и скулы',
  jawline_ramus: 'Костный каркас и гониальный угол',
  eyes: 'Периорбитальная зона',
  orbital_vector: 'Периорбитальная зона и кантус',
  midface: 'Симметрия и пропорции средней трети',
  posture: 'Ось шеи и трапеции',
  neck_cervical: 'Ось шеи (C1–C7) и осанка',
  skin: 'Качество кожи',
  dermal_matrix: 'Кожа и груминг',
};

const IDLE_TIMEOUT_MS = 45_000;
const MAX_TOTAL_TIMEOUT_MS = 240_000;

function clampScore(value: unknown): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(10, Math.round(num * 10) / 10));
}

function clampConfidence(value: unknown): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : 70;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function statusForScore(score: number): BiometricMetricStatus {
  return strictStatusForScore(score);
}

export function deriveTier(score: number): string {
  return deriveStrictTier(score);
}

function mapCategoryFromArea(area: string): FaceAuditPlanTask['category'] {
  const lower = area.toLowerCase();
  if (lower.includes('шея') || lower.includes('осанк') || lower.includes('posture') || lower.includes('подбород')) return 'осанка';
  if (lower.includes('сон') || lower.includes('sleep') || lower.includes('глаз')) return 'сон';
  if (lower.includes('вод') || lower.includes('деблоат') || lower.includes('отёк') || lower.includes('24–72')) return 'вода';
  if (lower.includes('питан') || lower.includes('соль') || lower.includes('натри')) return 'питание';
  return 'лимфодренаж';
}

/**
 * Phase 0 (client-side, <1s): inspects real image brightness, contrast,
 * dimensions, and pairs with 7-day health context.
 */
export async function analyzeImagePreflight(
  dataUrl: string,
  width: number,
  height: number,
  bytes: number,
  healthContext7d: PreflightReport['healthContext7d'],
): Promise<PreflightReport> {
  const started = performance.now();
  let brightness = 128;
  let contrast = 48;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode error'));
      el.src = dataUrl;
    });
    const sampleSize = 64;
    const canvas = document.createElement('canvas');
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
      const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;
      let sum = 0;
      let sumSq = 0;
      const count = sampleSize * sampleSize;
      for (let i = 0; i < data.length; i += 4) {
        const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        sum += luma;
        sumSq += luma * luma;
      }
      brightness = Math.round(sum / count);
      const variance = Math.max(0, sumSq / count - (sum / count) ** 2);
      contrast = Math.round(Math.sqrt(variance));
    }
  } catch {
    // Keep neutral baseline if canvas readback fails
  }

  const exposureNote =
    brightness < 65
      ? 'Кадр слишком тёмный (возможна потеря деталей кожи и подбородочной линии).'
      : brightness > 215
        ? 'Кадр пересвечен (контуры скул и текстура кожи могут сглаживаться).'
        : contrast < 22
          ? 'Низкий контраст изображения.'
          : 'Экспозиция и контраст в норме.';

  return {
    durationMs: Math.round(performance.now() - started),
    width,
    height,
    kb: Math.max(1, Math.round(bytes / 1024)),
    brightness,
    contrast,
    exposureNote,
    healthContext7d,
  };
}

interface SseCompleteEvent<T> {
  phase: 1 | 2;
  data: T;
  repaired?: boolean;
  model: string;
  durationMs: number;
  bytes: number;
  approxTokens: number;
  analyzedAt: string;
  route?: AiRouteMeta;
}

/**
 * Streams a single audit phase over SSE using Idle Timeout (45s without ANY chunk/keepalive)
 * plus a 240s safety ceiling. Never aborts an active stream at 110s!
 */
async function streamAuditPhase<T>(
  phase: 1 | 2,
  payload: Record<string, unknown>,
  options: {
    signal?: AbortSignal;
    onProgress?: (ev: SseProgressEvent) => void;
  },
): Promise<SseCompleteEvent<T>> {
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
  options.signal?.addEventListener('abort', onUserAbort);
  resetIdleTimer();

  try {
    const response = await fetch('/api/health/face-audit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        ...buildAiRouterHeaders(),
      },
      signal: controller.signal,
      body: JSON.stringify({ ...payload, phase }),
    });

    resetIdleTimer();

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.status === 405) {
        throw new AuditPhaseError(
          phase,
          405,
          'METHOD_NOT_ALLOWED',
          '405 Method Not Allowed: запрос попал на статический хостинг без Worker-обработчика (проверьте wrangler.jsonc run_worker_first: ["/api/*"]).',
          false,
        );
      }
      throw new AuditPhaseError(
        phase,
        response.status,
        `HTTP_${response.status}`,
        errBody.error ?? `${response.status} HTTP Error при запросе Фазы ${phase}.`,
        response.status === 429 || response.status >= 500,
      );
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('text/event-stream') || !response.body) {
      // Defensive fallback if an older proxy returns plain JSON
      const plain = (await response.json().catch(() => ({}))) as { audit?: T; model?: string; analyzedAt?: string; error?: string };
      if (!plain.audit) {
        throw new AuditPhaseError(phase, 502, 'INVALID_RESPONSE', plain.error ?? 'Сервер не вернул SSE-поток.', true);
      }
      return {
        phase,
        data: plain.audit,
        model: plain.model ?? 'gemini-helium',
        durationMs: 0,
        bytes: 0,
        approxTokens: 0,
        analyzedAt: plain.analyzedAt ?? new Date().toISOString(),
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let completed: SseCompleteEvent<T> | null = null;
    let streamError: AuditPhaseError | null = null;

    const processBlock = (block: string) => {
      const lines = block.split('\n');
      let eventName = 'message';
      const dataLines: string[] = [];

      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        if (!line || line.startsWith(':')) continue; // Keepalive comment already reset idleTimer!
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) return;

      const jsonText = dataLines.join('\n');
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(jsonText) as Record<string, unknown>;
      } catch {
        return;
      }

      if (eventName === 'status' || eventName === 'delta') {
        options.onProgress?.({
          phase,
          stage: (parsed.stage as SseProgressEvent['stage']) ?? (eventName === 'delta' ? 'generating' : 'thinking'),
          elapsedMs: typeof parsed.elapsedMs === 'number' ? parsed.elapsedMs : 0,
          bytes: typeof parsed.bytes === 'number' ? parsed.bytes : 0,
          approxTokens: typeof parsed.approxTokens === 'number' ? parsed.approxTokens : 0,
          thoughtTicks: typeof parsed.thoughtTicks === 'number' ? parsed.thoughtTicks : undefined,
          provider: typeof parsed.provider === 'string' ? parsed.provider : undefined,
          model: typeof parsed.model === 'string' ? parsed.model : undefined,
          keyLabel: typeof parsed.keyLabel === 'string' ? parsed.keyLabel : undefined,
          maskedKey: typeof parsed.maskedKey === 'string' ? parsed.maskedKey : undefined,
          message: typeof parsed.message === 'string' ? parsed.message : undefined,
        });
      } else if (eventName === 'complete') {
        completed = parsed as unknown as SseCompleteEvent<T>;
      } else if (eventName === 'error') {
        streamError = new AuditPhaseError(
          phase,
          typeof parsed.status === 'number' ? parsed.status : 502,
          typeof parsed.code === 'string' ? parsed.code : 'STREAM_ERROR',
          typeof parsed.message === 'string' ? parsed.message : `Ошибка в потоке Фазы ${phase}.`,
          Boolean(parsed.retryable),
        );
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      resetIdleTimer();
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const block = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        processBlock(block);
        sepIndex = buffer.indexOf('\n\n');
      }
    }

    if (buffer.trim()) {
      processBlock(buffer);
    }

    if (streamError) {
      throw streamError;
    }
    if (!completed) {
      throw new AuditPhaseError(
        phase,
        502,
        'STREAM_INCOMPLETE',
        `502 Stream Closed: поток Фазы ${phase} завершился без финального события.`,
        true,
      );
    }
    return completed;
  } catch (err: unknown) {
    if (err instanceof AuditPhaseError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (abortReason === 'idle') {
        throw new AuditPhaseError(
          phase,
          504,
          'IDLE_TIMEOUT',
          `504 Idle Timeout: от сервера не поступали данные или keep-alive 45 сек (Фаза ${phase}).`,
          true,
        );
      }
      if (abortReason === 'max') {
        throw new AuditPhaseError(
          phase,
          504,
          'MAX_TIMEOUT',
          `504 Max Timeout: превышен защитный лимит 4 минуты (Фаза ${phase}).`,
          true,
        );
      }
      throw new AuditPhaseError(phase, 499, 'CANCELLED', 'Сканирование отменено пользователем.', false);
    }
    const msg = err instanceof Error ? err.message : 'Сетевая ошибка';
    throw new AuditPhaseError(phase, 502, 'NETWORK_ERROR', `Сетевая ошибка в Фазе ${phase}: ${msg}`, true);
  } finally {
    if (idleTimer !== undefined) window.clearTimeout(idleTimer);
    window.clearTimeout(maxTimer);
    options.signal?.removeEventListener('abort', onUserAbort);
  }
}

export interface LabeledAuditImage {
  label: string;
  angle: FaceAngle;
  dateKey?: string;
  base64: string;
  mimeType: string;
  biometrics3D?: Biometrics3D;
}

export async function runPhase1Audit(input: {
  photoId: string;
  photoIds?: string[];
  anglesUsed?: FaceAngle[];
  sourceLabel?: string;
  weekKey: string;
  angle: FaceAngle;
  images?: LabeledAuditImage[];
  imageBase64?: string;
  mimeType?: string;
  profileImageBase64?: string;
  profileMimeType?: string;
  biometrics3D?: Biometrics3D;
  strictness: 'strict' | 'balanced';
  saltyNight: boolean;
  preflight?: PreflightReport;
  signal?: AbortSignal;
  onProgress?: (ev: SseProgressEvent) => void;
}): Promise<{ record: FaceAuditRecord; durationMs: number; bytes: number; approxTokens: number }> {
  const frontBio =
    input.images?.find((i) => i.angle === 'front' && i.biometrics3D)?.biometrics3D
    ?? input.biometrics3D;
  const calibrated3D = frontBio ? buildCalibrated3DSummary(frontBio) : undefined;

  const result = await streamAuditPhase<Phase1RawPayload>(
    1,
    {
      images: input.images,
      imageBase64: input.imageBase64,
      mimeType: input.mimeType,
      profileImageBase64: input.profileImageBase64,
      profileMimeType: input.profileMimeType,
      biometrics3D: input.biometrics3D,
      calibrated3D,
      angle: input.angle,
      strictness: input.strictness,
      saltyNight: input.saltyNight,
      preflight: input.preflight,
    },
    { signal: input.signal, onProgress: input.onProgress },
  );

  const raw = result.data;
  const parsedMetrics: BiometricMetricItem[] = [];
  if (Array.isArray(raw.metrics)) {
    for (const item of raw.metrics) {
      const id = item?.id as BiometricMetricId;
      if (!VALID_METRIC_IDS.has(id) || parsedMetrics.some((m) => m.id === id)) continue;
      const score = clampScore(item?.score);
      const findings = typeof item?.findings === 'string' && item.findings.trim() ? item.findings.trim() : undefined;
      parsedMetrics.push({
        id,
        name: typeof item?.name === 'string' && item.name.trim() ? item.name.trim() : DEFAULT_METRIC_NAMES[id],
        score,
        status: statusForScore(score),
        verdict: findings ?? (typeof item?.verdict === 'string' ? item.verdict.trim() : '—'),
        findings,
      });
    }
  }

  const parsedZones: DeficiencyZoneItem[] = [];
  if (Array.isArray(raw.deficiencyZones)) {
    for (const item of raw.deficiencyZones) {
      const zone = item?.zone as DeficiencyZoneId;
      if (!VALID_ZONE_IDS.has(zone) || parsedZones.some((z) => z.zone === zone)) continue;
      const priority: DeficiencyPriority = VALID_PRIORITIES.has(item?.priority as DeficiencyPriority)
        ? (item.priority as DeficiencyPriority)
        : 'moderate';
      parsedZones.push({
        zone,
        priority,
        title: typeof item?.title === 'string' && item.title.trim() ? item.title.trim() : zone,
        reason: typeof item?.reason === 'string' && item.reason.trim() ? item.reason.trim() : '—',
        mechanism: typeof item?.mechanism === 'string' && item.mechanism.trim() ? item.mechanism.trim() : '—',
        fix: typeof item?.fix === 'string' && item.fix.trim() ? item.fix.trim() : '—',
      });
    }
  }

  // Count distinct moderate/severe visual defects from checklist + deficiencyZones
  const defectKeys = new Set<string>();
  const CHECKLIST_TO_ZONE: Record<string, string> = {
    eyes: 'orbital',
    midface: 'midface_edema',
    jawChin: 'jawline_ramus',
    skin: 'skin_dermal',
    edemaFat: 'midface_edema',
    symmetry: 'asymmetry',
  };
  if (raw.defectChecklist && typeof raw.defectChecklist === 'object') {
    for (const [key, entry] of Object.entries(raw.defectChecklist)) {
      if (entry && (entry.severity === 'moderate' || entry.severity === 'severe')) {
        defectKeys.add(CHECKLIST_TO_ZONE[key] ?? key);
      }
    }
  }
  for (const z of parsedZones) {
    if (z.priority === 'critical' || z.priority === 'moderate') {
      defectKeys.add(z.zone === 'chin_projection' ? 'jawline_ramus' : z.zone);
    }
  }

  const byId = new Map(parsedMetrics.map((m) => [m.id, m]));
  const rawOverall = clampScore(raw.currentScore ?? raw.overallScore);
  // Enforce bottleneck / harmonic penalty + defect contradiction guard
  const overallScore = reconcileAiOverallScore(rawOverall, parsedMetrics, {
    defectCount: defectKeys.size,
  });
  const debloatMetricScore = byId.get('debloat')?.score;
  const potentialScore = enforceStrictPotential(
    overallScore,
    raw.potentialScore !== undefined ? clampScore(raw.potentialScore) : undefined,
    debloatMetricScore,
  );
  const anglesCount = Math.max(
    1,
    input.anglesUsed?.length ?? input.images?.length ?? (input.profileImageBase64 ? 2 : 1),
  );

  const debloatScore = debloatMetricScore ?? overallScore;
  const jawlineScore = (byId.get('jawline_ramus') ?? byId.get('jawline'))?.score ?? overallScore;
  const postureScore = (byId.get('neck_cervical') ?? byId.get('posture'))?.score ?? overallScore;
  const skinScore = (byId.get('dermal_matrix') ?? byId.get('skin'))?.score ?? overallScore;
  const eyesScore = (byId.get('orbital_vector') ?? byId.get('eyes'))?.score ?? overallScore;
  const midfaceScore = byId.get('midface')?.score;
  const symmetryScore = midfaceScore !== undefined ? midfaceScore : eyesScore;

  const morphologyBreakdown: MorphologyBreakdown | undefined = raw.morphologyBreakdown
    ? {
        facialThirds: raw.morphologyBreakdown.facialThirds?.trim() || '—',
        canthalTilt: raw.morphologyBreakdown.canthalTilt?.trim() || '—',
        gonialAngleEst: raw.morphologyBreakdown.gonialAngleEst?.trim() || '—',
        fwhrRatio: raw.morphologyBreakdown.fwhrRatio?.trim() || '—',
      }
    : undefined;

  const focalLengthWarning = typeof raw.focalLengthWarning === 'string' ? raw.focalLengthWarning.trim() : '';

  const record: FaceAuditRecord = {
    id: crypto.randomUUID(),
    photoId: input.photoId,
    photoIds: input.photoIds,
    anglesUsed: input.anglesUsed ?? input.images?.map((i) => i.angle),
    sourceLabel: input.sourceLabel,
    weekKey: input.weekKey,
    angle: input.angle,
    analyzedAt: result.analyzedAt,
    model: result.model,
    routeMeta: result.route,
    edemaScore: clampScore(10 - debloatScore),
    jawlineScore,
    postureScore,
    skinScore,
    symmetryScore,
    overallScore,
    potentialScore,
    confidence: capStrictConfidence(
      clampConfidence(raw.confidence),
      anglesCount,
      false,
      Boolean(input.biometrics3D?.lensDistortionFlag || input.images?.some((i) => i.biometrics3D?.lensDistortionFlag)),
    ),
    tier: deriveTier(overallScore),
    potentialTier: deriveTier(potentialScore),
    focalLengthWarning: focalLengthWarning || undefined,
    morphologyBreakdown,
    deficiencyZones: parsedZones.length > 0 ? parsedZones : undefined,
    biometrics3D: input.biometrics3D,
    usedBiometrics3D: Boolean(input.biometrics3D) || Boolean(input.images?.some((i) => i.biometrics3D)),
    phase2Status: 'pending',
    summary: typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim() : 'Биометрическая оценка Фазы 1 завершена.',
    metrics: parsedMetrics.length > 0 ? parsedMetrics : undefined,
    observations: {
      edema: byId.get('debloat')?.verdict ?? '—',
      jawline: (byId.get('jawline_ramus') ?? byId.get('jawline'))?.verdict ?? '—',
      posture: (byId.get('neck_cervical') ?? byId.get('posture'))?.verdict ?? '—',
      skinAndSymmetry: (byId.get('dermal_matrix') ?? byId.get('skin'))?.verdict ?? '—',
    },
    sevenDayPlan: [],
    photoLimitNote: focalLengthWarning,
  };

  return {
    record,
    durationMs: result.durationMs,
    bytes: result.bytes,
    approxTokens: result.approxTokens,
  };
}

export async function runPhase2Audit(input: {
  record: FaceAuditRecord;
  images?: LabeledAuditImage[];
  imageBase64?: string;
  mimeType?: string;
  profileImageBase64?: string;
  profileMimeType?: string;
  biometrics3D?: Biometrics3D;
  strictness: 'strict' | 'balanced';
  saltyNight: boolean;
  signal?: AbortSignal;
  onProgress?: (ev: SseProgressEvent) => void;
  onRetry?: (attempt: number, error: AuditPhaseError) => void;
}): Promise<{
  deepAnalysis?: DeepPhysiologicalAnalysis;
  systemDiagnostics?: SystemDiagnosticItem[];
  ascendProtocol?: AscendProtocolStep[];
  groomingAdvice?: GroomingAdvice;
  sevenDayPlan: FaceAuditPlanTask[];
  durationMs: number;
  bytes: number;
  approxTokens: number;
}> {
  const maxAttempts = 3; // initial + 2 silent retries
  let lastError: AuditPhaseError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await streamAuditPhase<Phase2RawPayload>(
        2,
        {
          images: input.images,
          imageBase64: input.imageBase64,
          mimeType: input.mimeType,
          profileImageBase64: input.profileImageBase64,
          profileMimeType: input.profileMimeType,
          biometrics3D: input.biometrics3D ?? input.record.biometrics3D,
          angle: input.record.angle,
          strictness: input.strictness,
          saltyNight: input.saltyNight,
          phase1Context: {
            currentScore: input.record.overallScore,
            potentialScore: input.record.potentialScore,
            tier: input.record.tier,
            summary: input.record.summary,
            focalLengthWarning: input.record.focalLengthWarning,
            deficiencyZones: input.record.deficiencyZones,
            metrics: input.record.metrics?.map((m) => ({
              id: m.id,
              score: m.score,
              status: m.status,
              findings: m.findings ?? m.verdict,
            })),
          },
        },
        { signal: input.signal, onProgress: input.onProgress },
      );

      const raw = result.data;
      const deepAnalysis: DeepPhysiologicalAnalysis | undefined = raw.deepAnalysis
        ? {
            boneVsFat: raw.deepAnalysis.boneVsFat?.trim() || '—',
            fluidRetentionEtiology: raw.deepAnalysis.fluidRetentionEtiology?.trim() || '—',
            postureImpact: raw.deepAnalysis.postureImpact?.trim() || '—',
          }
        : undefined;

      const systemDiagnostics: SystemDiagnosticItem[] = Array.isArray(raw.systemDiagnostics)
        ? raw.systemDiagnostics
            .filter((item) => typeof item?.system === 'string' && typeof item?.fix === 'string')
            .map((item) => ({
              system: item.system!.trim(),
              cause: item.cause?.trim() || '—',
              mechanism: item.mechanism?.trim() || '—',
              fix: item.fix!.trim(),
            }))
        : [];

      const ascendProtocol: AscendProtocolStep[] = Array.isArray(raw.ascendPrescription)
        ? raw.ascendPrescription
            .filter((s) => typeof s?.target === 'string' && typeof s?.protocol === 'string')
            .map((s) => ({
              area: s.target!.trim(),
              timeframe: typeof s.timeframe === 'string' && s.timeframe.trim() ? s.timeframe.trim() : undefined,
              action: s.protocol!.trim(),
              impact: typeof s.impact === 'string' && s.impact.trim() ? s.impact.trim() : undefined,
              done: false,
            }))
        : [];

      const groomingAdvice: GroomingAdvice | undefined = raw.groomingAdvice
        ? {
            hairstyle: raw.groomingAdvice.hairstyle?.trim() || '—',
            beard: raw.groomingAdvice.beard?.trim() || '—',
            eyebrows: raw.groomingAdvice.eyebrows?.trim() || '—',
          }
        : undefined;

      const sevenDayPlan: FaceAuditPlanTask[] = ascendProtocol.map((step) => ({
        title: step.timeframe ? `${step.area} (${step.timeframe})` : step.area,
        action: step.impact ? `${step.action} (Эффект: ${step.impact})` : step.action,
        category: mapCategoryFromArea(step.area),
        done: false,
      }));

      return {
        deepAnalysis,
        systemDiagnostics: systemDiagnostics.length > 0 ? systemDiagnostics : undefined,
        ascendProtocol: ascendProtocol.length > 0 ? ascendProtocol : undefined,
        groomingAdvice,
        sevenDayPlan,
        durationMs: result.durationMs,
        bytes: result.bytes,
        approxTokens: result.approxTokens,
      };
    } catch (err: unknown) {
      const phaseErr = err instanceof AuditPhaseError
        ? err
        : new AuditPhaseError(2, 502, 'UNKNOWN', err instanceof Error ? err.message : 'Неизвестный сбой', true);
      lastError = phaseErr;

      if (!phaseErr.retryable || attempt === maxAttempts || input.signal?.aborted) {
        throw phaseErr;
      }
      input.onRetry?.(attempt, phaseErr);
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
    }
  }

  throw lastError ?? new AuditPhaseError(2, 502, 'RETRY_EXHAUSTED', 'Фаза 2 не завершилась после повторных попыток.', false);
}

export function getNormalizedMetrics(audit: FaceAuditRecord): BiometricMetricItem[] {
  if (audit.metrics && audit.metrics.length > 0) return audit.metrics;
  const debloat = clampScore(10 - audit.edemaScore);
  const items: Array<{ id: BiometricMetricId; score: number; verdict: string }> = [
    { id: 'debloat', score: debloat, verdict: audit.observations.edema },
    { id: 'jawline_ramus', score: audit.jawlineScore, verdict: audit.observations.jawline },
    { id: 'orbital_vector', score: audit.symmetryScore, verdict: audit.observations.skinAndSymmetry },
    { id: 'midface', score: audit.symmetryScore, verdict: 'Оценено по симметрии сохранённого аудита.' },
    { id: 'neck_cervical', score: audit.postureScore, verdict: audit.observations.posture },
    { id: 'dermal_matrix', score: audit.skinScore, verdict: audit.observations.skinAndSymmetry },
  ];
  return items.map((item) => ({
    id: item.id,
    name: DEFAULT_METRIC_NAMES[item.id],
    score: clampScore(item.score),
    status: statusForScore(item.score),
    verdict: item.verdict || '—',
  }));
}

export function formatAuditMarkdown(audit: FaceAuditRecord): string {
  const angleLabel =
    audit.angle === 'left' ? 'Профиль слева' : audit.angle === 'right' ? 'Профиль справа' : 'Фас';
  const dateLabel = audit.analyzedAt.slice(0, 10);
  const tier = deriveTier(audit.overallScore);
  const potentialScore = enforceStrictPotential(audit.overallScore, audit.potentialScore);
  const potentialTier = deriveTier(potentialScore);
  const metrics = getNormalizedMetrics(audit);

  const anglesText = audit.anglesUsed && audit.anglesUsed.length > 0
    ? audit.anglesUsed.map((a) => (a === 'left' ? 'лево' : a === 'right' ? 'право' : 'фас')).join(', ')
    : angleLabel;

  const lines = [
    `# Краниофациальный аудит · ${dateLabel} (${audit.weekKey})`,
    '',
    `Источник: **${audit.sourceLabel || 'загруженный сет'}** · Ракурсы: **${anglesText}** · Модель: \`${audit.model}\`${audit.confidence !== undefined ? ` · Уверенность: **${audit.confidence}%**` : ''}`,
    `Статус: **${audit.overallScore.toFixed(1)} (${tier})** ➔ Потенциал: **${potentialScore.toFixed(1)} (${potentialTier})**`,
  ];

  if (audit.focalLengthWarning) {
    lines.push('', `> ⚠️ Помехи кадра: ${audit.focalLengthWarning}`);
  }

  lines.push('', '## Вердикт (Фаза 1)', audit.summary);

  if (audit.morphologyBreakdown) {
    lines.push(
      '',
      '## Антропометрические маркеры',
      `- **Трети лица (Tr–G–Sn–Me):** ${audit.morphologyBreakdown.facialThirds}`,
      `- **Кантус (En–Ex):** ${audit.morphologyBreakdown.canthalTilt}`,
      `- **Гониальный угол:** ${audit.morphologyBreakdown.gonialAngleEst}`,
      `- **FWHr:** ${audit.morphologyBreakdown.fwhrRatio}`,
    );
  }

  lines.push(
    '',
    '## Биометрические шкалы',
    ...metrics.map((m) => `- **${m.name}**: **${m.score.toFixed(1)} / 10** [${m.status}] — ${m.findings ?? m.verdict}`),
  );

  if (audit.deepAnalysis) {
    lines.push(
      '',
      '## Глубокий физиологический разбор (Фаза 2)',
      `- **Кость vs мягкие ткани:** ${audit.deepAnalysis.boneVsFat}`,
      `- **Этиология отёчности:** ${audit.deepAnalysis.fluidRetentionEtiology}`,
      `- **Влияние осанки (FHP):** ${audit.deepAnalysis.postureImpact}`,
    );
  }

  if (audit.systemDiagnostics && audit.systemDiagnostics.length > 0) {
    lines.push(
      '',
      '## Диагностика по 4 системам',
      ...audit.systemDiagnostics.map(
        (d) => `- **${d.system}**: *Причина:* ${d.cause} → *Механизм:* ${d.mechanism} → *Фикс:* ${d.fix}`,
      ),
    );
  }

  if (audit.biometrics3D) {
    lines.push('', '## 3D-геометрия MediaPipe (478 точек)', formatBiometrics3DSummary(audit.biometrics3D));
  }

  if (audit.deficiencyZones && audit.deficiencyZones.length > 0) {
    lines.push(
      '',
      '## Карта зон коррекции',
      ...audit.deficiencyZones.map(
        (z) => `- **[${z.priority.toUpperCase()}] ${z.title}** (\`${z.zone}\`): *Причина:* ${z.reason} → *Механизм:* ${z.mechanism} → *Фикс:* ${z.fix}`,
      ),
    );
  }

  if (audit.ascendProtocol && audit.ascendProtocol.length > 0) {
    lines.push(
      '',
      '## Протоколы исправления (Ascend Prescription)',
      ...audit.ascendProtocol.map(
        (step) => `- [${step.done ? 'x' : ' '}] **${step.area}**${step.timeframe ? ` [${step.timeframe}]` : ''}: ${step.action}${step.impact ? ` *(Эффект: ${step.impact})*` : ''}`,
      ),
    );
  }

  if (audit.groomingAdvice) {
    lines.push(
      '',
      '## Персональный груминг (под 3D-форму лица)',
      `- **Причёска:** ${audit.groomingAdvice.hairstyle}`,
      `- **Борода / щетина:** ${audit.groomingAdvice.beard}`,
      `- **Брови:** ${audit.groomingAdvice.eyebrows}`,
    );
  }

  lines.push(
    '',
    '> Оценка носит эстетический и бытовой характер и не является медицинским диагнозом.',
    '',
    'Теги: #health #craniofacial #biometrics #face-audit #debloat',
  );
  return lines.join('\n');
}

interface CompareRawPayload {
  verdict?: string;
  headline?: string;
  confidence?: number;
  shootingConditions?: {
    comparable?: boolean;
    lightingDeltaNote?: string;
    poseDeltaNote?: string;
    warning?: string;
  };
  overallScoreBefore?: number;
  overallScoreAfter?: number;
  deltaScore?: number;
  summary?: string;
  metricsDelta?: Array<{
    id?: string;
    name?: string;
    beforeScore?: number;
    afterScore?: number;
    delta?: number;
    status?: string;
    observation?: string;
  }>;
  keyChanges?: Array<{
    area?: string;
    change?: string;
    likelyCause?: string;
  }>;
  nextSteps?: string[];
}

const VALID_COMPARE_VERDICTS = new Set<FaceCompareVerdict>([
  'improved',
  'no_change',
  'regressed',
  'inconclusive',
]);

export async function runFaceCompareAudit(input: {
  beforePhotoId: string;
  afterPhotoId: string;
  beforePhotoIds?: string[];
  afterPhotoIds?: string[];
  beforeDate: string;
  afterDate: string;
  beforeDateKey?: string;
  afterDateKey?: string;
  daysBetween: number;
  angle: FaceAngle;
  beforeImages?: LabeledAuditImage[];
  afterImages?: LabeledAuditImage[];
  anglesUsed?: string[];
  missingAngles?: string[];
  beforeImageBase64?: string;
  beforeMimeType?: string;
  afterImageBase64?: string;
  afterMimeType?: string;
  beforeBiometrics3D?: Biometrics3D;
  afterBiometrics3D?: Biometrics3D;
  goalContext?: string;
  strictness: 'strict' | 'balanced';
  signal?: AbortSignal;
  onProgress?: (ev: SseProgressEvent) => void;
}): Promise<{ record: FaceCompareRecord; durationMs: number; bytes: number; approxTokens: number }> {
  const beforeFrontBio =
    input.beforeImages?.find((i) => i.angle === 'front' && i.biometrics3D)?.biometrics3D
    ?? input.beforeBiometrics3D;
  const afterFrontBio =
    input.afterImages?.find((i) => i.angle === 'front' && i.biometrics3D)?.biometrics3D
    ?? input.afterBiometrics3D;
  const beforeCalibrated3D = beforeFrontBio ? buildCalibrated3DSummary(beforeFrontBio) : undefined;
  const afterCalibrated3D = afterFrontBio ? buildCalibrated3DSummary(afterFrontBio) : undefined;

  const result = await streamAuditPhase<CompareRawPayload>(
    1,
    {
      mode: 'compare',
      angle: input.angle,
      strictness: input.strictness,
      beforeDate: input.beforeDate,
      afterDate: input.afterDate,
      daysBetween: input.daysBetween,
      beforeImages: input.beforeImages,
      afterImages: input.afterImages,
      beforeImageBase64: input.beforeImageBase64,
      beforeMimeType: input.beforeMimeType,
      afterImageBase64: input.afterImageBase64,
      afterMimeType: input.afterMimeType,
      beforeBiometrics3D: input.beforeBiometrics3D,
      afterBiometrics3D: input.afterBiometrics3D,
      beforeCalibrated3D,
      afterCalibrated3D,
      goalContext: input.goalContext,
    },
    { signal: input.signal, onProgress: input.onProgress },
  );

  const raw = result.data;
  const verdict: FaceCompareVerdict = VALID_COMPARE_VERDICTS.has(raw.verdict as FaceCompareVerdict)
    ? (raw.verdict as FaceCompareVerdict)
    : 'inconclusive';

  const metricsDelta: FaceCompareMetricDelta[] = Array.isArray(raw.metricsDelta)
    ? raw.metricsDelta
        .filter((m) => VALID_METRIC_IDS.has(m?.id as BiometricMetricId))
        .map((m) => {
          const id = m.id as BiometricMetricId;
          const b = clampScore(m.beforeScore);
          const a = clampScore(m.afterScore);
          const d = Math.round((a - b) * 10) / 10;
          const status = m.status === 'improved' || m.status === 'stable' || m.status === 'worsened'
            ? m.status
            : d > 0.15 ? 'improved' : d < -0.15 ? 'worsened' : 'stable';
          return {
            id,
            name: m.name?.trim() || DEFAULT_METRIC_NAMES[id],
            beforeScore: b,
            afterScore: a,
            delta: d,
            status,
            observation: m.observation?.trim() || '—',
          };
        })
    : [];

  const beforeScore = reconcileAiOverallScore(
    clampScore(raw.overallScoreBefore),
    metricsDelta.map((m) => ({ id: m.id, score: m.beforeScore })),
  );
  const afterScore = reconcileAiOverallScore(
    clampScore(raw.overallScoreAfter),
    metricsDelta.map((m) => ({ id: m.id, score: m.afterScore })),
  );
  const deltaScore = Math.round((afterScore - beforeScore) * 10) / 10;

  const keyChanges: FaceCompareKeyChange[] = Array.isArray(raw.keyChanges)
    ? raw.keyChanges
        .filter((k) => typeof k?.area === 'string' && typeof k?.change === 'string')
        .map((k) => ({
          area: k.area!.trim(),
          change: k.change!.trim(),
          likelyCause: k.likelyCause?.trim() || '—',
        }))
    : [];

  const nextSteps = Array.isArray(raw.nextSteps)
    ? raw.nextSteps.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())).map((s) => s.trim())
    : [];

  const anglesCount = (input.beforeImages?.length ?? (input.beforeImageBase64 ? 1 : 0))
    + (input.afterImages?.length ?? (input.afterImageBase64 ? 1 : 0));

  const record: FaceCompareRecord = {
    id: crypto.randomUUID(),
    beforePhotoId: input.beforePhotoId,
    afterPhotoId: input.afterPhotoId,
    beforePhotoIds: input.beforePhotoIds,
    afterPhotoIds: input.afterPhotoIds,
    beforeDate: input.beforeDate,
    afterDate: input.afterDate,
    beforeDateKey: input.beforeDateKey ?? input.beforeDate,
    afterDateKey: input.afterDateKey ?? input.afterDate,
    daysBetween: input.daysBetween,
    angle: input.angle,
    anglesCount,
    anglesUsed: input.anglesUsed,
    missingAngles: input.missingAngles,
    analyzedAt: result.analyzedAt,
    model: result.model,
    verdict,
    headline: raw.headline?.trim() || 'Сверение ДО/ПОСЛЕ завершено.',
    confidence: capStrictConfidence(
      clampConfidence(raw.confidence),
      anglesCount,
      true,
      Boolean(
        input.beforeBiometrics3D?.lensDistortionFlag
        || input.afterBiometrics3D?.lensDistortionFlag
        || input.beforeImages?.some((i) => i.biometrics3D?.lensDistortionFlag)
        || input.afterImages?.some((i) => i.biometrics3D?.lensDistortionFlag),
      ),
    ),
    shootingConditions: {
      comparable: raw.shootingConditions?.comparable !== false,
      lightingDeltaNote: raw.shootingConditions?.lightingDeltaNote?.trim() || '—',
      poseDeltaNote: raw.shootingConditions?.poseDeltaNote?.trim() || '—',
      warning: raw.shootingConditions?.warning?.trim() || '',
    },
    overallScoreBefore: beforeScore,
    overallScoreAfter: afterScore,
    deltaScore,
    summary: raw.summary?.trim() || '—',
    metricsDelta,
    keyChanges,
    nextSteps,
  };

  return {
    record,
    durationMs: result.durationMs,
    bytes: result.bytes,
    approxTokens: result.approxTokens,
  };
}

export function formatCompareMarkdown(comp: FaceCompareRecord): string {
  const verdictLabel =
    comp.verdict === 'improved'
      ? 'Есть реальный прогресс'
      : comp.verdict === 'regressed'
        ? 'Заметен откат'
        : comp.verdict === 'no_change'
          ? 'Без существенных изменений'
          : 'Недостаточно сопоставимо';

  const countLabel = comp.anglesCount ? `${comp.anglesCount}/6 фото` : 'сравнение';
  const lines = [
    `# Сверение ДО vs ПОСЛЕ (${countLabel}) · ${comp.beforeDate} → ${comp.afterDate} (${comp.daysBetween} дн.)`,
    '',
    `Итог: **${verdictLabel}** · Балл: **${comp.overallScoreBefore.toFixed(1)} → ${comp.overallScoreAfter.toFixed(1)} (${comp.deltaScore >= 0 ? '+' : ''}${comp.deltaScore.toFixed(1)})** · Уверенность: **${comp.confidence}%**`,
    '',
    `> ${comp.headline}`,
    '',
    comp.summary,
  ];

  if (comp.shootingConditions.warning) {
    lines.push('', `> ⚠️ Условия съёмки: ${comp.shootingConditions.warning}`);
  }

  if (comp.metricsDelta.length > 0) {
    lines.push(
      '',
      '## Дельта по шкалам',
      ...comp.metricsDelta.map(
        (m) => `- **${m.name}**: ${m.beforeScore.toFixed(1)} → ${m.afterScore.toFixed(1)} (${m.delta >= 0 ? '+' : ''}${m.delta.toFixed(1)}) — ${m.observation}`,
      ),
    );
  }

  if (comp.keyChanges.length > 0) {
    lines.push(
      '',
      '## Ключевые изменения',
      ...comp.keyChanges.map((k) => `- **${k.area}**: ${k.change} *(Причина: ${k.likelyCause})*`),
    );
  }

  if (comp.nextSteps.length > 0) {
    lines.push('', '## Следующие шаги', ...comp.nextSteps.map((s) => `- ${s}`));
  }

  lines.push('', '> Оценка носит эстетический и бытовой характер и не является медицинским диагнозом.');
  return lines.join('\n');
}
