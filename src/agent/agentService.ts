import type { HealthState } from '../components/health/healthStorage';
import { computeDailyTargets, getTodayLog, sumDailyMacros } from '../components/health/healthStorage';
import { todayIsoDate } from '../components/profile/profileStorage';
import type { AgentConfig, AgentMood } from './agentConfig';
import {
  normalizeRawAction,
  type AgentAction,
  type AgentSiteSnapshot,
} from './siteActions';
import { buildAiRouterHeaders, type AiRouteMeta } from '../services/aiRouterClient';

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  spokenSummary?: string;
  detailMarkdown?: string;
  tier?: 0 | 1 | 2;
  thinkingLevel?: 'low' | 'medium' | 'high';
  durationMs?: number;
  fromLearnedShortcut?: boolean;
  mood?: AgentMood;
  actions?: AgentAction[];
  userPrompt?: string;
  feedback?: 'up' | 'down';
  routeMeta?: AiRouteMeta;
  createdAt: number;
}

export interface AgentReplyPayload {
  reply: string;
  spokenSummary?: string;
  detailMarkdown?: string;
  mood: AgentMood;
  actions: AgentAction[];
  durationMs: number;
  model: string;
  route?: AiRouteMeta;
  tier: 1 | 2;
  thinkingLevel: 'low' | 'medium' | 'high';
}

const VALID_MOODS = new Set<AgentMood>(['idle', 'listening', 'thinking', 'talking', 'happy', 'shy', 'caring', 'warning']);

function normalizeAgentResponse(
  raw: Record<string, unknown>,
  meta: { durationMs: number; model: string; route?: AiRouteMeta; tier: 1 | 2; thinkingLevel: 'low' | 'medium' | 'high' },
): AgentReplyPayload {
  const rawReply = typeof raw.reply === 'string' && raw.reply.trim()
    ? raw.reply.trim()
    : 'Готово! Чем ещё помочь?';
  const reply = rawReply.replace(/\[\s*emotion\s*:\s*[a-z_]+\s*\]/gi, '').trim() || 'Готово! Чем ещё помочь?';

  const rawSpoken = typeof raw.spokenSummary === 'string' && raw.spokenSummary.trim()
    ? raw.spokenSummary.replace(/\[\s*emotion\s*:\s*[a-z_]+\s*\]/gi, '').trim()
    : '';
  const spokenSummary = rawSpoken || undefined;
  const detailMarkdown = typeof raw.detailMarkdown === 'string' && raw.detailMarkdown.trim()
    ? raw.detailMarkdown.trim()
    : undefined;
  const moodRaw = typeof raw.mood === 'string' ? raw.mood : 'happy';
  const mood: AgentMood = VALID_MOODS.has(moodRaw as AgentMood) ? (moodRaw as AgentMood) : 'happy';

  const rawActions = Array.isArray(raw.actions) ? raw.actions : [];
  const actions: AgentAction[] = [];
  rawActions.forEach((item, idx) => {
    if (item && typeof item === 'object') {
      const normalized = normalizeRawAction(item as Record<string, unknown>, idx);
      if (normalized) actions.push(normalized);
    }
  });

  return {
    reply,
    spokenSummary,
    detailMarkdown,
    mood,
    actions,
    durationMs: meta.durationMs,
    model: meta.model,
    route: meta.route,
    tier: meta.tier,
    thinkingLevel: meta.thinkingLevel,
  };
}

export async function sendAgentMessage(input: {
  message: string;
  history: AgentChatMessage[];
  config: AgentConfig;
  siteContext: AgentSiteSnapshot;
  tier?: 1 | 2;
  thinkingLevel?: 'low' | 'medium' | 'high';
  learnedRules?: string[];
  contextModules?: string[];
  signal?: AbortSignal;
  onStatus?: (stage: 'thinking' | 'responding' | 'failover', elapsedMs: number, message?: string) => void;
  onReplyDelta?: (replyPrefix: string) => void;
}): Promise<AgentReplyPayload> {
  const tier: 1 | 2 = input.tier === 2 ? 2 : 1;
  const thinkingLevel = input.thinkingLevel ?? (tier === 2 ? 'high' : 'low');
  const controller = new AbortController();
  let abortedBy: 'idle' | 'user' | null = null;
  let idleTimer: number | undefined;
  const idleTimeoutMs = tier === 2 ? 65_000 : 45_000;

  const resetIdle = () => {
    if (idleTimer !== undefined) window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      abortedBy = 'idle';
      controller.abort();
    }, idleTimeoutMs);
  };

  const onUserAbort = () => {
    abortedBy = 'user';
    controller.abort();
  };
  input.signal?.addEventListener('abort', onUserAbort);
  resetIdle();

  try {
    const histLimit = tier === 2 ? 8 : 4;
    const res = await fetch('/api/agent/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        ...buildAiRouterHeaders(),
      },
      signal: controller.signal,
      body: JSON.stringify({
        message: input.message,
        history: input.history.slice(-histLimit).map((m) => ({ role: m.role, text: m.text })),
        tier,
        thinkingLevel,
        learnedRules: input.learnedRules ?? [],
        contextModules: input.contextModules ?? [],
        persona: {
          name: input.config.agentName,
          userName: input.config.userName,
          preset: input.config.preset,
          style: input.config.commStyle,
          customPrompt: input.config.customPrompt,
        },
        siteContext: input.siteContext,
      }),
    });

    resetIdle();

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error ?? `Ошибка сервера (${res.status}).`);
    }

    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('text/event-stream') || !res.body) {
      const plain = (await res.json().catch(() => ({}))) as {
        data?: Record<string, unknown>;
        durationMs?: number;
        model?: string;
        route?: AiRouteMeta;
        error?: string;
      };
      if (!plain.data) throw new Error(plain.error ?? 'Пустой ответ от агента.');
      return normalizeAgentResponse(plain.data, {
        durationMs: plain.durationMs ?? 0,
        model: plain.model ?? 'gemini-helium',
        route: plain.route,
        tier,
        thinkingLevel,
      });
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let completed: { data: Record<string, unknown>; durationMs?: number; model?: string; route?: AiRouteMeta } | null = null;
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
        const stage = parsed.stage === 'failover'
          ? 'failover'
          : parsed.stage === 'responding'
            ? 'responding'
            : 'thinking';
        const elapsedMs = typeof parsed.elapsedMs === 'number' ? parsed.elapsedMs : 0;
        const msg = typeof parsed.message === 'string' ? parsed.message : undefined;
        input.onStatus?.(stage, elapsedMs, msg);
      } else if (eventName === 'reply_delta') {
        if (typeof parsed.text === 'string' && parsed.text) {
          const cleanDelta = parsed.text.replace(/\[\s*emotion\s*:\s*[a-z_]+\s*\]/gi, '').trim();
          if (cleanDelta) input.onReplyDelta?.(cleanDelta);
        }
      } else if (eventName === 'complete') {
        completed = parsed as { data: Record<string, unknown>; durationMs?: number; model?: string; route?: AiRouteMeta };
      } else if (eventName === 'error') {
        streamError = typeof parsed.message === 'string' ? parsed.message : 'Ошибка ответа агента.';
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      resetIdle();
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
    if (!completed) throw new Error('Ответ агента оборвался. Попробуйте ещё раз.');

    return normalizeAgentResponse((completed as { data: Record<string, unknown> }).data, {
      durationMs: (completed as { durationMs?: number }).durationMs ?? 0,
      model: (completed as { model?: string }).model ?? 'gemini-helium',
      route: (completed as { route?: AiRouteMeta }).route,
      tier,
      thinkingLevel,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(abortedBy === 'idle' ? 'Агент не ответил вовремя (таймаут 45с).' : 'Запрос отменён.');
    }
    throw err instanceof Error ? err : new Error('Сетевая ошибка при обращении к агенту.');
  } finally {
    if (idleTimer !== undefined) window.clearTimeout(idleTimer);
    input.signal?.removeEventListener('abort', onUserAbort);
  }
}

export interface ProactiveTip {
  id: string;
  text: string;
  mood: AgentMood;
  suggestedAction?: AgentAction;
}

/**
 * Generates smart context-aware companion tips locally from real site data.
 * Zero latency, zero token cost.
 */
export function buildLocalProactiveTip(
  config: AgentConfig,
  healthState: HealthState,
): ProactiveTip {
  const dateKey = todayIsoDate();
  const today = getTodayLog(healthState, dateKey);
  const macros = sumDailyMacros(today);
  const targets = computeDailyTargets(healthState.passport);
  const hour = new Date().getHours();
  const userPrefix = config.userName ? `${config.userName}, ` : '';
  const warm = config.preset === 'waifu' || config.commStyle === 'caring';

  const pool: ProactiveTip[] = [];

  // Water tip
  if (today.waterMl < healthState.passport.waterTargetMl * 0.65 && hour >= 10) {
    const liters = (today.waterMl / 1000).toFixed(1);
    pool.push({
      id: `water-${Date.now()}`,
      mood: 'caring',
      text: warm
        ? `${userPrefix}сегодня выпито всего ${liters} л воды. Закинь стаканчик, чтобы завтра лицо было свежим!`
        : `${userPrefix}по воде пока ${liters} л. Стакан +250 мл сейчас поможет держать фокус и убрать отёчность.`,
      suggestedAction: {
        id: `tip-water-${Date.now()}`,
        type: 'log_water',
        category: 'write_health',
        title: 'Добавить +250 мл воды',
        description: 'Записать стакан чистой воды в дневник сегодня.',
        amountMl: 250,
        status: 'pending',
      },
    });
  }

  // Protein / food tip
  if (hour >= 14 && macros.protein < targets.proteinG * 0.5) {
    pool.push({
      id: `protein-${Date.now()}`,
      mood: 'caring',
      text: warm
        ? `${userPrefix}у тебя сегодня пока ${macros.protein}г белка из ${targets.proteinG}г. Не забудь вкусно и сытно поесть!`
        : `${userPrefix}по белку ${macros.protein} / ${targets.proteinG}г. Можно сфоткать обед через AI-Едамер.`,
      suggestedAction: {
        id: `tip-scan-${Date.now()}`,
        type: 'navigate',
        category: 'navigation',
        title: 'Открыть AI-Едамер',
        description: 'Быстро оценить БЖУ обеда по фото или тексту.',
        section: 'health',
        tab: 'scanner',
        status: 'pending',
      },
    });
  }

  // Posture / Chin tuck break tip
  pool.push({
    id: `posture-${Date.now()}`,
    mood: 'happy',
    text: warm
      ? `${userPrefix}ты уже долго у экрана — расправь плечи, сделай мягкий Chin Tuck и улыбнись!`
      : `${userPrefix}мини-чекап осанки: выпрями шею (Chin Tuck на 10 сек) и сделай пару глотков воды.`,
  });

  // Evening salty check
  if (hour >= 20 && !today.saltyNight) {
    pool.push({
      id: `evening-${Date.now()}`,
      mood: 'warning',
      text: warm
        ? `${userPrefix}уже вечер — постарайся поменьше солёного и сладкого на ночь, чтобы утром хорошо выглядеть.`
        : `${userPrefix}вечернее правило NetGuard: минимум натрия и экрана за час до сна — меньше утренней отёчности.`,
    });
  }

  // Warm companion check-in
  pool.push({
    id: `cheer-${Date.now()}`,
    mood: 'happy',
    text: warm
      ? `${userPrefix}я рядом и слежу за твоим прогрессом. Если нужно записать еду или заметку — просто зажми кнопку заметок!`
      : `${userPrefix}хороший темп. Зажми кнопку заметок (или Alt+Space), если нужно быстро что-то отметить на сайте.`,
  });

  return pool[Math.floor(Math.random() * pool.length)];
}
