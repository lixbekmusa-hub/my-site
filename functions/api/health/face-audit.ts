/**
 * Cloudflare Worker / Pages Function: POST /api/health/face-audit
 * Supports 2-phase Deep Biometric Audit over SSE streaming with 4s keep-alive heartbeats
 * to prevent Cloudflare 524 / idle timeouts during deep model reasoning.
 */
import {
  getPoolNextCooldownInfo,
  maskApiKey,
  resolveKeyPool,
  selectCandidates,
  type AiRouterEnv,
} from '../_shared/aiRouter.ts';
import {
  AdapterHttpError,
  streamTextWithRouter,
} from '../_shared/aiAdapters.ts';
import type { AiProviderId } from '../_shared/aiTypes.ts';
import {
  COMPARE_SCHEMA,
  COMPARE_SYSTEM_INSTRUCTION,
  DEEP_AUDIT_MODEL,
  PHASE1_SCHEMA,
  PHASE1_SYSTEM_INSTRUCTION,
  PHASE2_SCHEMA,
  PHASE2_SYSTEM_INSTRUCTION,
  enforceServerCompareCalibration,
  enforceServerPhase1Calibration,
  repairAndParseJson,
} from './auditSchemas.ts';

interface PagesContext {
  request: Request;
  env: AiRouterEnv;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const HEARTBEAT_MS = 4000;

interface LabeledImageInput {
  label?: unknown;
  angle?: unknown;
  dateKey?: unknown;
  base64?: unknown;
  mimeType?: unknown;
  biometrics3D?: unknown;
}

interface NormalizedLabeledImage {
  label: string;
  angle: 'front' | 'left' | 'right';
  dateKey?: string;
  base64: string;
  mimeType: string;
  biometrics3D?: Record<string, unknown>;
}

interface AuditBody {
  mode?: unknown;
  phase?: unknown;
  images?: unknown;
  imageBase64?: unknown;
  mimeType?: unknown;
  profileImageBase64?: unknown;
  profileMimeType?: unknown;
  beforeImages?: unknown;
  afterImages?: unknown;
  beforeImageBase64?: unknown;
  beforeMimeType?: unknown;
  afterImageBase64?: unknown;
  afterMimeType?: unknown;
  beforeBiometrics3D?: unknown;
  afterBiometrics3D?: unknown;
  beforeDate?: unknown;
  afterDate?: unknown;
  daysBetween?: unknown;
  goalContext?: unknown;
  angle?: unknown;
  strictness?: unknown;
  saltyNight?: unknown;
  preflight?: unknown;
  biometrics3D?: unknown;
  calibrated3D?: unknown;
  beforeCalibrated3D?: unknown;
  afterCalibrated3D?: unknown;
  phase1Context?: unknown;
}

const HEALTH_ALLOWED_PROVIDERS: AiProviderId[] = ['gemini'];

const ANGLE_RU: Record<'front' | 'left' | 'right', string> = {
  front: 'Front / фас',
  left: 'Left 3/4 / угол слева',
  right: 'Right 3/4 / угол справа',
};

const MAX_SINGLE_IMAGE_B64 = 5_500_000;
const MAX_TOTAL_IMAGES_B64 = 12_000_000;

function normalizeAngle(raw: unknown): 'front' | 'left' | 'right' {
  return raw === 'left' || raw === 'right' ? raw : 'front';
}

function parseLabeledImages(
  raw: unknown,
  defaultPrefix: '' | 'BEFORE_' | 'AFTER_',
  maxCount: number,
): { ok: true; items: NormalizedLabeledImage[] } | { ok: false; error: string; status: number } {
  if (!Array.isArray(raw)) return { ok: true, items: [] };
  const items: NormalizedLabeledImage[] = [];
  for (const entry of raw.slice(0, maxCount)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as LabeledImageInput;
    const base64 = typeof obj.base64 === 'string' ? obj.base64.trim() : '';
    const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : '';
    if (!base64) continue;
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return { ok: false, error: 'Поддерживаются только изображения JPEG, PNG или WebP.', status: 400 };
    }
    if (base64.length > MAX_SINGLE_IMAGE_B64) {
      return { ok: false, error: 'Один из снимков слишком большой после сжатия.', status: 413 };
    }
    const angle = normalizeAngle(obj.angle);
    const labelRaw = typeof obj.label === 'string' && obj.label.trim()
      ? obj.label.trim().toUpperCase()
      : `${defaultPrefix}${angle.toUpperCase()}`;
    const dateKey = typeof obj.dateKey === 'string' && obj.dateKey.trim() ? obj.dateKey.trim() : undefined;
    const biometrics3D = obj.biometrics3D && typeof obj.biometrics3D === 'object'
      ? (obj.biometrics3D as Record<string, unknown>)
      : undefined;
    items.push({ label: labelRaw, angle, dateKey, base64, mimeType, biometrics3D });
  }
  return { ok: true, items };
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

const STRIPPED_BIO_KEYS = new Set([
  'dermalPixelScore',
  'orbitalPixelScore',
  'lightingScore',
  'contrastScore',
  'dermalIssuesRu',
  'orbitalIssuesRu',
]);

function sanitizeBioForAi(bio: unknown): Record<string, unknown> | undefined {
  if (!bio || typeof bio !== 'object') return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(bio as Record<string, unknown>)) {
    if (STRIPPED_BIO_KEYS.has(k)) continue;
    out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function buildPhasePrompt(
  body: AuditBody,
  phase: 1 | 2,
  images: NormalizedLabeledImage[],
): string {
  const angleLabels = images.map((img) => `${img.label} (${ANGLE_RU[img.angle]})`).join(', ');
  const presentAngles = new Set(images.map((i) => i.angle));
  const missingAngles = (['front', 'left', 'right'] as const).filter((a) => !presentAngles.has(a));
  const modeText = body.strictness === 'balanced'
    ? 'Режим: сбалансированный экспертный разбор.'
    : 'Режим: строгий честный аудит без лести.';
  const saltContext = body.saltyNight
    ? 'Пользователь отметил солёный приём пищи на ночь — обязательно учти это в оценке отёчности.'
    : 'Флаг «солёное на ночь» не отмечен.';

  const bioByAngle: Record<string, unknown> = {};
  for (const img of images) {
    const clean = sanitizeBioForAi(img.biometrics3D);
    if (clean) bioByAngle[img.label] = clean;
  }
  const hasPerAngleBio = Object.keys(bioByAngle).length > 0;
  const fallbackBio = sanitizeBioForAi(body.biometrics3D);
  const calText = body.calibrated3D && typeof body.calibrated3D === 'object'
    ? `ОТКАЛИБРОВАННЫЕ 3D-МЕТРИКИ (единая шкала с Hyprgromia; на осях с confidence ≥70% держись в пределах ±0.4–0.6, оси unreliable/низкий confidence перепроверяй глазами по фото): ${JSON.stringify(body.calibrated3D)}`
    : '';
  const bio3dText = hasPerAngleBio
    ? `Сырые геометрические углы/отношения по ракурсам (только справочно): ${JSON.stringify(bioByAngle)}`
    : fallbackBio
      ? `Сырые геометрические углы/отношения (только справочно): ${JSON.stringify(fallbackBio)}`
      : '';
  const combined3dText = [calText, bio3dText].filter(Boolean).join('\n');

  const coverageText = missingAngles.length > 0
    ? `Внимание: отсутствуют ракурсы: ${missingAngles.map((a) => ANGLE_RU[a]).join(', ')} — учти это в confidence и focalLengthWarning.`
    : 'Передан полный 3-ракурсный сет (фас, лево, право).';

  if (phase === 1) {
    const preflightText = body.preflight && typeof body.preflight === 'object'
      ? `Данные Фазы 0 (качество кадра и логи за 7 дней): ${JSON.stringify(body.preflight)}`
      : '';
    return [
      `Переданные ракурсы (${images.length}/3): ${angleLabels}.`,
      coverageText,
      modeText,
      saltContext,
      combined3dText,
      preflightText,
      'Выполни Фазу 1: строгую биометрическую оценку по 6 шкалам, антропометрическим маркерам и deficiencyZones с опорой на все переданные ракурсы.',
    ].filter(Boolean).join('\n');
  }

  const p1Text = body.phase1Context && typeof body.phase1Context === 'object'
    ? `Готовые результаты Фазы 1: ${JSON.stringify(body.phase1Context)}`
    : 'Результаты Фазы 1 не переданы — оцени проблемные зоны по фото.';
  return [
    `Переданные ракурсы (${images.length}/3): ${angleLabels}.`,
    coverageText,
    modeText,
    saltContext,
    combined3dText,
    p1Text,
    'Выполни Фазу 2: глубокий физиологический разбор по 4 системам, 4 протокола коррекции со сроками и groomingAdvice с учётом всех 3 ракурсов.',
  ].filter(Boolean).join('\n');
}

function buildComparePrompt(
  body: AuditBody,
  beforeItems: NormalizedLabeledImage[],
  afterItems: NormalizedLabeledImage[],
): string {
  const beforeDate = typeof body.beforeDate === 'string' ? body.beforeDate : 'не указана';
  const afterDate = typeof body.afterDate === 'string' ? body.afterDate : 'не указана';
  const days = typeof body.daysBetween === 'number' && Number.isFinite(body.daysBetween) ? Math.max(0, Math.round(body.daysBetween)) : null;

  const beforeBioByAngle: Record<string, unknown> = {};
  for (const item of beforeItems) {
    const clean = sanitizeBioForAi(item.biometrics3D);
    if (clean) beforeBioByAngle[item.label] = clean;
  }
  const afterBioByAngle: Record<string, unknown> = {};
  for (const item of afterItems) {
    const clean = sanitizeBioForAi(item.biometrics3D);
    if (clean) afterBioByAngle[item.label] = clean;
  }

  const fallbackBeforeBio = sanitizeBioForAi(body.beforeBiometrics3D);
  const fallbackAfterBio = sanitizeBioForAi(body.afterBiometrics3D);
  const beforeCal = body.beforeCalibrated3D && typeof body.beforeCalibrated3D === 'object'
    ? `ОТКАЛИБРОВАННЫЕ 3D-МЕТРИКИ ДО: ${JSON.stringify(body.beforeCalibrated3D)}`
    : '';
  const afterCal = body.afterCalibrated3D && typeof body.afterCalibrated3D === 'object'
    ? `ОТКАЛИБРОВАННЫЕ 3D-МЕТРИКИ ПОСЛЕ: ${JSON.stringify(body.afterCalibrated3D)}`
    : '';
  const beforeBio = [
    beforeCal,
    Object.keys(beforeBioByAngle).length > 0
      ? `Сырые углы/отношения ДО (справочно): ${JSON.stringify(beforeBioByAngle)}`
      : fallbackBeforeBio
        ? `Сырые углы/отношения ДО (справочно): ${JSON.stringify(fallbackBeforeBio)}`
        : 'Данные датчика ДЕНЬ ДО: отсутствуют.',
  ].filter(Boolean).join('\n');
  const afterBio = [
    afterCal,
    Object.keys(afterBioByAngle).length > 0
      ? `Сырые углы/отношения ПОСЛЕ (справочно): ${JSON.stringify(afterBioByAngle)}`
      : fallbackAfterBio
        ? `Сырые углы/отношения ПОСЛЕ (справочно): ${JSON.stringify(fallbackAfterBio)}`
        : 'Данные датчика ДЕНЬ ПОСЛЕ: отсутствуют.',
  ].filter(Boolean).join('\n');

  const beforeSet = new Set(beforeItems.map((i) => i.angle));
  const afterSet = new Set(afterItems.map((i) => i.angle));
  const missing: string[] = [];
  for (const ang of ['front', 'left', 'right'] as const) {
    if (!beforeSet.has(ang)) missing.push(`ДО:${ANGLE_RU[ang]}`);
    if (!afterSet.has(ang)) missing.push(`ПОСЛЕ:${ANGLE_RU[ang]}`);
  }

  const goal = typeof body.goalContext === 'string' && body.goalContext.trim()
    ? `Контекст/цель: ${body.goalContext.trim()}`
    : '';
  const modeText = body.strictness === 'balanced'
    ? 'Режим: сбалансированное экспертное сверение.'
    : 'Режим: строгая честная верификация без лести.';

  return [
    `Задача: сравнить День ДО (${beforeDate}, фото: ${beforeItems.map((i) => i.label).join(', ')}) и День ПОСЛЕ (${afterDate}, фото: ${afterItems.map((i) => i.label).join(', ')}).`,
    `Всего изображений: ${beforeItems.length + afterItems.length}/6.`,
    missing.length > 0
      ? `Отсутствующие ракурсы: ${missing.join(', ')} — обязательно упомяни в shootingConditions.warning и учти в confidence.`
      : 'Полный комплект: 6 фото (2 дня × 3 ракурса: фас, лево, право).',
    days !== null ? `Интервал между днями: ${days} дн.` : '',
    modeText,
    goal,
    beforeBio,
    afterBio,
    'Сопоставь все доступные пары ракурсов (фас, левый и правый угол). Отделяй реальный прогресс (отёчность, линия челюсти, овал, асимметрия, качество кожи, осанка шеи) от света и позы.',
  ].filter(Boolean).join('\n');
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const pool = resolveKeyPool(context.env, context.request);
  const candidates = selectCandidates(pool, {
    capabilities: ['vision'],
    allowedProviders: HEALTH_ALLOWED_PROVIDERS,
    strictProvider: true,
  });
  if (candidates.length === 0) {
    const cd = getPoolNextCooldownInfo(pool, ['vision'], HEALTH_ALLOWED_PROVIDERS);
    if (cd.coolingCount > 0 && cd.retryAfterSec !== null && !cd.allDailyExhausted) {
      // Allow short Gemini RPM cooldown wait inside the SSE stream below (up to 40s) with 4s keepalive.
      if (cd.retryAfterSec > 40) {
        return jsonResponse(
          {
            error: `Все ключи Google Gemini временно в RPM-паузе. Повторите через ${cd.retryAfterSec} сек (подмена сторонним провайдером для сканера лица отключена).`,
            retryAfterSec: cd.retryAfterSec,
          },
          429,
        );
      }
    } else if (cd.allDailyExhausted) {
      return jsonResponse(
        {
          error: 'Дневная квота исчерпана на всех активных ключах Google Gemini. Добавьте резервный AIza-ключ в «Настройки → Провайдеры ИИ» (подмена сторонним провайдером для сканера лица запрещена).',
        },
        429,
      );
    } else {
      return jsonResponse(
        { error: 'Нет доступных ключей Google Gemini (GEMINI_API_KEYS / AIza...). Для 3D-сканера и аудита лица разрешён строго Google Gemini.' },
        503,
      );
    }
  }

  let body: AuditBody;
  try {
    body = (await context.request.json()) as AuditBody;
  } catch {
    return jsonResponse({ error: 'Некорректное тело запроса JSON.' }, 400);
  }

  const isCompare = body.mode === 'compare';
  const phase: 1 | 2 = body.phase === 2 ? 2 : 1;

  let inputBlocks: Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }>;
  let systemInstruction: string;
  let schema: Record<string, unknown>;
  let maxOutputTokens: number;
  let thinkingLevel: 'low' | 'medium';

  if (isCompare) {
    let beforeItems: NormalizedLabeledImage[] = [];
    let afterItems: NormalizedLabeledImage[] = [];

    if (Array.isArray(body.beforeImages) || Array.isArray(body.afterImages)) {
      const parsedBefore = parseLabeledImages(body.beforeImages, 'BEFORE_', 3);
      if (!parsedBefore.ok) return jsonResponse({ error: parsedBefore.error }, parsedBefore.status);
      const parsedAfter = parseLabeledImages(body.afterImages, 'AFTER_', 3);
      if (!parsedAfter.ok) return jsonResponse({ error: parsedAfter.error }, parsedAfter.status);
      beforeItems = parsedBefore.items;
      afterItems = parsedAfter.items;
    } else {
      // Legacy 2-photo fallback
      const beforeB64 = typeof body.beforeImageBase64 === 'string' ? body.beforeImageBase64.trim() : '';
      const beforeMime = typeof body.beforeMimeType === 'string' ? body.beforeMimeType.trim().toLowerCase() : '';
      const afterB64 = typeof body.afterImageBase64 === 'string' ? body.afterImageBase64.trim() : '';
      const afterMime = typeof body.afterMimeType === 'string' ? body.afterMimeType.trim().toLowerCase() : '';
      if (!ALLOWED_MIME_TYPES.has(beforeMime) || !ALLOWED_MIME_TYPES.has(afterMime)) {
        return jsonResponse({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' }, 400);
      }
      if (beforeB64.length > MAX_SINGLE_IMAGE_B64 || afterB64.length > MAX_SINGLE_IMAGE_B64) {
        return jsonResponse({ error: 'Один из снимков слишком большой (лимит ~4 МБ после сжатия).' }, 413);
      }
      const legAngle = normalizeAngle(body.angle);
      if (beforeB64) {
        beforeItems.push({
          label: `BEFORE_${legAngle.toUpperCase()}`,
          angle: legAngle,
          base64: beforeB64,
          mimeType: beforeMime,
          biometrics3D: body.beforeBiometrics3D && typeof body.beforeBiometrics3D === 'object' ? (body.beforeBiometrics3D as Record<string, unknown>) : undefined,
        });
      }
      if (afterB64) {
        afterItems.push({
          label: `AFTER_${legAngle.toUpperCase()}`,
          angle: legAngle,
          base64: afterB64,
          mimeType: afterMime,
          biometrics3D: body.afterBiometrics3D && typeof body.afterBiometrics3D === 'object' ? (body.afterBiometrics3D as Record<string, unknown>) : undefined,
        });
      }
    }

    if (beforeItems.length === 0 || afterItems.length === 0) {
      return jsonResponse({ error: 'Для сверения нужен минимум 1 снимок в Дне ДО и минимум 1 снимок в Дне ПОСЛЕ.' }, 400);
    }

    const totalLen = [...beforeItems, ...afterItems].reduce((sum, item) => sum + item.base64.length, 0);
    if (totalLen > MAX_TOTAL_IMAGES_B64) {
      return jsonResponse({ error: 'Суммарный размер набора фото слишком велик. Уменьшите разрешение снимков.' }, 413);
    }

    systemInstruction = COMPARE_SYSTEM_INSTRUCTION;
    schema = COMPARE_SCHEMA as unknown as Record<string, unknown>;
    maxOutputTokens = 3200;
    const allHaveBio = [...beforeItems, ...afterItems].every((i) => Boolean(i.biometrics3D));
    thinkingLevel = allHaveBio && beforeItems.length + afterItems.length <= 2 ? 'low' : 'medium';

    inputBlocks = [];
    for (const item of beforeItems) {
      inputBlocks.push({
        type: 'text',
        text: `${item.label}${item.dateKey ? ` (${item.dateKey}` : ' ('}, ${ANGLE_RU[item.angle]}):`,
      });
      inputBlocks.push({ type: 'image', mime_type: item.mimeType, data: item.base64 });
    }
    for (const item of afterItems) {
      inputBlocks.push({
        type: 'text',
        text: `${item.label}${item.dateKey ? ` (${item.dateKey}` : ' ('}, ${ANGLE_RU[item.angle]}):`,
      });
      inputBlocks.push({ type: 'image', mime_type: item.mimeType, data: item.base64 });
    }
    inputBlocks.push({ type: 'text', text: buildComparePrompt(body, beforeItems, afterItems) });
  } else {
    let items: NormalizedLabeledImage[] = [];

    if (Array.isArray(body.images)) {
      const parsed = parseLabeledImages(body.images, '', 3);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
      items = parsed.items;
    } else {
      // Legacy 1–2 photo fallback
      const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      if (!imageBase64) {
        return jsonResponse({ error: 'Фото не передано. Выберите снимок или загрузите ракурсы.' }, 400);
      }
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        return jsonResponse({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' }, 400);
      }
      if (imageBase64.length > MAX_SINGLE_IMAGE_B64) {
        return jsonResponse({ error: 'Фото слишком большое после сжатия.' }, 413);
      }
      const primaryAngle = normalizeAngle(body.angle);
      items.push({
        label: primaryAngle.toUpperCase(),
        angle: primaryAngle,
        base64: imageBase64,
        mimeType,
        biometrics3D: body.biometrics3D && typeof body.biometrics3D === 'object' ? (body.biometrics3D as Record<string, unknown>) : undefined,
      });
      const profileBase64 = typeof body.profileImageBase64 === 'string' ? body.profileImageBase64.trim() : '';
      const profileMime = typeof body.profileMimeType === 'string' ? body.profileMimeType.trim().toLowerCase() : 'image/jpeg';
      if (profileBase64 && ALLOWED_MIME_TYPES.has(profileMime) && profileBase64.length <= 4_500_000) {
        items.push({
          label: 'PROFILE',
          angle: primaryAngle === 'left' ? 'right' : 'left',
          base64: profileBase64,
          mimeType: profileMime,
        });
      }
    }

    if (items.length === 0) {
      return jsonResponse({ error: 'Передайте хотя бы один ракурс лица для Cyber-Oracle.' }, 400);
    }

    const totalLen = items.reduce((sum, item) => sum + item.base64.length, 0);
    if (totalLen > MAX_TOTAL_IMAGES_B64) {
      return jsonResponse({ error: 'Суммарный размер набора фото слишком велик.' }, 413);
    }

    systemInstruction = phase === 1 ? PHASE1_SYSTEM_INSTRUCTION : PHASE2_SYSTEM_INSTRUCTION;
    schema = (phase === 1 ? PHASE1_SCHEMA : PHASE2_SCHEMA) as unknown as Record<string, unknown>;
    maxOutputTokens = phase === 1 ? 2600 : 3200;
    const hasBio3D = items.some((i) => Boolean(i.biometrics3D)) || Boolean(body.biometrics3D && typeof body.biometrics3D === 'object');
    thinkingLevel = phase === 1 && hasBio3D && items.length <= 1 ? 'low' : 'medium';

    inputBlocks = [];
    for (const item of items) {
      inputBlocks.push({
        type: 'text',
        text: `${item.label} (${ANGLE_RU[item.angle]}):`,
      });
      inputBlocks.push({ type: 'image', mime_type: item.mimeType, data: item.base64 });
    }
    inputBlocks.push({ type: 'text', text: buildPhasePrompt(body, phase, items) });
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
      let activeModel = candidates[0]?.model ?? DEEP_AUDIT_MODEL;
      let activeProvider: AiProviderId = candidates[0]?.provider ?? 'gemini';
      let activeKeyLabel = candidates[0]?.label ?? '';
      let activeMaskedKey = candidates[0] ? maskApiKey(candidates[0].apiKey) : '';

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

      // Emit initial status immediately so client & Cloudflare see active stream
      safeEnqueue(formatSse('status', {
        phase,
        stage: 'connecting',
        elapsedMs: 0,
        bytes: 0,
        approxTokens: 0,
        provider: activeProvider,
        model: activeModel,
        keyLabel: activeKeyLabel || undefined,
        maskedKey: activeMaskedKey || undefined,
      }));

      heartbeat = setInterval(() => {
        safeEnqueue(': keepalive\n\n');
        safeEnqueue(formatSse('status', {
          phase,
          stage: accumulated.length > 0 ? 'generating' : 'thinking',
          elapsedMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
          thoughtTicks,
          provider: activeProvider,
          model: activeModel,
          keyLabel: activeKeyLabel || undefined,
          maskedKey: activeMaskedKey || undefined,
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
            capabilities: ['vision'],
            allowedProviders: HEALTH_ALLOWED_PROVIDERS,
            strictProvider: true,
            maxCooldownWaitSec: 40,
            ttfbTimeoutMs: 18_000,
          },
          (event) => {
            if (cancelled) return;
            if (event.type === 'status') {
              if (event.attempt) {
                activeProvider = event.attempt.provider;
                activeModel = event.attempt.model;
                activeKeyLabel = event.attempt.keyLabel;
                activeMaskedKey = event.attempt.maskedKey;
              }
              safeEnqueue(formatSse('status', {
                phase,
                stage: accumulated.length > 0 ? 'generating' : 'connecting',
                elapsedMs: Date.now() - startedAt,
                bytes: accumulated.length,
                approxTokens: Math.ceil(accumulated.length / 4),
                provider: activeProvider,
                model: activeModel,
                keyLabel: activeKeyLabel || undefined,
                maskedKey: activeMaskedKey || undefined,
                message: event.message,
              }));
              return;
            }
            if (event.type === 'failover' && event.failover) {
              activeModel = event.failover.toModel;
              activeProvider = event.failover.toProvider;
              activeKeyLabel = event.failover.toKeyLabel;
              if (event.attempt?.maskedKey) activeMaskedKey = event.attempt.maskedKey;
              safeEnqueue(formatSse('status', {
                phase,
                stage: 'failover',
                elapsedMs: Date.now() - startedAt,
                provider: activeProvider,
                model: activeModel,
                keyLabel: activeKeyLabel || undefined,
                maskedKey: activeMaskedKey || undefined,
                failover: event.failover,
                message: `↻ Gemini Key Failover: ${event.failover.fromKeyLabel} → ${event.failover.toKeyLabel} (${event.failover.reason})`,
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
                  phase,
                  stage: 'generating',
                  elapsedMs: now - startedAt,
                  bytes: accumulated.length,
                  approxTokens: Math.ceil(accumulated.length / 4),
                  provider: activeProvider,
                  model: activeModel,
                  keyLabel: activeKeyLabel || undefined,
                  maskedKey: activeMaskedKey || undefined,
                }));
              }
            }
          },
        );

        if (cancelled) return;
        const parsed = repairAndParseJson(result.text);
        if (!parsed.ok) {
          safeEnqueue(formatSse('error', {
            phase,
            status: 502,
            code: 'JSON_PARSE_ERROR',
            message: `Ошибка структуры JSON в Фазе ${phase}: ${parsed.error}`,
            retryable: true,
            route: result.meta,
          }));
          closeStream();
          return;
        }

        let calibratedData: unknown = parsed.value;
        if (isCompare) {
          calibratedData = enforceServerCompareCalibration(parsed.value);
        } else if (phase === 1) {
          calibratedData = enforceServerPhase1Calibration(parsed.value);
        }

        safeEnqueue(formatSse('complete', {
          phase,
          data: calibratedData,
          repaired: parsed.repaired,
          model: result.meta.model,
          provider: result.meta.provider,
          route: result.meta,
          durationMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
          analyzedAt: new Date().toISOString(),
        }));
      } catch (err: unknown) {
        const status = err instanceof AdapterHttpError && err.status ? err.status : 502;
        const retryAfterSec = err instanceof AdapterHttpError ? err.retryAfterSec : null;
        const message = err instanceof Error ? err.message : 'Ошибка анализа лица.';
        safeEnqueue(formatSse('error', {
          phase,
          status,
          code: status === 429 ? 'RATE_LIMIT' : status === 401 ? 'AUTH_ERROR' : 'UPSTREAM_ERROR',
          message,
          provider: activeProvider,
          model: activeModel,
          keyLabel: activeKeyLabel || undefined,
          retryAfterSec,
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
