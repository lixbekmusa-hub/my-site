import type { FaceAngle } from '../components/health/healthPhotoDb';
import type { FaceAuditObservation, FaceAuditPlanTask, FaceAuditRecord } from '../components/health/healthStorage';

interface ServerAuditPayload {
  audit?: {
    edemaScore?: number;
    jawlineScore?: number;
    postureScore?: number;
    skinScore?: number;
    symmetryScore?: number;
    overallScore?: number;
    summary?: string;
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
  const plan: FaceAuditPlanTask[] = Array.isArray(raw.sevenDayPlan)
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
    edemaScore: clampScore(raw.edemaScore),
    jawlineScore: clampScore(raw.jawlineScore),
    postureScore: clampScore(raw.postureScore),
    skinScore: clampScore(raw.skinScore),
    symmetryScore: clampScore(raw.symmetryScore),
    overallScore: clampScore(raw.overallScore),
    summary: typeof raw.summary === 'string' ? raw.summary.trim() : 'Нет текстового вердикта.',
    observations: {
      edema: typeof raw.observations?.edema === 'string' ? raw.observations.edema : '—',
      jawline: typeof raw.observations?.jawline === 'string' ? raw.observations.jawline : '—',
      posture: typeof raw.observations?.posture === 'string' ? raw.observations.posture : '—',
      skinAndSymmetry: typeof raw.observations?.skinAndSymmetry === 'string' ? raw.observations.skinAndSymmetry : '—',
    },
    sevenDayPlan: plan,
    photoLimitNote: typeof raw.photoLimitNote === 'string' ? raw.photoLimitNote.trim() : '',
  };
}

export function formatAuditMarkdown(audit: FaceAuditRecord): string {
  const angleLabel =
    audit.angle === 'left' ? 'Профиль слева' : audit.angle === 'right' ? 'Профиль справа' : 'Фас';
  const dateLabel = audit.analyzedAt.slice(0, 10);
  const lines = [
    `# AI-аудит лица · ${dateLabel} (${audit.weekKey})`,
    '',
    `Ракурс: **${angleLabel}** · Модель: \`${audit.model}\``,
    '',
    `## Оценки`,
    `- 💧 Индекс отёчности: **${audit.edemaScore.toFixed(1)} / 10** *(чем ниже, тем суше)*`,
    `- 📐 Скулы и челюсть: **${audit.jawlineScore.toFixed(1)} / 10**`,
    `- 🦒 Шея и осанка: **${audit.postureScore.toFixed(1)} / 10**`,
    `- ✨ Кожа: **${audit.skinScore.toFixed(1)} / 10**`,
    `- ⚖️ Симметрия: **${audit.symmetryScore.toFixed(1)} / 10**`,
    `- 🏆 Общий индекс: **${audit.overallScore.toFixed(1)} / 10**`,
    '',
    `## Вердикт Cyber-Oracle`,
    audit.summary,
    '',
    `## Детальный разбор`,
    `- **Отёки:** ${audit.observations.edema}`,
    `- **Челюсть и скулы:** ${audit.observations.jawline}`,
    `- **Осанка и шея:** ${audit.observations.posture}`,
    `- **Кожа и симметрия:** ${audit.observations.skinAndSymmetry}`,
    '',
    `## План жёстких правок на 7 дней`,
    ...audit.sevenDayPlan.map(
      (task) => `- [${task.done ? 'x' : ' '}] **${task.title}** (${task.category}): ${task.action}`,
    ),
  ];
  if (audit.photoLimitNote) {
    lines.push('', `> Примечание к снимку: ${audit.photoLimitNote}`);
  }
  lines.push('', 'Теги: #health #face-audit #biohacking');
  return lines.join('\n');
}
