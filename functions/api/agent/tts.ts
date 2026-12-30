/**
 * Server-side cloud Voice API proxy (Fish Audio & ElevenLabs).
 * - API keys stay exclusively in server env vars (FISH_AUDIO_API_KEY, ELEVENLABS_API_KEY).
 * - Strict allowlisted HTTPS endpoints (no arbitrary user-supplied URLs).
 * - Strict 2.5s AbortController timeout so the UI never hangs.
 */

export interface CloudTtsEnv {
  FISH_AUDIO_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
}

export type CloudTtsProvider = 'fish_audio' | 'elevenlabs';

export interface CloudTtsPayload {
  text?: unknown;
  provider?: unknown;
  voiceId?: unknown;
}

const CLOUD_TIMEOUT_MS = 2500;
const MAX_TTS_TEXT_LEN = 480;
const VOICE_ID_RE = /^[a-zA-Z0-9_-]{6,80}$/;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export function getCloudTtsStatus(env: CloudTtsEnv): {
  fishAudioConfigured: boolean;
  elevenlabsConfigured: boolean;
} {
  return {
    fishAudioConfigured: Boolean(env.FISH_AUDIO_API_KEY?.trim()),
    elevenlabsConfigured: Boolean(env.ELEVENLABS_API_KEY?.trim()),
  };
}

export async function handleCloudTtsStatusRequest(env: CloudTtsEnv): Promise<Response> {
  return jsonResponse(getCloudTtsStatus(env), 200);
}

export async function handleCloudTtsSynthesize(
  rawBody: unknown,
  env: CloudTtsEnv,
): Promise<Response> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as CloudTtsPayload;
  const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim().slice(0, MAX_TTS_TEXT_LEN) : '';
  if (!text) {
    return jsonResponse({ error: 'Передайте непустой текст для озвучки.', code: 'EMPTY_TEXT' }, 400);
  }

  const provider: CloudTtsProvider | null =
    body.provider === 'fish_audio' || body.provider === 'elevenlabs' ? body.provider : null;
  if (!provider) {
    return jsonResponse({ error: 'Неподдерживаемый облачный провайдер озвучки.', code: 'INVALID_PROVIDER' }, 400);
  }

  const voiceId = typeof body.voiceId === 'string' ? body.voiceId.trim() : '';
  if (!VOICE_ID_RE.test(voiceId)) {
    return jsonResponse(
      { error: 'Не указан или некорректен Voice ID персонажа (6–80 символов: буквы, цифры, - и _).', code: 'INVALID_VOICE_ID' },
      400,
    );
  }

  const startedAt = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CLOUD_TIMEOUT_MS);

  try {
    let upstream: Response;
    if (provider === 'fish_audio') {
      const apiKey = env.FISH_AUDIO_API_KEY?.trim();
      if (!apiKey) {
        return jsonResponse(
          { error: 'На сервере не задан FISH_AUDIO_API_KEY.', code: 'NO_API_KEY' },
          503,
        );
      }
      upstream = await fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          reference_id: voiceId,
          format: 'mp3',
        }),
        redirect: 'error',
        signal: ctrl.signal,
      });
    } else {
      const apiKey = env.ELEVENLABS_API_KEY?.trim();
      if (!apiKey) {
        return jsonResponse(
          { error: 'На сервере не задан ELEVENLABS_API_KEY.', code: 'NO_API_KEY' },
          503,
        );
      }
      upstream = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_multilingual_v2',
        }),
        redirect: 'error',
        signal: ctrl.signal,
      });
    }

    if (!upstream.ok) {
      const errDetail = (await upstream.text().catch(() => '')).slice(0, 180);
      return jsonResponse(
        {
          error: `Облачный TTS (${provider}) вернул HTTP ${upstream.status}${errDetail ? `: ${errDetail}` : ''}`,
          code: 'UPSTREAM_ERROR',
        },
        502,
      );
    }

    const buf = await upstream.arrayBuffer();
    if (buf.byteLength === 0) {
      return jsonResponse({ error: 'Облачный TTS вернул пустой аудиофайл.', code: 'EMPTY_AUDIO' }, 502);
    }
    if (buf.byteLength > 4 * 1024 * 1024) {
      return jsonResponse({ error: 'Аудиоответ слишком большой.', code: 'AUDIO_TOO_LARGE' }, 502);
    }

    return jsonResponse(
      {
        audioBase64: arrayBufferToBase64(buf),
        mimeType: 'audio/mpeg',
        provider,
        durationMs: Date.now() - startedAt,
      },
      200,
    );
  } catch (err: unknown) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return jsonResponse(
      {
        error: isTimeout
          ? `Облачный TTS (${provider}) не ответил за 2.5 с.`
          : err instanceof Error
            ? err.message
            : 'Ошибка связи с облачным TTS.',
        code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      },
      isTimeout ? 504 : 502,
    );
  } finally {
    clearTimeout(timer);
  }
}
