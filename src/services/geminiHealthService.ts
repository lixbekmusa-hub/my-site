import type { FaceAngle } from '../components/health/healthPhotoDb';
import type {
  AscendProtocolStep,
  BiometricMetricId,
  BiometricMetricItem,
  BiometricMetricStatus,
  FaceAuditObservation,
  FaceAuditPlanTask,
  FaceAuditRecord,
} from '../components/health/healthStorage';

interface RawBiometricMetric {
  id?: string;
  name?: string;
  score?: number;
  status?: string;
  verdict?: string;
}

interface RawAscendStep {
  area?: string;
  action?: string;
}

interface ServerAuditPayload {
  audit?: {
    overallScore?: number;
    potentialScore?: number;
    tier?: string;
    potentialTier?: string;
    summary?: string;
    metrics?: RawBiometricMetric[];
    ascendProtocol?: RawAscendStep[];
    // Legacy fallbacks if cached/older payload
    edemaScore?: number;
    jawlineScore?: number;
    postureScore?: number;
    skinScore?: number;
    symmetryScore?: number;
    observations?: Partial<FaceAuditObservation>;
    sevenDayPlan?: Array<{
      title?: string;
      action?: string;
      category?: string;
    }>;
    photoLimitNote?: string;
  };
  model?: string;
  analyzedAt?: string;
  error?: string;
}

const VALID_METRIC_IDS = new Set<BiometricMetricId>([
  'debloat',
  'jawline',
  'eyes',
  'midface',
  'posture',
  'skin',
]);

const DEFAULT_METRIC_NAMES: Record<BiometricMetricId, string> = {
  debloat: 'Индекс отёчности (De-bloat)',
  jawline: 'Линия челюсти и скулы',
  eyes: 'Периорбитальная зона',
  midface: 'Пропорции средней трети',
  posture: 'Ось шеи и плечевой пояс',
  skin: 'Тонус кожи и текстура',
};

const VALID_CATEGORIES = new Set<FaceAuditPlanTask['category']>([
  'вода',
  'сон',
  'лимфодренаж',
  'осанка',
  'питание',
]);

function clampScore(value: unknown): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(10, Math.round(num * 10) / 10));
}

function statusForScore(score: number, raw?: string): BiometricMetricStatus {
  if (raw === 'good' || raw === 'warning' || raw === 'danger') return raw;
  if (score >= 6.8) return 'good';
  if (score >= 4.8) return 'warning';
  return 'danger';
}

function deriveTier(score: number): string {
  if (score < 4.5) return 'Sub-5';
  if (score < 5.7) return 'LTN';
  if (score < 6.7) return 'MTN';
  if (score < 7.6) return 'HTN';
  if (score < 8.5) return 'Chadlite';
  return 'Chad / Ascended';
}

function mapCategoryFromArea(area: string): FaceAuditPlanTask['category'] {
  const lower = area.toLowerCase();
  if (lower.includes('шея') || lower.includes('осанк') || lower.includes('neck') || lower.includes('posture')) return 'осанка';
  if (lower.includes('сон') || lower.includes('sleep') || lower.includes('глаз')) return 'сон';
  if (lower.includes('вод') || lower.includes('de-bloat') || lower.includes('деблоат') || lower.includes('отёк')) return 'вода';
  if (lower.includes('питан') || lower.includes('соль') || lower.includes('сахар')) return 'питание';
  return 'лимфодренаж';
}

export async function runFaceAudit(input: {
  photoId: string;
  weekKey: string;
  angle: FaceAngle;
  imageBase64: string;
  mimeType: string;
  strictness: 'strict' | 'balanced';
  saltyNight: boolean;
  signal?: AbortSignal;
}): Promise<FaceAuditRecord> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 45_000);

  const forwardAbort = () => controller.abort();
  input.signal?.addEventListener('abort', forwardAbort);

  let response: Response;
  try {
    response = await fetch('/api/health/face-audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        imageBase64: input.imageBase64,
        mimeType: input.mimeType,
        angle: input.angle,
        strictness: input.strictness,
        saltyNight: input.saltyNight,
      }),
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (timedOut) {
        throw new Error('Анализ занял больше 45 секунд и был прерван. Попробуйте фото меньшего размера или повторите позже.');
      }
      throw new Error('Сканирование отменено.');
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
    input.signal?.removeEventListener('abort', forwardAbort);
  }

  const payload = (await response.json().catch(() => ({}))) as ServerAuditPayload;
  if (!response.ok || !payload.audit) {
    if (response.status === 405) {
      throw new Error(
        'Ошибка 405: запрос POST /api/health/face-audit попал на статический хостинг без Worker-обработчика. Задеплойте проект на Cloudflare Workers с wrangler.jsonc (run_worker_first: ["/api/*"]) и добавьте GEMINI_API_KEY в Variables and secrets (Runtime).',
      );
    }
    throw new Error(
      payload.error ?? `Сервер вернул ошибку ${response.status}. Повторите попытку позже.`,
    );
  }

  const raw = payload.audit;
  const overallScore = clampScore(raw.overallScore);
  const potentialScore = raw.potentialScore !== undefined
    ? Math.max(overallScore, clampScore(raw.potentialScore))
    : Math.min(10, Math.round((overallScore + 1.4) * 10) / 10);

  // Normalize morphological metrics (6 items)
  const parsedMetrics: BiometricMetricItem[] = [];
  if (Array.isArray(raw.metrics)) {
    for (const item of raw.metrics) {
      const id = item?.id as BiometricMetricId;
      if (!VALID_METRIC_IDS.has(id)) continue;
      if (parsedMetrics.some((m) => m.id === id)) continue;
      const score = clampScore(item?.score);
      parsedMetrics.push({
        id,
        name: typeof item?.name === 'string' && item.name.trim() ? item.name.trim() : DEFAULT_METRIC_NAMES[id],
        score,
        status: statusForScore(score, item?.status),
        verdict: typeof item?.verdict === 'string' && item.verdict.trim() ? item.verdict.trim() : 'Нет данных для точной оценки.',
      });
    }
  }

  const byId = new Map(parsedMetrics.map((m) => [m.id, m]));
  const debloatScore = byId.get('debloat')?.score ?? (raw.edemaScore !== undefined ? clampScore(10 - clampScore(raw.edemaScore)) : overallScore);
  const jawlineScore = byId.get('jawline')?.score ?? clampScore(raw.jawlineScore ?? overallScore);
  const postureScore = byId.get('posture')?.score ?? clampScore(raw.postureScore ?? overallScore);
  const skinScore = byId.get('skin')?.score ?? clampScore(raw.skinScore ?? overallScore);
  const eyesScore = byId.get('eyes')?.score ?? overallScore;
  const midfaceScore = byId.get('midface')?.score ?? overallScore;
  const symmetryScore = Math.round(((eyesScore + midfaceScore) / 2) * 10) / 10;

  const ascendProtocol: AscendProtocolStep[] = Array.isArray(raw.ascendProtocol)
    ? raw.ascendProtocol
        .filter((s) => typeof s?.area === 'string' && typeof s?.action === 'string')
        .map((s) => ({
          area: s.area!.trim(),
          action: s.action!.trim(),
          done: false,
        }))
    : [];

  const legacyPlan: FaceAuditPlanTask[] = ascendProtocol.length > 0
    ? ascendProtocol.map((step) => ({
        title: step.area,
        action: step.action,
        category: mapCategoryFromArea(step.area),
        done: false,
      }))
    : Array.isArray(raw.sevenDayPlan)
      ? raw.sevenDayPlan
          .filter((item) => typeof item?.title === 'string' && typeof item?.action === 'string')
          .map((item) => {
            const cat = item.category as FaceAuditPlanTask['category'];
            return {
              title: item.title!.trim(),
              action: item.action!.trim(),
              category: VALID_CATEGORIES.has(cat) ? cat : 'лимфодренаж',
              done: false,
            };
          })
      : [];

  return {
    id: crypto.randomUUID(),
    photoId: input.photoId,
    weekKey: input.weekKey,
    angle: input.angle,
    analyzedAt: payload.analyzedAt ?? new Date().toISOString(),
    model: payload.model ?? 'gemini-helium',
    edemaScore: clampScore(10 - debloatScore),
    jawlineScore,
    postureScore,
    skinScore,
    symmetryScore,
    overallScore,
    potentialScore,
    tier: typeof raw.tier === 'string' && raw.tier.trim() ? raw.tier.trim() : deriveTier(overallScore),
    potentialTier: typeof raw.potentialTier === 'string' && raw.potentialTier.trim() ? raw.potentialTier.trim() : `${deriveTier(potentialScore)}+`,
    summary: typeof raw.summary === 'string' ? raw.summary.trim() : 'Нет текстового вердикта.',
    metrics: parsedMetrics.length > 0 ? parsedMetrics : undefined,
    ascendProtocol: ascendProtocol.length > 0 ? ascendProtocol : undefined,
    observations: {
      edema: byId.get('debloat')?.verdict ?? raw.observations?.edema ?? '—',
      jawline: byId.get('jawline')?.verdict ?? raw.observations?.jawline ?? '—',
      posture: byId.get('posture')?.verdict ?? raw.observations?.posture ?? '—',
      skinAndSymmetry: byId.get('skin')?.verdict ?? raw.observations?.skinAndSymmetry ?? '—',
    },
    sevenDayPlan: legacyPlan,
    photoLimitNote: typeof raw.photoLimitNote === 'string' ? raw.photoLimitNote.trim() : '',
  };
}

export function getNormalizedMetrics(audit: FaceAuditRecord): BiometricMetricItem[] {
  if (audit.metrics && audit.metrics.length > 0) return audit.metrics;
  const debloat = clampScore(10 - audit.edemaScore);
  const items: Array<{ id: BiometricMetricId; score: number; verdict: string }> = [
    { id: 'debloat', score: debloat, verdict: audit.observations.edema },
    { id: 'jawline', score: audit.jawlineScore, verdict: audit.observations.jawline },
    { id: 'eyes', score: audit.symmetryScore, verdict: audit.observations.skinAndSymmetry },
    { id: 'midface', score: audit.symmetryScore, verdict: 'Оценено по сохранённой симметрии прежнего аудита.' },
    { id: 'posture', score: audit.postureScore, verdict: audit.observations.posture },
    { id: 'skin', score: audit.skinScore, verdict: audit.observations.skinAndSymmetry },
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
  const tier = audit.tier ?? deriveTier(audit.overallScore);
  const potentialScore = audit.potentialScore ?? Math.min(10, Math.round((audit.overallScore + 1.2) * 10) / 10);
  const potentialTier = audit.potentialTier ?? `${deriveTier(potentialScore)}+`;
  const metrics = getNormalizedMetrics(audit);

  const lines = [
    `# Биометрический скан · ${dateLabel} (${audit.weekKey})`,
    '',
    `Ракурс: **${angleLabel}** · Модель: \`${audit.model}\``,
    `Статус: **${audit.overallScore.toFixed(1)} (${tier})** ➔ Потенциал: **${potentialScore.toFixed(1)} (${potentialTier})**`,
    '',
    `## Вердикт`,
    audit.summary,
    '',
    `## Морфологические метрики`,
    ...metrics.map((m) => `- **${m.name}**: **${m.score.toFixed(1)} / 10** [${m.status}] — ${m.verdict}`),
    '',
    `## Протокол апгрейда (Ascend Protocol)`,
    ...(audit.ascendProtocol && audit.ascendProtocol.length > 0
      ? audit.ascendProtocol.map((step) => `- [${step.done ? 'x' : ' '}] **${step.area}**: ${step.action}`)
      : audit.sevenDayPlan.map((task) => `- [${task.done ? 'x' : ' '}] **${task.title}** (${task.category}): ${task.action}`)),
  ];
  if (audit.photoLimitNote) {
    lines.push('', `> Ограничение снимка: ${audit.photoLimitNote}`);
  }
  lines.push('', 'Теги: #health #biometrics #face-audit #debloat');
  return lines.join('\n');
}
