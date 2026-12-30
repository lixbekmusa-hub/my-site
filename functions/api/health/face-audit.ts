/**
 * Cloudflare Worker / Pages Function: POST /api/health/face-audit
 * Supports 2-phase Deep Biometric Audit over SSE streaming with 4s keep-alive heartbeats
 * to prevent Cloudflare 524 / idle timeouts during deep model reasoning.
 */
import { GoogleGenAI } from '@google/genai';
import {
  COMPARE_SCHEMA,
  COMPARE_SYSTEM_INSTRUCTION,
  DEEP_AUDIT_MODEL,
  PHASE1_SCHEMA,
  PHASE1_SYSTEM_INSTRUCTION,
  PHASE2_SCHEMA,
  PHASE2_SYSTEM_INSTRUCTION,
  extractGeminiError,
  repairAndParseJson,
} from './auditSchemas.ts';

interface Env {
  GEMINI_API_KEY?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const HEARTBEAT_MS = 4000;

interface AuditBody {
  mode?: unknown;
  phase?: unknown;
  imageBase64?: unknown;
  mimeType?: unknown;
  profileImageBase64?: unknown;
  profileMimeType?: unknown;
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
  phase1Context?: unknown;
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

function buildPhasePrompt(body: AuditBody, phase: 1 | 2): string {
  const angle = typeof body.angle === 'string' ? body.angle : 'front';
  const angleLabel = angle === 'left' ? 'профиль слева' : angle === 'right' ? 'профиль справа' : 'фас (анфас)';
  const modeText = body.strictness === 'balanced'
    ? 'Режим: сбалансированный экспертный разбор.'
    : 'Режим: строгий честный аудит без лести.';
  const saltContext = body.saltyNight
    ? 'Пользователь отметил солёный приём пищи на ночь — обязательно учти это в оценке отёчности.'
    : 'Флаг «солёное на ночь» не отмечен.';

  const bio3dText = body.biometrics3D && typeof body.biometrics3D === 'object'
    ? `Точные 3D-измерения MediaPipe (478 точек): ${JSON.stringify(body.biometrics3D)}`
    : '';

  if (phase === 1) {
    const preflightText = body.preflight && typeof body.preflight === 'object'
      ? `Данные Фазы 0 (качество кадра и логи за 7 дней): ${JSON.stringify(body.preflight)}`
      : '';
    return [
      `Ракурс: ${angleLabel}.`,
      modeText,
      saltContext,
      bio3dText,
      preflightText,
      'Выполни Фазу 1: строгую биометрическую оценку по 6 шкалам, антропометрическим маркерам и deficiencyZones.',
    ].filter(Boolean).join('\n');
  }

  const p1Text = body.phase1Context && typeof body.phase1Context === 'object'
    ? `Готовые результаты Фазы 1: ${JSON.stringify(body.phase1Context)}`
    : 'Результаты Фазы 1 не переданы — оцени проблемные зоны по фото.';
  return [
    `Ракурс: ${angleLabel}.`,
    modeText,
    saltContext,
    bio3dText,
    p1Text,
    'Выполни Фазу 2: глубокий физиологический разбор по 4 системам, 4 протокола коррекции со сроками и groomingAdvice.',
  ].filter(Boolean).join('\n');
}

function buildComparePrompt(body: AuditBody): string {
  const angle = typeof body.angle === 'string' ? body.angle : 'front';
  const angleLabel = angle === 'left' ? 'профиль слева' : angle === 'right' ? 'профиль справа' : 'фас (анфас)';
  const beforeDate = typeof body.beforeDate === 'string' ? body.beforeDate : 'не указана';
  const afterDate = typeof body.afterDate === 'string' ? body.afterDate : 'не указана';
  const days = typeof body.daysBetween === 'number' && Number.isFinite(body.daysBetween) ? Math.max(0, Math.round(body.daysBetween)) : null;
  const beforeBio = body.beforeBiometrics3D && typeof body.beforeBiometrics3D === 'object'
    ? `3D-данные ДО: ${JSON.stringify(body.beforeBiometrics3D)}`
    : '3D-данные ДО: отсутствуют.';
  const afterBio = body.afterBiometrics3D && typeof body.afterBiometrics3D === 'object'
    ? `3D-данные ПОСЛЕ: ${JSON.stringify(body.afterBiometrics3D)}`
    : '3D-данные ПОСЛЕ: отсутствуют.';
  const goal = typeof body.goalContext === 'string' && body.goalContext.trim()
    ? `Контекст/цель: ${body.goalContext.trim()}`
    : '';
  const modeText = body.strictness === 'balanced'
    ? 'Режим: сбалансированное экспертное сверение.'
    : 'Режим: строгая честная верификация без лести.';

  return [
    `Задача: сравнить Первое фото (ДО: ${beforeDate}) и Второе фото (ПОСЛЕ: ${afterDate}).`,
    days !== null ? `Интервал между снимками: ${days} дн.` : '',
    `Ракурс: ${angleLabel}.`,
    modeText,
    goal,
    beforeBio,
    afterBio,
    'Выполни честное экспертное сверение изменений и условий съёмки.',
  ].filter(Boolean).join('\n');
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const apiKey = context.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      { error: 'API-ключ Gemini не настроен на сервере. Добавьте переменную GEMINI_API_KEY в настройки окружения.' },
      503,
    );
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
    const beforeB64 = typeof body.beforeImageBase64 === 'string' ? body.beforeImageBase64.trim() : '';
    const beforeMime = typeof body.beforeMimeType === 'string' ? body.beforeMimeType.trim().toLowerCase() : '';
    const afterB64 = typeof body.afterImageBase64 === 'string' ? body.afterImageBase64.trim() : '';
    const afterMime = typeof body.afterMimeType === 'string' ? body.afterMimeType.trim().toLowerCase() : '';

    if (!beforeB64 || !afterB64) {
      return jsonResponse({ error: 'Для сверения нужны оба снимка (ДО и ПОСЛЕ).' }, 400);
    }
    if (!ALLOWED_MIME_TYPES.has(beforeMime) || !ALLOWED_MIME_TYPES.has(afterMime)) {
      return jsonResponse({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' }, 400);
    }
    if (beforeB64.length > 8_500_000 || afterB64.length > 8_500_000) {
      return jsonResponse({ error: 'Один из снимков слишком большой (лимит ~6 МБ).' }, 413);
    }

    systemInstruction = COMPARE_SYSTEM_INSTRUCTION;
    schema = COMPARE_SCHEMA as unknown as Record<string, unknown>;
    maxOutputTokens = 2800;
    const hasBothBio = Boolean(
      body.beforeBiometrics3D && typeof body.beforeBiometrics3D === 'object' &&
      body.afterBiometrics3D && typeof body.afterBiometrics3D === 'object',
    );
    thinkingLevel = hasBothBio ? 'low' : 'medium';
    inputBlocks = [
      { type: 'image', mime_type: beforeMime, data: beforeB64 },
      { type: 'image', mime_type: afterMime, data: afterB64 },
      { type: 'text', text: buildComparePrompt(body) },
    ];
  } else {
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

    if (!imageBase64) {
      return jsonResponse({ error: 'Фото не передано. Выберите снимок из еженедельного чек-ина.' }, 400);
    }
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return jsonResponse({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' }, 400);
    }
    if (imageBase64.length > 8_500_000) {
      return jsonResponse({ error: 'Фото слишком большое (лимит ~6 МБ).' }, 413);
    }

    systemInstruction = phase === 1 ? PHASE1_SYSTEM_INSTRUCTION : PHASE2_SYSTEM_INSTRUCTION;
    schema = (phase === 1 ? PHASE1_SCHEMA : PHASE2_SCHEMA) as unknown as Record<string, unknown>;
    maxOutputTokens = phase === 1 ? 2500 : 3000;
    const profileBase64 = typeof body.profileImageBase64 === 'string' ? body.profileImageBase64.trim() : '';
    const profileMime = typeof body.profileMimeType === 'string' ? body.profileMimeType.trim().toLowerCase() : 'image/jpeg';
    const hasBio3D = Boolean(body.biometrics3D && typeof body.biometrics3D === 'object');
    thinkingLevel = phase === 1 && hasBio3D ? 'low' : 'medium';

    inputBlocks = [{ type: 'image', mime_type: mimeType, data: imageBase64 }];
    if (profileBase64 && ALLOWED_MIME_TYPES.has(profileMime) && profileBase64.length <= 4_500_000) {
      inputBlocks.push({ type: 'image', mime_type: profileMime, data: profileBase64 });
    }
    inputBlocks.push({ type: 'text', text: buildPhasePrompt(body, phase) });
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const encoder = new TextEncoder();
  let cancelled = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const startedAt = Date.now();
      let accumulated = '';
      let thoughtTicks = 0;
      let lastDeltaEmit = 0;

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
        model: DEEP_AUDIT_MODEL,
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
          model: DEEP_AUDIT_MODEL,
        }));
      }, HEARTBEAT_MS);

      try {
        const aiStream = await ai.interactions.create({
          model: DEEP_AUDIT_MODEL,
          system_instruction: systemInstruction,
          input: inputBlocks,
          generation_config: {
            thinking_level: thinkingLevel,
            max_output_tokens: maxOutputTokens,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          },
          stream: true,
          store: false,
        });

        for await (const event of aiStream) {
          if (cancelled) break;
          if (event.event_type === 'step.delta') {
            if (event.delta.type === 'text' && event.delta.text) {
              accumulated += event.delta.text;
              const now = Date.now();
              if (now - lastDeltaEmit >= 250) {
                lastDeltaEmit = now;
                safeEnqueue(formatSse('delta', {
                  phase,
                  stage: 'generating',
                  elapsedMs: now - startedAt,
                  bytes: accumulated.length,
                  approxTokens: Math.ceil(accumulated.length / 4),
                }));
              }
            } else if (event.delta.type === 'thought_summary') {
              thoughtTicks += 1;
            }
          }
        }

        if (cancelled) return;
        const parsed = repairAndParseJson(accumulated);
        if (!parsed.ok) {
          safeEnqueue(formatSse('error', {
            phase,
            status: 502,
            code: 'JSON_PARSE_ERROR',
            message: `Ошибка структуры JSON в Фазе ${phase}: ${parsed.error}`,
            retryable: true,
          }));
          closeStream();
          return;
        }

        safeEnqueue(formatSse('complete', {
          phase,
          data: parsed.value,
          repaired: parsed.repaired,
          model: DEEP_AUDIT_MODEL,
          durationMs: Date.now() - startedAt,
          bytes: accumulated.length,
          approxTokens: Math.ceil(accumulated.length / 4),
          analyzedAt: new Date().toISOString(),
        }));
      } catch (err: unknown) {
        const info = extractGeminiError(err);
        safeEnqueue(formatSse('error', {
          phase,
          status: info.status,
          code: info.code,
          message: info.message,
          retryable: info.retryable,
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
