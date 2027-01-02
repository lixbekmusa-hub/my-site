/**
 * Unified Multi-Provider AI Adapter Engine & Failover Executor.
 * Supports:
 * - Google Gemini (@google/genai Interactions API)
 * - OpenAI-Compatible Universal (Groq, OpenRouter, Tooken Club, NVIDIA NIM, OpenAI, DeepSeek)
 * - Cloudflare Workers AI (native `env.AI` binding + REST API)
 * - Cohere v2 Chat API
 *
 * All streaming failover happens strictly BEFORE the first useful text delta is emitted.
 */
import { GoogleGenAI } from '@google/genai';
import {
  PROVIDER_DESCRIPTORS,
  type AiCapability,
  type AiProviderId,
  type AiRouteMeta,
  type FailoverAttemptLog,
  type RateLimitInfo,
  type RoutingStrategy,
} from './aiTypes.ts';
import {
  buildRouteMeta,
  enforceKeyPrefixRouting,
  getOrCreateHealth,
  getPoolNextCooldownInfo,
  maskApiKey,
  parseResetHeaderMs,
  parseRetryDelayFromMessage,
  recordKeyFailure,
  recordKeySuccess,
  resolveSafeModelForSlot,
  selectCandidates,
  syncHealthFromKv,
  updateRateLimitsFromHeaders,
  type AiRouterEnv,
  type ResolvedKeySlot,
  type ResolvedPool,
} from './aiRouter.ts';

export type UnifiedContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'audio'; mime_type: string; data: string };

export interface UnifiedAiRequest {
  systemInstruction: string;
  input: string | UnifiedContentBlock[];
  jsonSchema?: Record<string, unknown>;
  expectJson?: boolean;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  maxOutputTokens?: number;
  capabilities?: AiCapability[];
  preferredProvider?: AiProviderId;
  allowedProviders?: AiProviderId[];
  strictProvider?: boolean;
  strategyOverride?: RoutingStrategy;
  ttfbTimeoutMs?: number;
  allowFailover?: boolean;
  allowEmergencyFallback?: boolean;
  maxCooldownWaitSec?: number;
  signal?: AbortSignal;
}

export interface UnifiedStreamEvent {
  type: 'text' | 'thought' | 'failover' | 'status';
  text?: string;
  message?: string;
  emergencyMode?: boolean;
  attempt?: {
    provider: AiProviderId;
    keyLabel: string;
    maskedKey: string;
    model: string;
    tier?: 1 | 2 | 3;
    emergencyMode?: boolean;
  };
  failover?: {
    fromProvider: AiProviderId;
    fromKeyLabel: string;
    reason: string;
    toProvider: AiProviderId;
    toKeyLabel: string;
    toModel: string;
  };
}

export interface UnifiedTextResult {
  text: string;
  meta: AiRouteMeta;
}

export interface KeyProbeResult {
  ok: boolean;
  keyId: string;
  provider: AiProviderId;
  label: string;
  maskedKey?: string;
  endpointUrl?: string;
  model: string;
  latencyMs: number | null;
  status: number | null;
  error?: string;
  balanceUsd?: number | null;
  creditsUsedUsd?: number | null;
  dailyLimit?: number | null;
  dailyRemaining?: number | null;
  quotaLabel?: string | null;
  remainingRequests?: number | null;
  remainingTokens?: number | null;
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const GLOBAL_FETCH_OVERRIDE_KEY = '__netguard_ai_router_fetch_override';

/** Allows deterministic unit/integration tests to inject a mock fetch without touching production code. */
export function setRouterFetchOverride(fn: FetchLike | null): void {
  (globalThis as unknown as Record<string, unknown>)[GLOBAL_FETCH_OVERRIDE_KEY] = fn ?? undefined;
}

function getFetch(): FetchLike {
  const override = (globalThis as unknown as Record<string, FetchLike | undefined>)[GLOBAL_FETCH_OVERRIDE_KEY];
  return override ?? fetch;
}

export class AdapterHttpError extends Error {
  status: number | null;
  headers: Headers | null;
  retryAfterSec: number | null;
  allDailyExhausted: boolean;
  constructor(
    message: string,
    status: number | null,
    headers: Headers | null = null,
    retryAfterSec: number | null = null,
    allDailyExhausted = false,
  ) {
    super(message);
    this.name = 'AdapterHttpError';
    this.status = status;
    this.headers = headers;
    this.retryAfterSec = retryAfterSec;
    this.allDailyExhausted = allDailyExhausted;
  }
}

function extractRetryAfterSec(headers: Headers | null | undefined, message: string): number | null {
  const now = Date.now();
  const fromHeader = parseResetHeaderMs(
    headers?.get('retry-after') ?? headers?.get('x-ratelimit-reset-requests') ?? headers?.get('x-ratelimit-reset-tokens'),
    now,
  );
  const ts = fromHeader ?? parseRetryDelayFromMessage(message, now);
  if (ts && ts > now) {
    return Math.max(1, Math.ceil((ts - now) / 1000));
  }
  return null;
}

function normalizeInputBlocks(input: string | UnifiedContentBlock[]): UnifiedContentBlock[] {
  if (typeof input === 'string') return [{ type: 'text', text: input }];
  return input;
}

function blocksToPlainText(input: string | UnifiedContentBlock[]): string {
  if (typeof input === 'string') return input;
  return input
    .map((b) => (b.type === 'text' ? b.text : `[${b.type}: ${b.mime_type}]`))
    .join('\n');
}

function extractErrorDetails(err: unknown): { status: number | null; message: string; headers: Headers | null } {
  if (err instanceof AdapterHttpError) {
    return { status: err.status, message: err.message, headers: err.headers };
  }
  const anyErr = err as { status?: unknown; code?: unknown; message?: unknown; response?: { status?: unknown; headers?: Headers } };
  const status = typeof anyErr?.status === 'number'
    ? anyErr.status
    : typeof anyErr?.response?.status === 'number'
      ? anyErr.response.status
      : null;
  const rawMsg = err instanceof Error
    ? err.message
    : typeof anyErr?.message === 'string'
      ? anyErr.message
      : String(err ?? 'Unknown AI error');
  // Inferred HTTP status from Gemini SDK error text when status field is absent
  let inferredStatus = status;
  if (inferredStatus === null) {
    if (/\b429\b|RESOURCE_EXHAUSTED|quota/i.test(rawMsg)) inferredStatus = 429;
    else if (/\b401\b|API_KEY_INVALID|invalid api key/i.test(rawMsg)) inferredStatus = 401;
    else if (/\b402\b|insufficient balance|insufficient credits/i.test(rawMsg)) inferredStatus = 402;
    else if (/\b403\b|PERMISSION_DENIED/i.test(rawMsg)) inferredStatus = 403;
    else if (/\b404\b|NOT_FOUND|unavailable for free|model.*not found/i.test(rawMsg)) inferredStatus = 404;
    else if (/\b503\b|overloaded|UNAVAILABLE/i.test(rawMsg)) inferredStatus = 503;
    else if (/\b504\b|timeout|timed out|abort/i.test(rawMsg)) inferredStatus = 504;
  }
  return {
    status: inferredStatus,
    message: rawMsg.slice(0, 320),
    headers: anyErr?.response?.headers ?? null,
  };
}

function createTimeoutSignal(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`TTFB timeout (${Math.round(timeoutMs / 1000)}s)`));
  }, timeoutMs);
  const onExternal = () => controller.abort(externalSignal?.reason ?? new Error('Aborted'));
  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternal();
    } else {
      externalSignal.addEventListener('abort', onExternal, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternal);
    },
  };
}

function extractOpenAiContentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
        ? (part as { text: string }).text
        : ''))
      .join('');
  }
  return '';
}

function buildJsonSchemaHint(req: UnifiedAiRequest): string {
  if (!req.expectJson && !req.jsonSchema) return req.systemInstruction;
  const strictRule = 'СТРОГОЕ ПРАВИЛО ФОРМАТА: отвечай ИСКЛЮЧИТЕЛЬНО валидным RFC 8259 JSON-объектом. ВСЕ имена свойств (ключи) и ВСЕ строки заключай ТОЛЬКО в двойные кавычки ("). ЗАПРЕЩЕНЫ одинарные кавычки, некавычные ключи, комментарии //, теги <think>...</think>, markdown-обёртки ```json и любой текст до/после JSON.';
  if (!req.jsonSchema) {
    return `${req.systemInstruction}\n\n${strictRule}`;
  }
  return `${req.systemInstruction}\n\n${strictRule}\nСхема ответа:\n${JSON.stringify(req.jsonSchema)}`;
}

async function runGeminiSingle(
  slot: ResolvedKeySlot,
  req: UnifiedAiRequest,
  stream: boolean,
  onTextDelta?: (delta: string) => void,
  onThought?: () => void,
): Promise<{ text: string; ttfbMs: number; headers: Headers | null }> {
  const startedAt = Date.now();
  let ttfbMs: number | null = null;
  const ai = new GoogleGenAI({
    apiKey: slot.apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const blocks = normalizeInputBlocks(req.input);
  const interactionInput = blocks.length === 1 && blocks[0].type === 'text'
    ? blocks[0].text
    : blocks.map((b) => {
        if (b.type === 'text') return { type: 'text' as const, text: b.text };
        if (b.type === 'image') return { type: 'image' as const, mime_type: b.mime_type, data: b.data };
        return { type: 'audio' as const, mime_type: b.mime_type, data: b.data };
      });

  const genConfig: Record<string, unknown> = {};
  if (req.thinkingLevel) genConfig.thinking_level = req.thinkingLevel;
  if (req.maxOutputTokens) genConfig.max_output_tokens = req.maxOutputTokens;

  const baseParams: Record<string, unknown> = {
    model: slot.model,
    system_instruction: req.systemInstruction,
    input: interactionInput,
    store: false,
  };
  if (Object.keys(genConfig).length > 0) baseParams.generation_config = genConfig;
  if (req.jsonSchema) {
    baseParams.response_format = {
      type: 'text',
      mime_type: 'application/json',
      schema: req.jsonSchema,
    };
  } else if (req.expectJson) {
    baseParams.response_format = {
      type: 'text',
      mime_type: 'application/json',
    };
  }

  console.info(
    `[provider=gemini] POST /v1beta/interactions · model=${slot.model} · key=${slot.label} (${maskApiKey(slot.apiKey)}) · stream=${stream}`,
  );
  if (!stream) {
    const res = await ai.interactions.create(baseParams as Parameters<typeof ai.interactions.create>[0]);
    const text = (res as { output_text?: string }).output_text ?? '';
    return { text, ttfbMs: Date.now() - startedAt, headers: null };
  }

  const aiStream = await ai.interactions.create({
    ...(baseParams as Record<string, unknown>),
    stream: true,
  } as Parameters<typeof ai.interactions.create>[0]);

  let accumulated = '';
  for await (const event of aiStream as AsyncIterable<{
    event_type?: string;
    delta?: { type?: string; text?: string };
  }>) {
    if (req.signal?.aborted) break;
    if (event.event_type === 'step.delta' && event.delta) {
      if (event.delta.type === 'text' && event.delta.text) {
        if (ttfbMs === null) ttfbMs = Date.now() - startedAt;
        accumulated += event.delta.text;
        onTextDelta?.(event.delta.text);
      } else if (event.delta.type === 'thought_summary') {
        onThought?.();
      }
    }
  }
  return { text: accumulated, ttfbMs: ttfbMs ?? (Date.now() - startedAt), headers: null };
}

async function runOpenAiCompatibleSingle(
  slot: ResolvedKeySlot,
  req: UnifiedAiRequest,
  stream: boolean,
  onTextDelta?: (delta: string) => void,
): Promise<{ text: string; ttfbMs: number; headers: Headers | null; endpointUrl: string }> {
  // Last-line-of-defense prefix guardrail: never send `tc_live_` / `sk-or-` / `gsk_` / `nvapi-` to api.openai.com!
  const guarded = enforceKeyPrefixRouting(slot.provider, slot.apiKey, slot.baseUrl);
  const effectiveProvider = guarded.provider;
  const effectiveBaseUrl = guarded.baseUrl;
  if (guarded.redirectedFrom) {
    console.warn(
      `[aiAdapter] Prefix guardrail redirected key=${maskApiKey(slot.apiKey)} from ${guarded.redirectedFrom} to ${effectiveProvider} (${effectiveBaseUrl})`,
    );
  }
  const desc = PROVIDER_DESCRIPTORS[effectiveProvider];
  const timeoutMs = req.ttfbTimeoutMs ?? desc.ttfbTimeoutMs;
  const startedAt = Date.now();
  const blocks = normalizeInputBlocks(req.input);
  const hasImages = blocks.some((b) => b.type === 'image');
  const effectiveModel = resolveSafeModelForSlot(
    effectiveProvider,
    guarded.redirectedFrom ? desc.defaultModel : slot.model,
    hasImages ? ['vision'] : (req.capabilities ?? ['text']),
  );

  const userContent = hasImages
    ? blocks.map((b) => {
        if (b.type === 'image') {
          return { type: 'image_url', image_url: { url: `data:${b.mime_type};base64,${b.data}` } };
        }
        return { type: 'text', text: b.type === 'text' ? b.text : `[${b.type}]` };
      })
    : blocksToPlainText(req.input);

  const systemContent = buildJsonSchemaHint(req);
  const payload: Record<string, unknown> = {
    model: effectiveModel,
    messages: [
      { role: 'system', content: systemContent },
      { role: 'user', content: userContent },
    ],
    stream,
  };
  if (req.maxOutputTokens) payload.max_tokens = req.maxOutputTokens;
  const wantsJsonFormat = Boolean(req.expectJson || req.jsonSchema) && effectiveProvider !== 'nvidia';
  if (wantsJsonFormat) {
    payload.response_format = { type: 'json_object' };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${slot.apiKey}`,
  };
  if (effectiveProvider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://netguard.academy';
    headers['X-Title'] = 'NetGuard Academy';
  }

  const url = `${effectiveBaseUrl.replace(/\/+$/, '')}/chat/completions`;
  const timeout = createTimeoutSignal(timeoutMs, req.signal);
  let res: Response;
  try {
    res = await getFetch()(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: timeout.signal,
    });
    // Some OpenRouter / proxy models reject response_format: { type: 'json_object' } with HTTP 400 — retry once cleanly without it
    if (res.status === 400 && wantsJsonFormat) {
      const probeErr = await res.clone().text().catch(() => '');
      if (/response_format|json_object|not supported/i.test(probeErr)) {
        delete payload.response_format;
        res = await getFetch()(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: timeout.signal,
        });
      }
    }
  } finally {
    timeout.cleanup();
  }

  const ttfbMs = Date.now() - startedAt;
  const diag = `[provider=${effectiveProvider}] POST ${url} · model=${effectiveModel} · key=${maskApiKey(slot.apiKey)} · HTTP ${res.status} (${ttfbMs}ms)`;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn(diag);
    throw new AdapterHttpError(
      `${diag}: ${errText.slice(0, 220) || res.statusText}`,
      res.status,
      res.headers,
    );
  }
  console.info(diag);

  if (!stream) {
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
      error?: { message?: string };
    };
    if (json.error?.message) {
      throw new AdapterHttpError(json.error.message, res.status, res.headers);
    }
    const text = extractOpenAiContentText(json.choices?.[0]?.message?.content);
    return { text, ttfbMs, headers: res.headers, endpointUrl: url };
  }

  if (!res.body) {
    const json = (await res.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: unknown } }> };
    const text = extractOpenAiContentText(json.choices?.[0]?.message?.content);
    if (text) onTextDelta?.(text);
    return { text, ttfbMs, headers: res.headers, endpointUrl: url };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let sep = buffer.indexOf('\n');
      while (sep !== -1) {
        const line = buffer.slice(0, sep).trim();
        buffer = buffer.slice(sep + 1);
        sep = buffer.indexOf('\n');
        if (!line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: unknown }; message?: { content?: unknown } }>;
            error?: { message?: string };
          };
          if (parsed.error?.message) {
            throw new AdapterHttpError(parsed.error.message, 502, res.headers);
          }
          const delta = extractOpenAiContentText(
            parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content,
          );
          if (delta) {
            accumulated += delta;
            onTextDelta?.(delta);
          }
        } catch (err) {
          if (err instanceof AdapterHttpError) throw err;
          // Skip malformed SSE line
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  return { text: accumulated, ttfbMs, headers: res.headers, endpointUrl: url };
}

async function runCloudflareSingle(
  slot: ResolvedKeySlot,
  req: UnifiedAiRequest,
  onTextDelta?: (delta: string) => void,
): Promise<{ text: string; ttfbMs: number; headers: Headers | null }> {
  const startedAt = Date.now();
  const messages = [
    { role: 'system', content: buildJsonSchemaHint(req) },
    { role: 'user', content: blocksToPlainText(req.input) },
  ];
  const cfInput: Record<string, unknown> = { messages };
  if (req.maxOutputTokens) cfInput.max_tokens = req.maxOutputTokens;

  if (slot.cfBinding) {
    const out = (await slot.cfBinding.run(slot.model, cfInput)) as { response?: string; result?: { response?: string } };
    const text = typeof out?.response === 'string'
      ? out.response
      : typeof out?.result?.response === 'string'
        ? out.result.response
        : JSON.stringify(out ?? '');
    if (text) onTextDelta?.(text);
    return { text, ttfbMs: Date.now() - startedAt, headers: null };
  }

  if (!slot.accountId) {
    throw new AdapterHttpError('CF_ACCOUNT_ID не задан для Cloudflare Workers AI REST API.', 401, null);
  }
  const url = `${slot.baseUrl.replace(/\/+$/, '')}/accounts/${encodeURIComponent(slot.accountId)}/ai/run/${slot.model}`;
  const timeout = createTimeoutSignal(req.ttfbTimeoutMs ?? PROVIDER_DESCRIPTORS.cloudflare.ttfbTimeoutMs, req.signal);
  let res: Response;
  try {
    res = await getFetch()(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${slot.apiKey}`,
      },
      body: JSON.stringify(cfInput),
      signal: timeout.signal,
    });
  } finally {
    timeout.cleanup();
  }
  const ttfbMs = Date.now() - startedAt;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AdapterHttpError(`CF AI HTTP ${res.status}: ${errText.slice(0, 200)}`, res.status, res.headers);
  }
  const json = (await res.json()) as { result?: { response?: string }; errors?: Array<{ message?: string }> };
  if (!json.result && json.errors?.length) {
    throw new AdapterHttpError(json.errors[0].message ?? 'CF AI Error', res.status, res.headers);
  }
  const text = typeof json.result?.response === 'string' ? json.result.response : JSON.stringify(json.result ?? '');
  if (text) onTextDelta?.(text);
  return { text, ttfbMs, headers: res.headers };
}

async function runCohereSingle(
  slot: ResolvedKeySlot,
  req: UnifiedAiRequest,
  stream: boolean,
  onTextDelta?: (delta: string) => void,
): Promise<{ text: string; ttfbMs: number; headers: Headers | null }> {
  const startedAt = Date.now();
  const payload: Record<string, unknown> = {
    model: slot.model,
    messages: [
      { role: 'system', content: buildJsonSchemaHint(req) },
      { role: 'user', content: blocksToPlainText(req.input) },
    ],
    stream,
  };
  if (req.maxOutputTokens) payload.max_tokens = req.maxOutputTokens;

  const url = `${slot.baseUrl.replace(/\/+$/, '')}/chat`;
  const timeout = createTimeoutSignal(req.ttfbTimeoutMs ?? PROVIDER_DESCRIPTORS.cohere.ttfbTimeoutMs, req.signal);
  let res: Response;
  try {
    res = await getFetch()(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${slot.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: timeout.signal,
    });
  } finally {
    timeout.cleanup();
  }
  const ttfbMs = Date.now() - startedAt;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AdapterHttpError(`Cohere HTTP ${res.status}: ${errText.slice(0, 200)}`, res.status, res.headers);
  }

  if (!stream) {
    const json = (await res.json()) as { message?: { content?: Array<{ type?: string; text?: string }> } };
    const text = (json.message?.content ?? []).map((c) => c.text ?? '').join('');
    return { text, ttfbMs, headers: res.headers };
  }

  if (!res.body) return { text: '', ttfbMs, headers: res.headers };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let sep = buffer.indexOf('\n');
      while (sep !== -1) {
        const line = buffer.slice(0, sep).trim();
        buffer = buffer.slice(sep + 1);
        sep = buffer.indexOf('\n');
        if (!line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            type?: string;
            delta?: { message?: { content?: { text?: string } | Array<{ text?: string }> } };
          };
          const content = parsed.delta?.message?.content;
          const delta = typeof content === 'object' && content !== null
            ? Array.isArray(content)
              ? content.map((c) => c.text ?? '').join('')
              : content.text ?? ''
            : '';
          if (delta) {
            accumulated += delta;
            onTextDelta?.(delta);
          }
        } catch {
          // Ignore malformed chunk
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  return { text: accumulated, ttfbMs, headers: res.headers };
}

/** Executes a single non-streaming request on a specific slot. */
async function dispatchSingle(
  slot: ResolvedKeySlot,
  req: UnifiedAiRequest,
): Promise<{ text: string; ttfbMs: number; headers: Headers | null; endpointUrl?: string }> {
  if (slot.provider === 'gemini') return runGeminiSingle(slot, req, false);
  if (slot.provider === 'cloudflare') return runCloudflareSingle(slot, req);
  if (slot.provider === 'cohere') return runCohereSingle(slot, req, false);
  return runOpenAiCompatibleSingle(slot, req, false);
}

/** Executes a single streaming request on a specific slot. */
async function dispatchStream(
  slot: ResolvedKeySlot,
  req: UnifiedAiRequest,
  onTextDelta: (delta: string) => void,
  onThought?: () => void,
): Promise<{ text: string; ttfbMs: number; headers: Headers | null; endpointUrl?: string }> {
  if (slot.provider === 'gemini') return runGeminiSingle(slot, req, true, onTextDelta, onThought);
  if (slot.provider === 'cloudflare') return runCloudflareSingle(slot, req, onTextDelta);
  if (slot.provider === 'cohere') return runCohereSingle(slot, req, true, onTextDelta);
  return runOpenAiCompatibleSingle(slot, req, true, onTextDelta);
}

function getSlotEndpointUrl(slot: ResolvedKeySlot): string {
  if (slot.source === 'binding') return 'env.AI';
  const guarded = enforceKeyPrefixRouting(slot.provider, slot.apiKey, slot.baseUrl);
  const base = guarded.baseUrl.replace(/\/+$/, '');
  if (guarded.provider === 'gemini') return `${base}/v1beta/interactions`;
  if (guarded.provider === 'cohere') return `${base}/chat`;
  if (guarded.provider === 'cloudflare') return `${base}/accounts/${slot.accountId || '...'}/ai/run/${slot.model}`;
  return `${base}/chat/completions`;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function formatAllowedPoolLabel(allowedProviders?: AiProviderId[]): string {
  if (!allowedProviders || allowedProviders.length === 0) return 'пула ИИ';
  return allowedProviders.map((p) => PROVIDER_DESCRIPTORS[p]?.name ?? p).join(', ');
}

function formatFailoverSummary(chain: FailoverAttemptLog[]): string {
  if (chain.length === 0) return '';
  return chain
    .map((c) => `${c.keyLabel} (${c.maskedKey ?? '***'}): ${c.reason}`)
    .join('; ');
}

/** Non-streaming execution with sticky winner, EWMA latency tracking, and instant multi-key / multi-provider failover. */
export async function executeTextWithRouter(
  env: AiRouterEnv,
  pool: ResolvedPool,
  req: UnifiedAiRequest,
): Promise<UnifiedTextResult> {
  await syncHealthFromKv(env);
  const allowedProviders = req.allowedProviders && req.allowedProviders.length > 0
    ? req.allowedProviders
    : undefined;
  const isStrictGemini = Boolean(allowedProviders?.length === 1 && allowedProviders[0] === 'gemini');
  const poolLabel = formatAllowedPoolLabel(allowedProviders);
  const canUseEmergency = !allowedProviders && (req.allowEmergencyFallback ?? pool.prefs.allowEmergencyFallback);

  const candidates = selectCandidates(pool, {
    capabilities: req.capabilities ?? ['text'],
    preferredProvider: allowedProviders ? undefined : req.preferredProvider,
    allowedProviders,
    strictProvider: req.strictProvider ?? Boolean(allowedProviders),
    allowFailover: req.allowFailover,
    allowEmergencyFallback: false,
    strategyOverride: req.strategyOverride,
  });
  const emergencyCandidates = canUseEmergency
    ? selectCandidates(pool, {
        capabilities: req.capabilities ?? ['text'],
        preferredProvider: req.preferredProvider,
        allowFailover: true,
        allowEmergencyFallback: true,
        onlyTier: 3,
        strategyOverride: req.strategyOverride,
      })
    : [];

  if (candidates.length === 0 && emergencyCandidates.length === 0) {
    const cd = getPoolNextCooldownInfo(pool, req.capabilities ?? ['text'], allowedProviders, allowedProviders ? undefined : 2);
    if (cd.coolingCount > 0 && cd.retryAfterSec !== null) {
      throw new AdapterHttpError(
        `Все ключи ${poolLabel} в RPM-паузе. Повторите через ${cd.retryAfterSec} сек.`,
        429,
        new Headers({ 'retry-after': String(cd.retryAfterSec) }),
        cd.retryAfterSec,
        false,
      );
    }
    if (cd.allDailyExhausted) {
      throw new AdapterHttpError(
        isStrictGemini
          ? 'Дневная квота исчерпана на всех активных ключах Google Gemini. Добавьте резервный AIza-ключ в «Настройки → Провайдеры ИИ» (подмена другим провайдером для сканеров запрещена).'
          : 'Дневная квота исчерпана на всех активных ключах. Добавьте резервный ключ/провайдер в «Настройки → Провайдеры ИИ».',
        429,
        null,
        null,
        true,
      );
    }
    throw new AdapterHttpError(
      isStrictGemini
        ? 'Нет доступных здоровых ключей Google Gemini (GEMINI_API_KEYS / AIza...). Для сканеров здоровья разрешён строго Google Gemini.'
        : 'Нет доступных здоровых API-ключей в Эшелонах 1–2 (проверьте «Настройки → Провайдеры ИИ-агентов и Ping»).',
      503,
    );
  }

  const failoverChain: FailoverAttemptLog[] = [];
  let lastError: AdapterHttpError | null = null;

  const tryList = async (
    list: ResolvedKeySlot[],
  ): Promise<{ result: UnifiedTextResult | null; lastError: AdapterHttpError | null }> => {
    let passError: AdapterHttpError | null = null;
    for (const slot of list) {
      if (allowedProviders && !allowedProviders.includes(slot.provider)) continue;
      const attemptStart = Date.now();
      const expectedUrl = getSlotEndpointUrl(slot);
      try {
        const out = await dispatchSingle(slot, req);
        const totalMs = Date.now() - attemptStart;
        recordKeySuccess(slot, totalMs, out.ttfbMs, out.headers);
        return {
          result: {
            text: out.text,
            meta: buildRouteMeta(slot, totalMs, out.ttfbMs, failoverChain, req.strategyOverride ?? pool.prefs.strategy, out.endpointUrl ?? expectedUrl),
          },
          lastError: null,
        };
      } catch (err) {
        const details = extractErrorDetails(err);
        const attemptMs = Date.now() - attemptStart;
        const recorded = recordKeyFailure(slot, details.status, details.message, attemptMs, details.headers, env);
        const waitSec = extractRetryAfterSec(details.headers, details.message);
        failoverChain.push({
          provider: slot.provider,
          keyId: slot.keyId,
          keyLabel: slot.label,
          maskedKey: maskApiKey(slot.apiKey),
          model: slot.model,
          endpointUrl: expectedUrl,
          status: details.status,
          reason: recorded.reason,
          latencyMs: attemptMs,
        });
        passError = new AdapterHttpError(details.message, details.status, details.headers, waitSec);
        if (!recorded.retryable || req.signal?.aborted) break;
      }
    }
    return { result: null, lastError: passError };
  };

  if (candidates.length > 0) {
    const primaryPass = await tryList(candidates);
    if (primaryPass.result) return primaryPass.result;
    lastError = primaryPass.lastError;
  }

  // Tier 3 (Emergency-Only): activate ONLY if ALL Tier 1 & Tier 2 keys failed/unavailable.
  if (emergencyCandidates.length > 0 && !req.signal?.aborted) {
    console.warn('[aiRouter] ⚠ Аварийный режим: все ключи Эшелона 1 и 2 недоступны, переключаемся на Эшелон 3.');
    const emergencyPass = await tryList(emergencyCandidates);
    if (emergencyPass.result) return emergencyPass.result;
    if (emergencyPass.lastError) lastError = emergencyPass.lastError;
  }

  if (lastError?.status === 429) {
    const cd = getPoolNextCooldownInfo(pool, req.capabilities ?? ['text'], allowedProviders);
    const effectiveWait = cd.retryAfterSec ?? lastError.retryAfterSec;
    const summary = formatFailoverSummary(failoverChain);
    throw new AdapterHttpError(
      isStrictGemini && summary ? `Пул Google Gemini временно ограничен (429): ${summary}` : lastError.message,
      429,
      effectiveWait ? new Headers({ 'retry-after': String(effectiveWait) }) : lastError.headers,
      effectiveWait,
      cd.allDailyExhausted,
    );
  }
  const summary = isStrictGemini ? formatFailoverSummary(failoverChain) : '';
  throw (summary ? new AdapterHttpError(`Ошибка пула Google Gemini: ${summary}`, lastError?.status ?? 503, lastError?.headers ?? null) : lastError)
    ?? new AdapterHttpError(`Все ключи ${poolLabel} завершились ошибкой.`, 503);
}

/**
 * Streaming execution with pre-first-byte failover:
 * If a key fails with 429/401/402/503/timeout before emitting any text byte,
 * the router puts it into cooldown and switches to the next healthy key/provider transparently.
 */
export async function streamTextWithRouter(
  env: AiRouterEnv,
  pool: ResolvedPool,
  req: UnifiedAiRequest,
  onEvent: (event: UnifiedStreamEvent) => void,
): Promise<UnifiedTextResult> {
  await syncHealthFromKv(env);
  const allowedProviders = req.allowedProviders && req.allowedProviders.length > 0
    ? req.allowedProviders
    : undefined;
  const isStrictGemini = Boolean(allowedProviders?.length === 1 && allowedProviders[0] === 'gemini');
  const poolLabel = formatAllowedPoolLabel(allowedProviders);
  const maxCooldownWaitSec = req.maxCooldownWaitSec ?? (req.strictProvider && isStrictGemini ? 40 : 0);
  const canUseEmergency = !allowedProviders && (req.allowEmergencyFallback ?? pool.prefs.allowEmergencyFallback);

  let candidates = selectCandidates(pool, {
    capabilities: req.capabilities ?? ['text'],
    preferredProvider: allowedProviders ? undefined : req.preferredProvider,
    allowedProviders,
    strictProvider: req.strictProvider ?? Boolean(allowedProviders),
    allowFailover: req.allowFailover,
    allowEmergencyFallback: false,
    strategyOverride: req.strategyOverride,
  });

  if (candidates.length === 0) {
    const cd = getPoolNextCooldownInfo(pool, req.capabilities ?? ['text'], allowedProviders, allowedProviders ? undefined : 1);
    if (cd.coolingCount > 0 && cd.retryAfterSec !== null && maxCooldownWaitSec > 0 && cd.retryAfterSec <= maxCooldownWaitSec && !req.signal?.aborted) {
      onEvent({
        type: 'status',
        message: `Все ключи ${isStrictGemini ? poolLabel : 'Эшелона 1 (Gemini)'} в короткой RPM-паузе — ждём ${cd.retryAfterSec} сек…`,
      });
      await sleepAbortable(cd.retryAfterSec * 1000 + 250, req.signal);
      candidates = selectCandidates(pool, {
        capabilities: req.capabilities ?? ['text'],
        preferredProvider: allowedProviders ? undefined : req.preferredProvider,
        allowedProviders,
        strictProvider: req.strictProvider ?? Boolean(allowedProviders),
        allowFailover: req.allowFailover,
        allowEmergencyFallback: false,
        strategyOverride: req.strategyOverride,
      });
    }
  }

  const getEmergencyCandidates = () =>
    canUseEmergency
      ? selectCandidates(pool, {
          capabilities: req.capabilities ?? ['text'],
          preferredProvider: req.preferredProvider,
          allowFailover: true,
          allowEmergencyFallback: true,
          onlyTier: 3,
          strategyOverride: req.strategyOverride,
        })
      : [];

  let emergencyCandidates = candidates.length === 0 ? getEmergencyCandidates() : [];

  if (candidates.length === 0 && emergencyCandidates.length === 0) {
    const cd = getPoolNextCooldownInfo(pool, req.capabilities ?? ['text'], allowedProviders, allowedProviders ? undefined : 2);
    if (cd.coolingCount > 0 && cd.retryAfterSec !== null) {
      throw new AdapterHttpError(
        `Все ключи ${poolLabel} в RPM-паузе. Повторите через ${cd.retryAfterSec} сек.`,
        429,
        new Headers({ 'retry-after': String(cd.retryAfterSec) }),
        cd.retryAfterSec,
        false,
      );
    }
    if (cd.allDailyExhausted) {
      throw new AdapterHttpError(
        isStrictGemini
          ? 'Дневная квота исчерпана на всех активных ключах Google Gemini. Добавьте резервный AIza-ключ в «Настройки → Провайдеры ИИ» (подмена другим провайдером для сканеров запрещена).'
          : 'Дневная квота исчерпана на всех активных ключах. Добавьте резервный ключ/провайдер в «Настройки → Провайдеры ИИ».',
        429,
        null,
        null,
        true,
      );
    }
    throw new AdapterHttpError(
      isStrictGemini
        ? 'Нет доступных здоровых ключей Google Gemini (GEMINI_API_KEYS / AIza...). Для сканеров здоровья разрешён строго Google Gemini.'
        : 'Нет доступных здоровых API-ключей в Эшелонах 1–2 (проверьте «Настройки → Провайдеры ИИ-агентов и Ping»).',
      503,
    );
  }

  const failoverChain: FailoverAttemptLog[] = [];
  let waitedAfterFail = false;

  const tryCandidates = async (
    list: ResolvedKeySlot[],
  ): Promise<{ result: UnifiedTextResult | null; lastError: AdapterHttpError | null }> => {
    let passError: AdapterHttpError | null = null;
    for (let i = 0; i < list.length; i += 1) {
      const slot = list[i];
      if (allowedProviders && !allowedProviders.includes(slot.provider)) continue;
      const attemptStart = Date.now();
      const expectedUrl = getSlotEndpointUrl(slot);
      const maskedKey = maskApiKey(slot.apiKey);
      const slotTier = slot.tier ?? 1;
      const isEmergency = slotTier === 3;
      let emittedAnyText = false;

      onEvent({
        type: 'status',
        emergencyMode: isEmergency,
        attempt: {
          provider: slot.provider,
          keyLabel: slot.label,
          maskedKey,
          model: slot.model,
          tier: slotTier,
          emergencyMode: isEmergency,
        },
        message: isEmergency
          ? `⚠ Аварийный режим (Эшелон 3): ${PROVIDER_DESCRIPTORS[slot.provider].shortName} · ${slot.label} (${maskedKey})`
          : `${PROVIDER_DESCRIPTORS[slot.provider].shortName.toUpperCase()} · ${slot.label} (${maskedKey})`,
      });

      try {
        const out = await dispatchStream(
          slot,
          req,
          (delta) => {
            emittedAnyText = true;
            onEvent({ type: 'text', text: delta });
          },
          () => {
            onEvent({ type: 'thought' });
          },
        );
        const totalMs = Date.now() - attemptStart;
        recordKeySuccess(slot, totalMs, out.ttfbMs, out.headers);
        return {
          result: {
            text: out.text,
            meta: buildRouteMeta(slot, totalMs, out.ttfbMs, failoverChain, req.strategyOverride ?? pool.prefs.strategy, out.endpointUrl ?? expectedUrl),
          },
          lastError: null,
        };
      } catch (err) {
        const details = extractErrorDetails(err);
        const attemptMs = Date.now() - attemptStart;
        const recorded = recordKeyFailure(slot, details.status, details.message, attemptMs, details.headers, env);
        const waitSec = extractRetryAfterSec(details.headers, details.message);
        failoverChain.push({
          provider: slot.provider,
          keyId: slot.keyId,
          keyLabel: slot.label,
          maskedKey,
          model: slot.model,
          endpointUrl: expectedUrl,
          status: details.status,
          reason: recorded.reason,
          latencyMs: attemptMs,
        });
        passError = new AdapterHttpError(details.message, details.status, details.headers, waitSec);

        // Never mix partial output from two different providers/keys
        if (emittedAnyText || !recorded.retryable || req.signal?.aborted) break;

        const next = list[i + 1];
        if (next) {
          onEvent({
            type: 'failover',
            failover: {
              fromProvider: slot.provider,
              fromKeyLabel: slot.label,
              reason: recorded.reason,
              toProvider: next.provider,
              toKeyLabel: next.label,
              toModel: next.model,
            },
            attempt: {
              provider: next.provider,
              keyLabel: next.label,
              maskedKey: maskApiKey(next.apiKey),
              model: next.model,
              tier: next.tier ?? 1,
              emergencyMode: (next.tier ?? 1) === 3,
            },
          });
        }
      }
    }
    return { result: null, lastError: passError };
  };

  let lastError: AdapterHttpError | null = null;
  if (candidates.length > 0) {
    const firstPass = await tryCandidates(candidates);
    if (firstPass.result) return firstPass.result;
    lastError = firstPass.lastError;
  }

  // For strict Gemini-only scans: if all Gemini keys hit a short RPM cooldown (<= maxCooldownWaitSec), wait once and retry Gemini ONLY.
  if (!waitedAfterFail && maxCooldownWaitSec > 0 && lastError?.status === 429 && !req.signal?.aborted) {
    const cd = getPoolNextCooldownInfo(pool, req.capabilities ?? ['text'], allowedProviders, allowedProviders ? undefined : 1);
    if (cd.coolingCount > 0 && !cd.allDailyExhausted && cd.retryAfterSec !== null && cd.retryAfterSec <= maxCooldownWaitSec) {
      waitedAfterFail = true;
      onEvent({
        type: 'status',
        message: `Все ключи ${isStrictGemini ? poolLabel : 'Эшелона 1 (Gemini)'} в RPM-паузе (429) — ждём ${cd.retryAfterSec} сек и повторяем…`,
      });
      await sleepAbortable(cd.retryAfterSec * 1000 + 250, req.signal);
      const retryCandidates = selectCandidates(pool, {
        capabilities: req.capabilities ?? ['text'],
        preferredProvider: allowedProviders ? undefined : req.preferredProvider,
        allowedProviders,
        strictProvider: req.strictProvider ?? Boolean(allowedProviders),
        allowFailover: req.allowFailover,
        allowEmergencyFallback: false,
        strategyOverride: req.strategyOverride,
      });
      if (retryCandidates.length > 0) {
        const secondPass = await tryCandidates(retryCandidates);
        if (secondPass.result) return secondPass.result;
        if (secondPass.lastError) lastError = secondPass.lastError;
      }
    }
  }

  // Tier 3 (Emergency-Only): activate ONLY after ALL Tier 1 & Tier 2 keys are exhausted/failed.
  if (canUseEmergency && !req.signal?.aborted) {
    if (emergencyCandidates.length === 0) emergencyCandidates = getEmergencyCandidates();
    if (emergencyCandidates.length > 0) {
      console.warn('[aiRouter] ⚠ Аварийный режим: все ключи Эшелона 1 и 2 недоступны, переключаемся на Эшелон 3.');
      onEvent({
        type: 'status',
        emergencyMode: true,
        message: `⚠ Аварийный режим: основные ключи (Эшелоны 1–2) исчерпаны, пробуем резерв (${PROVIDER_DESCRIPTORS[emergencyCandidates[0].provider].shortName})…`,
      });
      const emergencyPass = await tryCandidates(emergencyCandidates);
      if (emergencyPass.result) return emergencyPass.result;
      if (emergencyPass.lastError) lastError = emergencyPass.lastError;
    }
  }

  if (lastError?.status === 429) {
    const cd = getPoolNextCooldownInfo(pool, req.capabilities ?? ['text'], allowedProviders);
    const effectiveWait = cd.retryAfterSec ?? lastError.retryAfterSec;
    const summary = formatFailoverSummary(failoverChain);
    throw new AdapterHttpError(
      isStrictGemini && summary ? `Пул Google Gemini временно ограничен (429): ${summary}` : lastError.message,
      429,
      effectiveWait ? new Headers({ 'retry-after': String(effectiveWait) }) : lastError.headers,
      effectiveWait,
      cd.allDailyExhausted,
    );
  }
  const summary = isStrictGemini ? formatFailoverSummary(failoverChain) : '';
  throw (summary ? new AdapterHttpError(`Ошибка пула Google Gemini: ${summary}`, lastError?.status ?? 503, lastError?.headers ?? null) : lastError)
    ?? new AdapterHttpError(`Все ключи ${poolLabel} завершились ошибкой.`, 503);
}

/** Fetches live balance / quota info for providers that expose a dedicated endpoint (Tooken Club, OpenRouter). */
export async function checkBalanceForSlot(slot: ResolvedKeySlot): Promise<Partial<RateLimitInfo> | null> {
  const fetcher = getFetch();
  const timeout = createTimeoutSignal(6000);
  try {
    const guarded = enforceKeyPrefixRouting(slot.provider, slot.apiKey, slot.baseUrl);
    if (guarded.provider === 'tooken') {
      const base = guarded.baseUrl.replace(/\/+$/, '');
      const res = await fetcher(`${base}/balance`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${slot.apiKey}` },
        signal: timeout.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Record<string, unknown>;
      const balanceRaw =
        typeof data.balance === 'number' ? data.balance
          : typeof data.balance_usd === 'number' ? data.balance_usd
            : typeof (data.data as { balance?: unknown } | undefined)?.balance === 'number'
              ? (data.data as { balance: number }).balance
              : typeof data.credits === 'number' ? data.credits
                : null;
      const extra: Partial<RateLimitInfo> = {
        balanceUsd: balanceRaw !== null && Number.isFinite(balanceRaw) ? Number(balanceRaw.toFixed(4)) : null,
        quotaLabel: balanceRaw !== null ? `$${balanceRaw.toFixed(2)}` : null,
        updatedAt: Date.now(),
      };
      const rec = getOrCreateHealth(slot.keyId, slot.provider);
      updateRateLimitsFromHeaders(rec, res.headers, extra);
      return extra;
    }

    if (guarded.provider === 'openrouter') {
      const res = await fetcher('https://openrouter.ai/api/v1/auth/key', {
        method: 'GET',
        headers: { Authorization: `Bearer ${slot.apiKey}` },
        signal: timeout.signal,
      });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        data?: {
          limit?: number | null;
          limit_remaining?: number | null;
          usage?: number | null;
          is_free_tier?: boolean;
          rate_limit?: { requests?: number; interval?: string };
        };
      };
      const d = body.data;
      if (!d) return null;
      const extra: Partial<RateLimitInfo> = {
        balanceUsd: typeof d.limit_remaining === 'number' ? Number(d.limit_remaining.toFixed(4)) : null,
        creditsUsedUsd: typeof d.usage === 'number' ? Number(d.usage.toFixed(4)) : null,
        dailyLimit: typeof d.rate_limit?.requests === 'number' ? d.rate_limit.requests : (d.is_free_tier ? 50 : null),
        quotaLabel: typeof d.limit_remaining === 'number'
          ? `$${d.limit_remaining.toFixed(2)} остаток`
          : d.is_free_tier ? 'Free Tier (50 req/day)' : 'Active',
        updatedAt: Date.now(),
      };
      const rec = getOrCreateHealth(slot.keyId, slot.provider);
      updateRateLimitsFromHeaders(rec, res.headers, extra);
      return extra;
    }
    return null;
  } catch {
    return null;
  } finally {
    timeout.cleanup();
  }
}

/** Fetches live model IDs from provider `/models` endpoint. */
export async function fetchModelsForSlot(slot: ResolvedKeySlot): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const guarded = enforceKeyPrefixRouting(slot.provider, slot.apiKey, slot.baseUrl);
  const desc = PROVIDER_DESCRIPTORS[guarded.provider];
  const fetcher = getFetch();
  const timeout = createTimeoutSignal(7000);
  try {
    if (guarded.provider === 'gemini') {
      const res = await fetcher('https://generativelanguage.googleapis.com/v1beta/models', {
        method: 'GET',
        headers: { 'x-goog-api-key': slot.apiKey },
        signal: timeout.signal,
      });
      if (!res.ok) return { ok: false, models: desc.suggestedModels, error: `HTTP ${res.status}` };
      const json = (await res.json()) as { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }> };
      const list = (json.models ?? [])
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
        .filter((name) => name.length > 0 && !/embedding|imagen|aqa|bison/i.test(name));
      return { ok: true, models: list.length > 0 ? Array.from(new Set([...desc.suggestedModels, ...list])).slice(0, 60) : desc.suggestedModels };
    }

    if (guarded.provider === 'cloudflare') {
      return { ok: true, models: desc.suggestedModels };
    }

    if (guarded.provider === 'cohere') {
      const res = await fetcher('https://api.cohere.com/v1/models', {
        method: 'GET',
        headers: { Authorization: `Bearer ${slot.apiKey}` },
        signal: timeout.signal,
      });
      if (!res.ok) return { ok: false, models: desc.suggestedModels, error: `HTTP ${res.status}` };
      const json = (await res.json()) as { models?: Array<{ name?: string }> };
      const list = (json.models ?? []).map((m) => m.name ?? '').filter(Boolean);
      return { ok: true, models: list.length > 0 ? Array.from(new Set(list)).slice(0, 60) : desc.suggestedModels };
    }

    const url = `${guarded.baseUrl.replace(/\/+$/, '')}/models`;
    const headers: Record<string, string> = { Authorization: `Bearer ${slot.apiKey}` };
    const res = await fetcher(url, { method: 'GET', headers, signal: timeout.signal });
    if (!res.ok) return { ok: false, models: desc.suggestedModels, error: `HTTP ${res.status}` };
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const list = (json.data ?? []).map((m) => m.id ?? '').filter(Boolean);
    return { ok: true, models: list.length > 0 ? Array.from(new Set(list)).slice(0, 120) : desc.suggestedModels };
  } catch (err) {
    return {
      ok: false,
      models: desc.suggestedModels,
      error: err instanceof Error ? err.message : 'Не удалось получить список моделей',
    };
  } finally {
    timeout.cleanup();
  }
}

/** Lightweight active ping for a single key slot: measures real latency and refreshes health + balance. */
export async function pingKeySlot(slot: ResolvedKeySlot, env?: AiRouterEnv): Promise<KeyProbeResult> {
  const startedAt = Date.now();
  const fetcher = getFetch();
  const timeout = createTimeoutSignal(7500);

  try {
    if (slot.provider === 'gemini') {
      const res = await fetcher('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
        method: 'GET',
        headers: { 'x-goog-api-key': slot.apiKey },
        signal: timeout.signal,
      });
      const latencyMs = Date.now() - startedAt;
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const msg = res.status === 401 || res.status === 400 ? 'Неверный API-ключ Gemini' : `HTTP ${res.status}: ${body.slice(0, 120)}`;
        recordKeyFailure(slot, res.status, msg, latencyMs, res.headers, env);
        return { ok: false, keyId: slot.keyId, provider: slot.provider, label: slot.label, model: slot.model, latencyMs, status: res.status, error: msg };
      }
      const rec = recordKeySuccess(slot, latencyMs, latencyMs, res.headers);
      return {
        ok: true,
        keyId: slot.keyId,
        provider: slot.provider,
        label: slot.label,
        model: slot.model,
        latencyMs,
        status: 200,
        remainingRequests: rec.rateLimitInfo?.remainingRequests ?? null,
        remainingTokens: rec.rateLimitInfo?.remainingTokens ?? null,
      };
    }

    if (slot.provider === 'cloudflare') {
      if (slot.cfBinding) {
        const latencyMs = Date.now() - startedAt;
        recordKeySuccess(slot, Math.max(latencyMs, 1), Math.max(latencyMs, 1));
        return {
          ok: true,
          keyId: slot.keyId,
          provider: slot.provider,
          label: slot.label,
          model: slot.model,
          latencyMs: Math.max(latencyMs, 1),
          status: 200,
          quotaLabel: 'Binding active',
        };
      }
      if (!slot.accountId) {
        const msg = 'Не задан CF_ACCOUNT_ID';
        recordKeyFailure(slot, 401, msg, Date.now() - startedAt, null, env);
        return { ok: false, keyId: slot.keyId, provider: slot.provider, label: slot.label, model: slot.model, latencyMs: null, status: 401, error: msg };
      }
      const res = await fetcher(`${slot.baseUrl}/accounts/${encodeURIComponent(slot.accountId)}/ai/models/search?per_page=1`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${slot.apiKey}` },
        signal: timeout.signal,
      });
      const latencyMs = Date.now() - startedAt;
      if (!res.ok) {
        const msg = res.status === 401 ? 'Ошибка авторизации CF AI (401)' : `HTTP ${res.status}`;
        recordKeyFailure(slot, res.status, msg, latencyMs, res.headers, env);
        return { ok: false, keyId: slot.keyId, provider: slot.provider, label: slot.label, model: slot.model, latencyMs, status: res.status, error: msg };
      }
      recordKeySuccess(slot, latencyMs, latencyMs, res.headers);
      return { ok: true, keyId: slot.keyId, provider: slot.provider, label: slot.label, model: slot.model, latencyMs, status: 200 };
    }

    const guarded = enforceKeyPrefixRouting(slot.provider, slot.apiKey, slot.baseUrl);
    const pingUrl = guarded.provider === 'cohere'
      ? 'https://api.cohere.com/v1/models?page_size=1'
      : `${guarded.baseUrl.replace(/\/+$/, '')}/models`;
    const res = await fetcher(pingUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${slot.apiKey}` },
      signal: timeout.signal,
    });
    const latencyMs = Date.now() - startedAt;
    const masked = maskApiKey(slot.apiKey);
    const diag = `[provider=${guarded.provider}] GET ${pingUrl} · key=${masked} · HTTP ${res.status} (${latencyMs}ms)`;
    if (!res.ok) {
      const msg = res.status === 401 ? `${diag} · Ошибка авторизации (401)` : diag;
      recordKeyFailure(slot, res.status, msg, latencyMs, res.headers, env);
      return { ok: false, keyId: slot.keyId, provider: guarded.provider, label: slot.label, maskedKey: masked, endpointUrl: pingUrl, model: slot.model, latencyMs, status: res.status, error: msg };
    }

    // Fetch live balance for Tooken Club / OpenRouter in parallel-safe post-check
    const balanceInfo = (guarded.provider === 'tooken' || guarded.provider === 'openrouter')
      ? await checkBalanceForSlot({ ...slot, provider: guarded.provider, baseUrl: guarded.baseUrl })
      : null;

    const rec = recordKeySuccess(slot, latencyMs, latencyMs, res.headers, balanceInfo ?? undefined);
    return {
      ok: true,
      keyId: slot.keyId,
      provider: guarded.provider,
      label: slot.label,
      maskedKey: masked,
      endpointUrl: pingUrl,
      model: slot.model,
      latencyMs,
      status: 200,
      balanceUsd: rec.rateLimitInfo?.balanceUsd ?? null,
      creditsUsedUsd: rec.rateLimitInfo?.creditsUsedUsd ?? null,
      dailyLimit: rec.rateLimitInfo?.dailyLimit ?? null,
      dailyRemaining: rec.rateLimitInfo?.dailyRemaining ?? null,
      quotaLabel: rec.rateLimitInfo?.quotaLabel ?? null,
      remainingRequests: rec.rateLimitInfo?.remainingRequests ?? null,
      remainingTokens: rec.rateLimitInfo?.remainingTokens ?? null,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const details = extractErrorDetails(err);
    recordKeyFailure(slot, details.status, details.message, latencyMs, details.headers, env);
    return {
      ok: false,
      keyId: slot.keyId,
      provider: slot.provider,
      label: slot.label,
      maskedKey: maskApiKey(slot.apiKey),
      endpointUrl: slot.baseUrl,
      model: slot.model,
      latencyMs,
      status: details.status,
      error: details.message,
    };
  } finally {
    timeout.cleanup();
  }
}
