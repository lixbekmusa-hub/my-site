/**
 * Multi-Key & Multi-Provider AI Router — Core Pool, Health Registry & Circuit Breaker.
 * Zero-waste latency-aware routing shared by Express `server.ts` and Cloudflare Workers.
 *
 * Security invariants:
 * - Server keys are NEVER returned raw to any caller or logged.
 * - `X-AI-Key-Overrides` is parsed in memory per request, never logged or persisted server-side.
 * - Custom Base URLs are strictly validated to public http(s) hosts (blocks private/loopback/link-local).
 */
import {
  ALL_PROVIDER_IDS,
  DEFAULT_PROVIDER_ORDER,
  FREE_FIRST_PROVIDER_ORDER,
  PROVIDER_DESCRIPTORS,
  isAiProviderId,
  isRoutingStrategy,
  type AiCapability,
  type AiOverridesHeaderPayload,
  type AiProviderId,
  type AiRouteMeta,
  type AiRoutingPreferencesPayload,
  type FailoverAttemptLog,
  type KeyHealthRecord,
  type KeyHealthStatus,
  type KeySourceKind,
  type MaskedKeySlot,
  type ProviderPoolSnapshot,
  type ProvidersApiResponse,
  type RateLimitInfo,
  type RoutingStrategy,
  type UserKeyOverrideEntry,
} from './aiTypes.ts';

export interface CloudflareAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface KvNamespaceLike {
  get(key: string, type?: 'json'): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface AiRouterEnv {
  [key: string]: unknown;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEYS?: string;
  GROQ_API_KEY?: string;
  GROQ_API_KEYS?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_API_KEYS?: string;
  TOOKEN_API_KEY?: string;
  TOOKEN_API_KEYS?: string;
  TOOKEN_BASE_URL?: string;
  GROQ_BASE_URL?: string;
  OPENROUTER_BASE_URL?: string;
  CF_AI_API_TOKEN?: string;
  CF_AI_API_TOKENS?: string;
  CF_ACCOUNT_ID?: string;
  NVIDIA_API_KEY?: string;
  NVIDIA_API_KEYS?: string;
  NVIDIA_BASE_URL?: string;
  COHERE_API_KEY?: string;
  COHERE_API_KEYS?: string;
  COHERE_BASE_URL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_API_KEYS?: string;
  OPENAI_BASE_URL?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_API_KEYS?: string;
  DEEPSEEK_BASE_URL?: string;
  AI?: CloudflareAiBinding;
  AI_HEALTH_KV?: KvNamespaceLike;
  API_ACCESS_TOKEN?: string;
}

export interface ResolvedKeySlot {
  keyId: string;
  provider: AiProviderId;
  label: string;
  apiKey: string;
  source: KeySourceKind;
  enabled: boolean;
  model: string;
  baseUrl: string;
  accountId?: string;
  cfBinding?: CloudflareAiBinding;
}

export interface ResolvedPool {
  slots: ResolvedKeySlot[];
  byProvider: Record<AiProviderId, ResolvedKeySlot[]>;
  prefs: {
    autoFailover: boolean;
    strategy: RoutingStrategy;
    providerOrder: AiProviderId[];
    selectedModels: Partial<Record<AiProviderId, string>>;
    disabledKeyIds: Set<string>;
    preferredProvider?: AiProviderId;
  };
  cfAiBinding: boolean;
  kvSyncEnabled: boolean;
}

interface RouterGlobalState {
  health: Map<string, KeyHealthRecord>;
  rrCursors: Map<AiProviderId, number>;
  lastKvPullAt: number;
}

const GLOBAL_STATE_KEY = '__netguard_ai_router_state_v1';
const MAX_OVERRIDES_HEADER_BYTES = 16_384;
const MAX_USER_KEYS_PER_REQUEST = 40;
const EWMA_ALPHA = 0.3;
const DEFAULT_COOLDOWN_MS = 30_000;
const DAILY_EXHAUSTED_MS = 60 * 60 * 1000; // 1h default with manual UI reset
const SHORT_OVERLOAD_MS = 12_000;
const SOFT_PRESSURE_MS = 20_000;
const KV_CACHE_KEY = 'ai_router_health_v1';
const KV_SYNC_TTL_SEC = 300;
const KV_MIN_PULL_INTERVAL_MS = 15_000;

export const AI_KEY_OVERRIDES_HEADER = 'x-ai-key-overrides';

function getGlobalState(): RouterGlobalState {
  const g = globalThis as unknown as Record<string, RouterGlobalState | undefined>;
  if (!g[GLOBAL_STATE_KEY]) {
    g[GLOBAL_STATE_KEY] = {
      health: new Map(),
      rrCursors: new Map(),
      lastKvPullAt: 0,
    };
  }
  return g[GLOBAL_STATE_KEY]!;
}

/** Masks an API key so only short non-sensitive prefix/suffix fragments are ever exposed to the UI. */
export function maskApiKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '—';
  if (trimmed === 'cf-binding') return 'binding:env.AI';
  if (trimmed.length <= 10) return `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}`;
  const prefixMatch = /^(tc_live_|tc_test_|sk-or-v1-|sk-proj-|nvapi-|gsk_|AIza|sk-|cfat_)/.exec(trimmed);
  const prefixLen = prefixMatch ? Math.min(prefixMatch[0].length, 8) : 4;
  return `${trimmed.slice(0, prefixLen)}...${trimmed.slice(-4)}`;
}

function maskAccountId(raw?: string): string | null {
  const s = raw?.trim();
  if (!s) return null;
  if (s.length <= 8) return `${s.slice(0, 2)}***`;
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

/** Validates user-supplied Base URL against SSRF (blocks loopback, RFC198, link-local, non-http(s)). */
export function isSafePublicBaseUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const h = parsed.hostname.toLowerCase().trim();
  if (
    !h
    || h === 'localhost'
    || h === '0.0.0.0'
    || h === '::1'
    || h.endsWith('.local')
    || h.endsWith('.internal')
    || h.startsWith('[::ffff:127.')
    || h.startsWith('[::ffff:10.')
    || h.startsWith('[::ffff:169.254.')
  ) {
    return false;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (
      a === 10
      || a === 127
      || a === 0
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
    ) {
      return false;
    }
  }
  return true;
}

/** Normalizes OpenAI-compatible Base URL (e.g. `https://tooken.club` -> `https://tooken.club/v1`). */
export function normalizeProviderBaseUrl(provider: AiProviderId, rawUrl?: string): string {
  const desc = PROVIDER_DESCRIPTORS[provider];
  const candidate = rawUrl?.trim();
  if (!candidate || !isSafePublicBaseUrl(candidate)) return desc.defaultBaseUrl;
  const cleaned = candidate.replace(/\/+$/, '');
  if (provider === 'tooken' || provider === 'groq' || provider === 'openai' || provider === 'deepseek' || provider === 'nvidia') {
    if (!/\/v\d+(?:alpha|beta)?$/i.test(cleaned) && !cleaned.endsWith('/openai/v1')) {
      return `${cleaned}/v1`;
    }
  }
  if (provider === 'openrouter' && !cleaned.endsWith('/api/v1') && !cleaned.endsWith('/v1')) {
    return `${cleaned}/api/v1`;
  }
  if (provider === 'cohere' && !cleaned.endsWith('/v2') && !cleaned.endsWith('/v1')) {
    return `${cleaned}/v2`;
  }
  return cleaned;
}

/** Smart key-prefix detection so provider keys never get dispatched to the wrong upstream host. */
export function detectProviderByKeyPrefix(rawKey: string): {
  provider: AiProviderId;
  defaultBaseUrl: string;
} | null {
  const k = rawKey.trim();
  if (/^(tc_live_|tc_test_)/i.test(k)) {
    return { provider: 'tooken', defaultBaseUrl: PROVIDER_DESCRIPTORS.tooken.defaultBaseUrl };
  }
  if (/^sk-or-/i.test(k)) {
    return { provider: 'openrouter', defaultBaseUrl: PROVIDER_DESCRIPTORS.openrouter.defaultBaseUrl };
  }
  if (/^gsk_/i.test(k)) {
    return { provider: 'groq', defaultBaseUrl: PROVIDER_DESCRIPTORS.groq.defaultBaseUrl };
  }
  if (/^nvapi-/i.test(k)) {
    return { provider: 'nvidia', defaultBaseUrl: PROVIDER_DESCRIPTORS.nvidia.defaultBaseUrl };
  }
  if (/^AIza/i.test(k)) {
    return { provider: 'gemini', defaultBaseUrl: PROVIDER_DESCRIPTORS.gemini.defaultBaseUrl };
  }
  if (/^sk-proj-/i.test(k)) {
    return { provider: 'openai', defaultBaseUrl: PROVIDER_DESCRIPTORS.openai.defaultBaseUrl };
  }
  return null;
}

/**
 * Last-line-of-defense routing guardrail: ensures a key like `tc_live_...` can NEVER be sent
 * to `https://api.openai.com/v1` even if placed in `OPENAI_API_KEY` or the wrong Settings card.
 */
export function enforceKeyPrefixRouting(
  provider: AiProviderId,
  apiKey: string,
  requestedBaseUrl?: string,
): { provider: AiProviderId; baseUrl: string; redirectedFrom?: AiProviderId } {
  const detected = detectProviderByKeyPrefix(apiKey);
  const explicitCustom = requestedBaseUrl?.trim();
  const hasExplicitNonDefaultProxy = Boolean(
    explicitCustom
    && isSafePublicBaseUrl(explicitCustom)
    && !/^https?:\/\/api\.openai\.com\b/i.test(explicitCustom),
  );

  // If the key unequivocally belongs to another provider and the target is default/api.openai.com, redirect it!
  if (detected && detected.provider !== provider) {
    // Allow explicit non-OpenAI custom proxy URLs for OpenAI-compatible keys (except AIza which must hit Gemini).
    if (detected.provider !== 'gemini' && hasExplicitNonDefaultProxy && explicitCustom) {
      return {
        provider,
        baseUrl: normalizeProviderBaseUrl(provider, explicitCustom),
      };
    }
    // Always protect Tooken/OpenRouter/Groq/NVIDIA/Gemini keys from hitting the wrong official host
    return {
      provider: detected.provider,
      baseUrl: detected.defaultBaseUrl,
      redirectedFrom: provider,
    };
  }

  return {
    provider,
    baseUrl: normalizeProviderBaseUrl(provider, explicitCustom),
  };
}

/** Prevents leaking another provider's model ID (e.g. `gemini-helium` to OpenAI/Groq) and picks vision model when needed. */
export function resolveSafeModelForSlot(
  provider: AiProviderId,
  requestedModel: string | undefined,
  capabilities: AiCapability[] = ['text'],
): string {
  const desc = PROVIDER_DESCRIPTORS[provider];
  const needsVision = capabilities.includes('vision');
  const trimmed = requestedModel?.trim() || '';

  const isForeignModel = Boolean(trimmed) && (
    (provider !== 'gemini' && provider !== 'tooken' && provider !== 'openrouter' && /^gemini-/i.test(trimmed))
    || (provider !== 'cloudflare' && trimmed.startsWith('@cf/'))
    || (provider !== 'cohere' && /^command-(a|r)/i.test(trimmed))
    || (provider === 'openai' && /^(gemini-|@cf\/|llama-|deepseek-|command-)/i.test(trimmed))
    || (provider === 'groq' && /^gemini-/i.test(trimmed))
    || (provider === 'deepseek' && !/deepseek/i.test(trimmed))
  );

  if (needsVision && desc.defaultVisionModel) {
    if (!trimmed || isForeignModel) return desc.defaultVisionModel;
    // Groq text defaults (gpt-oss / llama-3.3 / qwen3) do NOT accept image_url — auto-switch to vision model.
    if (provider === 'groq' && !/(vision|vl|scout|maverick|llama-4)/i.test(trimmed)) {
      return desc.defaultVisionModel;
    }
    if (provider === 'openrouter' && !/(gemma-3|vl|vision|gemini|gpt-4o|claude-3|llama-4)/i.test(trimmed)) {
      return desc.defaultVisionModel;
    }
  }

  if (!trimmed || isForeignModel) return desc.defaultModel;
  return trimmed;
}

/** Splits comma-, semicolon-, or newline-separated secret strings into deduplicated clean keys. */
export function splitKeyList(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const out: string[] = [];
  for (const part of raw.split(/[\r\n,;]+/)) {
    const cleaned = part.trim().replace(/^["']|["']$/g, '').trim();
    if (cleaned.length >= 6) out.push(cleaned);
  }
  return out;
}

function collectServerKeysForProvider(env: AiRouterEnv, provider: AiProviderId): string[] {
  const desc = PROVIDER_DESCRIPTORS[provider];
  const found: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (k: string) => {
    if (!k || seen.has(k)) return;
    seen.add(k);
    found.push(k);
  };

  for (const k of splitKeyList(env[desc.envPlural])) pushUnique(k);
  for (const k of splitKeyList(env[desc.envSingle])) pushUnique(k);
  for (let i = 1; i <= 20; i += 1) {
    for (const k of splitKeyList(env[`${desc.envSingle}_${i}`])) pushUnique(k);
  }
  return found;
}

function decodeBase64Utf8(raw: string): string | null {
  try {
    const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const binary = atob(normalized + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** Parses optional `X-AI-Key-Overrides` header safely without ever throwing or logging secrets. */
export function parseOverridesHeader(request?: Request): AiOverridesHeaderPayload {
  if (!request) return {};
  const raw = request.headers.get(AI_KEY_OVERRIDES_HEADER)?.trim();
  if (!raw || raw.length > MAX_OVERRIDES_HEADER_BYTES) return {};

  const jsonText = raw.startsWith('{') ? raw : decodeBase64Utf8(raw);
  if (!jsonText) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object') return {};

  const obj = parsed as { keys?: unknown; prefs?: unknown };
  const keys: UserKeyOverrideEntry[] = [];
  if (Array.isArray(obj.keys)) {
    for (const item of obj.keys.slice(0, MAX_USER_KEYS_PER_REQUEST)) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      if (!isAiProviderId(entry.provider)) continue;
      const apiKey = typeof entry.apiKey === 'string' ? entry.apiKey.trim() : '';
      if (apiKey.length < 6) continue;
      const id = typeof entry.id === 'string' && entry.id.trim()
        ? entry.id.trim().slice(0, 64).replace(/[^a-zA-Z0-9_.:-]/g, '')
        : `k_${keys.length + 1}`;
      const label = typeof entry.label === 'string' ? entry.label.trim().slice(0, 48) : undefined;
      const baseUrl = typeof entry.baseUrl === 'string' ? entry.baseUrl.trim().slice(0, 200) : undefined;
      const model = typeof entry.model === 'string' ? entry.model.trim().slice(0, 120) : undefined;
      const accountId = typeof entry.accountId === 'string' ? entry.accountId.trim().slice(0, 80) : undefined;
      const enabled = entry.enabled !== false;
      keys.push({ id, provider: entry.provider, apiKey, label, baseUrl, model, accountId, enabled });
    }
  }

  let prefs: AiRoutingPreferencesPayload | undefined;
  if (obj.prefs && typeof obj.prefs === 'object') {
    const p = obj.prefs as Record<string, unknown>;
    const rawOrder = Array.isArray(p.providerOrder) ? p.providerOrder.filter(isAiProviderId) : undefined;
    const rawSelected: Partial<Record<AiProviderId, string>> = {};
    if (p.selectedModels && typeof p.selectedModels === 'object') {
      for (const [k, v] of Object.entries(p.selectedModels as Record<string, unknown>)) {
        if (isAiProviderId(k) && typeof v === 'string' && v.trim()) {
          rawSelected[k] = v.trim().slice(0, 120);
        }
      }
    }
    const disabledKeyIds = Array.isArray(p.disabledKeyIds)
      ? p.disabledKeyIds.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 100)
      : undefined;

    prefs = {
      autoFailover: typeof p.autoFailover === 'boolean' ? p.autoFailover : undefined,
      strategy: isRoutingStrategy(p.strategy) ? p.strategy : undefined,
      providerOrder: rawOrder,
      selectedModels: rawSelected,
      disabledKeyIds,
      preferredProvider: isAiProviderId(p.preferredProvider) ? p.preferredProvider : undefined,
    };
  }

  return { keys, prefs };
}

function normalizeProviderOrder(raw?: AiProviderId[]): AiProviderId[] {
  const out: AiProviderId[] = [];
  const seen = new Set<AiProviderId>();
  if (raw) {
    for (const id of raw) {
      if (isAiProviderId(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  for (const id of DEFAULT_PROVIDER_ORDER) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Builds the complete merged key pool from Server Env + User Overrides (deduplicated). */
export function resolveKeyPool(env: AiRouterEnv, request?: Request, overridePayload?: AiOverridesHeaderPayload): ResolvedPool {
  const overrides = overridePayload ?? parseOverridesHeader(request);
  const rawPrefs = overrides.prefs ?? {};
  const disabledSet = new Set(rawPrefs.disabledKeyIds ?? []);
  const selectedModels = rawPrefs.selectedModels ?? {};
  const providerOrder = normalizeProviderOrder(rawPrefs.providerOrder);
  const strategy: RoutingStrategy = rawPrefs.strategy ?? 'min_latency';
  const autoFailover = rawPrefs.autoFailover !== false;

  const byProvider: Record<AiProviderId, ResolvedKeySlot[]> = {
    gemini: [],
    groq: [],
    openrouter: [],
    tooken: [],
    cloudflare: [],
    nvidia: [],
    cohere: [],
    openai: [],
    deepseek: [],
  };
  const slots: ResolvedKeySlot[] = [];
  const cfAccountId = typeof env.CF_ACCOUNT_ID === 'string' ? env.CF_ACCOUNT_ID.trim() : '';
  const hasCfBinding = Boolean(env.AI && typeof env.AI.run === 'function');

  for (const provider of ALL_PROVIDER_IDS) {
    const desc = PROVIDER_DESCRIPTORS[provider];
    const providerModel = selectedModels[provider]?.trim() || desc.defaultModel;
    const seenKeys = new Set<string>();

    // Native Cloudflare Workers AI binding (if available inside CF Worker runtime)
    if (provider === 'cloudflare' && hasCfBinding) {
      const keyId = 'binding:cloudflare#0';
      const slot: ResolvedKeySlot = {
        keyId,
        provider: 'cloudflare',
        label: 'CF Binding',
        apiKey: 'cf-binding',
        source: 'binding',
        enabled: !disabledSet.has(keyId),
        model: providerModel,
        baseUrl: desc.defaultBaseUrl,
        cfBinding: env.AI,
      };
      byProvider.cloudflare.push(slot);
      slots.push(slot);
    }

    // User-supplied keys (placed first inside each provider so user choice takes priority)
    const userEntries = (overrides.keys ?? []).filter((k) => k.provider === provider);
    userEntries.forEach((entry, idx) => {
      const guarded = enforceKeyPrefixRouting(provider, entry.apiKey, entry.baseUrl);
      if (guarded.redirectedFrom) {
        console.warn(
          `[aiRouter] Auto-redirected key ${maskApiKey(entry.apiKey)} from provider=${guarded.redirectedFrom} to provider=${guarded.provider} (${guarded.baseUrl})`,
        );
      }
      const targetProvider = guarded.provider;
      const keyId = `user:${targetProvider}:${entry.id}`;
      if (slots.some((s) => s.provider === targetProvider && s.apiKey === entry.apiKey)) return;
      const targetDesc = PROVIDER_DESCRIPTORS[targetProvider];
      const targetProviderModel = selectedModels[targetProvider]?.trim() || targetDesc.defaultModel;
      const rawModel = guarded.redirectedFrom ? targetProviderModel : (entry.model?.trim() || targetProviderModel);
      const model = resolveSafeModelForSlot(targetProvider, rawModel, ['text']);
      const slot: ResolvedKeySlot = {
        keyId,
        provider: targetProvider,
        label: entry.label?.trim() || (guarded.redirectedFrom ? `Auto (${targetDesc.shortName})` : `User #${idx + 1}`),
        apiKey: entry.apiKey,
        source: 'user',
        enabled: entry.enabled !== false && !disabledSet.has(keyId) && !disabledSet.has(`user:${provider}:${entry.id}`),
        model,
        baseUrl: guarded.baseUrl,
        accountId: entry.accountId?.trim() || cfAccountId || undefined,
      };
      byProvider[targetProvider].push(slot);
      slots.push(slot);
    });

    // Server keys from Cloudflare Secrets / .env (respects optional <PROVIDER>_BASE_URL, e.g. OPENAI_BASE_URL)
    const envBaseUrl = desc.envBaseUrl && typeof env[desc.envBaseUrl] === 'string'
      ? (env[desc.envBaseUrl] as string).trim()
      : undefined;
    const serverKeys = collectServerKeysForProvider(env, provider);
    serverKeys.forEach((apiKey, idx) => {
      const guarded = enforceKeyPrefixRouting(provider, apiKey, envBaseUrl);
      if (guarded.redirectedFrom) {
        console.warn(
          `[aiRouter] Auto-redirected server key ${maskApiKey(apiKey)} from provider=${guarded.redirectedFrom} to provider=${guarded.provider} (${guarded.baseUrl})`,
        );
      }
      const targetProvider = guarded.provider;
      if (seenKeys.has(`${targetProvider}:${apiKey}`) || slots.some((s) => s.provider === targetProvider && s.apiKey === apiKey)) {
        return;
      }
      seenKeys.add(`${targetProvider}:${apiKey}`);
      const targetDesc = PROVIDER_DESCRIPTORS[targetProvider];
      const targetProviderModel = selectedModels[targetProvider]?.trim() || targetDesc.defaultModel;
      const keyId = guarded.redirectedFrom
        ? `server:${targetProvider}#from_${guarded.redirectedFrom}_${idx + 1}`
        : `server:${targetProvider}#${idx + 1}`;
      const slot: ResolvedKeySlot = {
        keyId,
        provider: targetProvider,
        label: guarded.redirectedFrom ? `Key #${idx + 1} (auto)` : `Key #${idx + 1}`,
        apiKey,
        source: 'server',
        enabled: !disabledSet.has(keyId) && !disabledSet.has(`server:${provider}#${idx + 1}`),
        model: resolveSafeModelForSlot(targetProvider, targetProviderModel, ['text']),
        baseUrl: guarded.baseUrl,
        accountId: targetProvider === 'cloudflare' ? cfAccountId || undefined : undefined,
      };
      byProvider[targetProvider].push(slot);
      slots.push(slot);
    });
  }

  return {
    slots,
    byProvider,
    prefs: {
      autoFailover,
      strategy,
      providerOrder,
      selectedModels,
      disabledKeyIds: disabledSet,
      preferredProvider: rawPrefs.preferredProvider,
    },
    cfAiBinding: hasCfBinding,
    kvSyncEnabled: Boolean(env.AI_HEALTH_KV && typeof env.AI_HEALTH_KV.get === 'function'),
  };
}

/** Optional best-effort sync of cooldowns from Cloudflare KV when `AI_HEALTH_KV` binding exists. */
export async function syncHealthFromKv(env: AiRouterEnv): Promise<void> {
  const kv = env.AI_HEALTH_KV;
  if (!kv || typeof kv.get !== 'function') return;
  const state = getGlobalState();
  const now = Date.now();
  if (now - state.lastKvPullAt < KV_MIN_PULL_INTERVAL_MS) return;
  state.lastKvPullAt = now;
  try {
    const raw = (await kv.get(KV_CACHE_KEY, 'json')) as Record<string, KeyHealthRecord> | null;
    if (!raw || typeof raw !== 'object') return;
    for (const [keyId, rec] of Object.entries(raw)) {
      if (!rec || typeof rec !== 'object') continue;
      // Do NOT sync raw keys — only health metadata indexed by masked slot ID
      const existing = state.health.get(keyId);
      if (!existing || (rec.cooldownUntil > existing.cooldownUntil && rec.cooldownUntil > now)) {
        state.health.set(keyId, rec);
      }
    }
  } catch {
    // Non-fatal
  }
}

async function persistHealthToKv(env: AiRouterEnv): Promise<void> {
  const kv = env.AI_HEALTH_KV;
  if (!kv || typeof kv.put !== 'function') return;
  const state = getGlobalState();
  const obj: Record<string, KeyHealthRecord> = {};
  const now = Date.now();
  for (const [k, v] of state.health.entries()) {
    // Persist only server/binding key states (never user-specific IDs from client browsers)
    if (k.startsWith('user:')) continue;
    if (v.cooldownUntil > now || v.status === 'invalid' || v.ewmaLatencyMs !== null) {
      obj[k] = v;
    }
  }
  try {
    await kv.put(KV_CACHE_KEY, JSON.stringify(obj), { expirationTtl: KV_SYNC_TTL_SEC });
  } catch {
    // Non-fatal
  }
}

export function getOrCreateHealth(keyId: string, provider: AiProviderId): KeyHealthRecord {
  const state = getGlobalState();
  let rec = state.health.get(keyId);
  if (!rec) {
    rec = {
      keyId,
      provider,
      status: 'healthy',
      cooldownUntil: 0,
      ewmaLatencyMs: null,
      lastLatencyMs: null,
      lastTtfbMs: null,
      lastUsedAt: null,
      lastError: null,
      lastHttpStatus: null,
      consecutiveErrors: 0,
      successCount: 0,
      errorCount: 0,
      rateLimitInfo: null,
    };
    state.health.set(keyId, rec);
  }
  // Automatically expire elapsed cooldowns (but keep `invalid` until manual reset)
  if (
    (rec.status === 'cooldown' || rec.status === 'exhausted_daily')
    && rec.cooldownUntil > 0
    && Date.now() >= rec.cooldownUntil
  ) {
    rec.status = 'healthy';
    rec.cooldownUntil = 0;
  }
  return rec;
}

/** Parses Retry-After or Groq duration strings (`12s`, `1m30.5s`, `450ms`, HTTP-date, epoch sec). */
export function parseResetHeaderMs(raw: string | null | undefined, now = Date.now()): number | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // Plain numeric seconds (Retry-After: 42)
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (!Number.isFinite(num) || num <= 0) return null;
    if (num > 1_000_000_000) return Math.round(num * 1000); // epoch sec
    return now + Math.min(num * 1000, DAILY_EXHAUSTED_MS);
  }

  // Go/Groq duration syntax e.g. "2m59.56s", "7.66s", "500ms", "1h2m"
  let totalMs = 0;
  let matched = false;
  const durRe = /(\d+(?:\.\d+)?)(ms|h|m|s)/gi;
  let m: RegExpExecArray | null;
  while ((m = durRe.exec(s)) !== null) {
    matched = true;
    const val = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'ms') totalMs += val;
    else if (unit === 's') totalMs += val * 1000;
    else if (unit === 'm') totalMs += val * 60_000;
    else if (unit === 'h') totalMs += val * 3_600_000;
  }
  if (matched && totalMs > 0) {
    return now + Math.min(totalMs, DAILY_EXHAUSTED_MS);
  }

  const parsedDate = Date.parse(s);
  if (Number.isFinite(parsedDate) && parsedDate > now) {
    return Math.min(parsedDate, now + DAILY_EXHAUSTED_MS);
  }
  return null;
}

function parseIntHeader(headers: Headers | null | undefined, names: string[]): number | null {
  if (!headers) return null;
  for (const name of names) {
    const raw = headers.get(name);
    if (raw === null) continue;
    const num = Number(raw.trim());
    if (Number.isFinite(num) && num >= 0) return Math.floor(num);
  }
  return null;
}

/** Passively updates rate limit info from standard HTTP headers returned on every real AI call. */
export function updateRateLimitsFromHeaders(
  rec: KeyHealthRecord,
  headers: Headers | null | undefined,
  extra?: Partial<RateLimitInfo>,
): void {
  const now = Date.now();
  const prev = rec.rateLimitInfo;
  const remainingRequests = parseIntHeader(headers, [
    'x-ratelimit-remaining-requests',
    'x-ratelimit-remaining',
    'ratelimit-remaining',
  ]);
  const limitRequests = parseIntHeader(headers, [
    'x-ratelimit-limit-requests',
    'x-ratelimit-limit',
    'ratelimit-limit',
  ]);
  const remainingTokens = parseIntHeader(headers, [
    'x-ratelimit-remaining-tokens',
  ]);
  const limitTokens = parseIntHeader(headers, [
    'x-ratelimit-limit-tokens',
  ]);
  const resetReqMs = parseResetHeaderMs(
    headers?.get('x-ratelimit-reset-requests')
      ?? headers?.get('retry-after')
      ?? headers?.get('x-ratelimit-reset-tokens')
      ?? headers?.get('ratelimit-reset'),
    now,
  );

  if (
    remainingRequests === null
    && limitRequests === null
    && remainingTokens === null
    && limitTokens === null
    && resetReqMs === null
    && !extra
  ) {
    return;
  }

  rec.rateLimitInfo = {
    remainingRequests: remainingRequests ?? prev?.remainingRequests ?? null,
    limitRequests: limitRequests ?? prev?.limitRequests ?? null,
    remainingTokens: remainingTokens ?? prev?.remainingTokens ?? null,
    limitTokens: limitTokens ?? prev?.limitTokens ?? null,
    limitResetAt: resetReqMs ?? prev?.limitResetAt ?? null,
    balanceUsd: extra?.balanceUsd !== undefined ? extra.balanceUsd : (prev?.balanceUsd ?? null),
    creditsUsedUsd: extra?.creditsUsedUsd !== undefined ? extra.creditsUsedUsd : (prev?.creditsUsedUsd ?? null),
    dailyLimit: extra?.dailyLimit !== undefined ? extra.dailyLimit : (prev?.dailyLimit ?? null),
    dailyRemaining: extra?.dailyRemaining !== undefined ? extra.dailyRemaining : (prev?.dailyRemaining ?? null),
    quotaLabel: extra?.quotaLabel !== undefined ? extra.quotaLabel : (prev?.quotaLabel ?? null),
    updatedAt: now,
  };
}

export function recordKeySuccess(
  slot: ResolvedKeySlot,
  latencyMs: number,
  ttfbMs: number | null,
  headers?: Headers | null,
  extraRateLimit?: Partial<RateLimitInfo>,
): KeyHealthRecord {
  const rec = getOrCreateHealth(slot.keyId, slot.provider);
  const now = Date.now();
  const sample = Math.max(1, Math.round(ttfbMs ?? latencyMs));
  rec.ewmaLatencyMs = rec.ewmaLatencyMs === null
    ? sample
    : Math.round(rec.ewmaLatencyMs * (1 - EWMA_ALPHA) + sample * EWMA_ALPHA);
  rec.lastLatencyMs = Math.max(1, Math.round(latencyMs));
  rec.lastTtfbMs = ttfbMs !== null ? Math.max(1, Math.round(ttfbMs)) : null;
  rec.lastUsedAt = now;
  rec.lastError = null;
  rec.lastHttpStatus = 200;
  rec.consecutiveErrors = 0;
  rec.successCount += 1;
  rec.status = 'healthy';
  rec.cooldownUntil = 0;

  updateRateLimitsFromHeaders(rec, headers, extraRateLimit);

  // Preventive soft cooldown on nearly exhausted per-minute pools (e.g. Groq < 2 req or < 1000 tokens)
  const rl = rec.rateLimitInfo;
  if (
    rl
    && ((rl.remainingRequests !== null && rl.remainingRequests < 2)
      || (rl.remainingTokens !== null && rl.remainingTokens < 1000))
  ) {
    const until = rl.limitResetAt && rl.limitResetAt > now
      ? Math.min(rl.limitResetAt, now + 60_000)
      : now + SOFT_PRESSURE_MS;
    rec.status = 'cooldown';
    rec.cooldownUntil = until;
    rec.lastError = 'Превентивная пауза: лимит почти исчерпан';
  }

  return rec;
}

function isDailyQuotaMessage(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes('per day')
    || m.includes('rpd')
    || m.includes('daily')
    || m.includes('insufficient_quota')
    || m.includes('exceeded your current quota')
    || m.includes('insufficient balance')
    || m.includes('insufficient credits')
  );
}

export function classifyFailure(status: number | null, message: string): {
  healthStatus: KeyHealthStatus;
  retryable: boolean;
  reason: string;
} {
  const m = message.toLowerCase();
  if (status === 401 || m.includes('api_key_invalid') || m.includes('invalid api key') || m.includes('invalid_api_key')) {
    return { healthStatus: 'invalid', retryable: true, reason: '401 Invalid API Key' };
  }
  if (status === 402 || m.includes('insufficient balance') || m.includes('payment required') || m.includes('insufficient credits')) {
    return { healthStatus: 'exhausted_daily', retryable: true, reason: '402 Недостаточно баланса' };
  }
  if (status === 429 || m.includes('resource_exhausted') || m.includes('quotaexceeded') || m.includes('rate limit') || m.includes('too many requests')) {
    if (isDailyQuotaMessage(message)) {
      return { healthStatus: 'exhausted_daily', retryable: true, reason: '429 Дневная квота исчерпана' };
    }
    return { healthStatus: 'cooldown', retryable: true, reason: '429 Rate Limit' };
  }
  if (status === 403) {
    if (m.includes('quota') || m.includes('exhausted') || m.includes('limit') || m.includes('billing')) {
      return { healthStatus: 'exhausted_daily', retryable: true, reason: '403 Quota Exceeded' };
    }
    return { healthStatus: 'invalid', retryable: true, reason: '403 Auth/Access Denied' };
  }
  if (status === 503 || status === 529 || m.includes('overloaded') || m.includes('temporarily unavailable')) {
    return { healthStatus: 'cooldown', retryable: true, reason: `${status ?? 503} Overloaded` };
  }
  if (m.includes('abort') || m.includes('timeout') || m.includes('timed out') || status === 504 || status === 408) {
    return { healthStatus: 'cooldown', retryable: true, reason: 'Timeout / медленный TTFB' };
  }
  if (status !== null && status >= 500) {
    return { healthStatus: 'cooldown', retryable: true, reason: `HTTP ${status}` };
  }
  if (status === 404 && m.includes('model')) {
    // Model mismatch should allow failing over to another provider
    return { healthStatus: 'healthy', retryable: true, reason: 'Модель не найдена (404)' };
  }
  return { healthStatus: 'healthy', retryable: status === null, reason: status ? `HTTP ${status}` : message.slice(0, 80) };
}

export function recordKeyFailure(
  slot: ResolvedKeySlot,
  status: number | null,
  message: string,
  latencyMs: number,
  headers?: Headers | null,
  env?: AiRouterEnv,
): { rec: KeyHealthRecord; retryable: boolean; reason: string } {
  const rec = getOrCreateHealth(slot.keyId, slot.provider);
  const now = Date.now();
  const classification = classifyFailure(status, message);

  rec.lastUsedAt = now;
  rec.lastLatencyMs = Math.max(1, Math.round(latencyMs));
  rec.lastHttpStatus = status;
  rec.lastError = message.slice(0, 220);
  rec.consecutiveErrors += 1;
  rec.errorCount += 1;

  updateRateLimitsFromHeaders(rec, headers);

  if (classification.healthStatus === 'invalid') {
    rec.status = 'invalid';
    rec.cooldownUntil = 0;
  } else if (classification.healthStatus === 'exhausted_daily') {
    const headerReset = parseResetHeaderMs(
      headers?.get('retry-after') ?? headers?.get('x-ratelimit-reset-requests'),
      now,
    );
    rec.status = 'exhausted_daily';
    rec.cooldownUntil = headerReset && headerReset > now ? headerReset : now + DAILY_EXHAUSTED_MS;
  } else if (classification.healthStatus === 'cooldown') {
    const headerReset = parseResetHeaderMs(
      headers?.get('retry-after') ?? headers?.get('x-ratelimit-reset-requests') ?? headers?.get('x-ratelimit-reset-tokens'),
      now,
    );
    const backoffBase = status === 503 || status === 529 || status === 504 || status === 408
      ? SHORT_OVERLOAD_MS
      : DEFAULT_COOLDOWN_MS;
    const expBackoff = Math.min(backoffBase * Math.pow(2, Math.max(0, Math.min(rec.consecutiveErrors - 1, 2))), 180_000);
    rec.status = 'cooldown';
    rec.cooldownUntil = headerReset && headerReset > now ? headerReset : now + expBackoff;
  }

  if (env) {
    void persistHealthToKv(env);
  }

  return { rec, retryable: classification.retryable, reason: classification.reason };
}

export function resetKeyCooldowns(providerId?: AiProviderId, keyId?: string): number {
  const state = getGlobalState();
  let resetCount = 0;
  for (const rec of state.health.values()) {
    if (keyId && rec.keyId !== keyId) continue;
    if (providerId && rec.provider !== providerId) continue;
    if (rec.status !== 'healthy' || rec.cooldownUntil > 0) {
      rec.status = 'healthy';
      rec.cooldownUntil = 0;
      rec.consecutiveErrors = 0;
      rec.lastError = null;
      resetCount += 1;
    }
  }
  return resetCount;
}

export function supportsCapabilities(provider: AiProviderId, required: AiCapability[]): boolean {
  const desc = PROVIDER_DESCRIPTORS[provider];
  for (const cap of required) {
    if (cap === 'vision' && !desc.supportsVision) return false;
    if (cap === 'audio' && !desc.supportsAudio) return false;
    if (cap === 'tts' && !desc.supportsTts) return false;
  }
  return true;
}

function orderProviderKeys(provider: AiProviderId, keys: ResolvedKeySlot[], strategy: RoutingStrategy): ResolvedKeySlot[] {
  const now = Date.now();
  const active = keys.filter((k) => {
    if (!k.enabled) return false;
    if (k.provider === 'cloudflare' && k.source !== 'binding' && !k.accountId) return false;
    const rec = getOrCreateHealth(k.keyId, k.provider);
    if (rec.status === 'invalid') return false;
    if ((rec.status === 'cooldown' || rec.status === 'exhausted_daily') && rec.cooldownUntil > now) return false;
    return true;
  });

  if (active.length <= 1) return active;

  if (strategy === 'round_robin') {
    const state = getGlobalState();
    const cursor = state.rrCursors.get(provider) ?? 0;
    state.rrCursors.set(provider, (cursor + 1) % active.length);
    const rotated: ResolvedKeySlot[] = [];
    for (let i = 0; i < active.length; i += 1) {
      rotated.push(active[(cursor + i) % active.length]);
    }
    return rotated;
  }

  // Min-latency sticky winner (default) & free_first intra-provider ordering:
  // Measured healthy keys sorted by lowest EWMA latency; untested keys stay in natural priority order ahead of very slow (>5s) keys.
  return [...active].sort((a, b) => {
    const ha = getOrCreateHealth(a.keyId, a.provider);
    const hb = getOrCreateHealth(b.keyId, b.provider);
    const la = ha.ewmaLatencyMs ?? 1200; // Neutral baseline so fresh keys get probed naturally
    const lb = hb.ewmaLatencyMs ?? 1200;
    if (ha.ewmaLatencyMs !== null && hb.ewmaLatencyMs !== null && la !== lb) {
      return la - lb;
    }
    if (ha.ewmaLatencyMs !== null && hb.ewmaLatencyMs === null) {
      return la <= 1800 ? -1 : 1;
    }
    if (ha.ewmaLatencyMs === null && hb.ewmaLatencyMs !== null) {
      return lb <= 1800 ? 1 : -1;
    }
    return 0;
  });
}

/** Selects the ordered list of healthy key candidates across providers obeying strategy & capabilities. */
export function selectCandidates(
  pool: ResolvedPool,
  opts: {
    capabilities?: AiCapability[];
    preferredProvider?: AiProviderId;
    allowFailover?: boolean;
    strategyOverride?: RoutingStrategy;
  } = {},
): ResolvedKeySlot[] {
  const required = opts.capabilities ?? ['text'];
  const effectiveFailover = opts.allowFailover ?? pool.prefs.autoFailover;
  const strategy = opts.strategyOverride ?? pool.prefs.strategy;

  let providerList: AiProviderId[];
  if (strategy === 'free_first') {
    providerList = [...FREE_FIRST_PROVIDER_ORDER];
  } else {
    providerList = [...pool.prefs.providerOrder];
  }

  const preferred = opts.preferredProvider ?? pool.prefs.preferredProvider;
  if (preferred && isAiProviderId(preferred)) {
    providerList = [preferred, ...providerList.filter((p) => p !== preferred)];
  }

  const result: ResolvedKeySlot[] = [];
  for (const provider of providerList) {
    if (!supportsCapabilities(provider, required)) continue;
    const orderedKeys = orderProviderKeys(provider, pool.byProvider[provider], strategy);
    if (orderedKeys.length === 0) continue;
    result.push(...orderedKeys.map((slot) => ({
      ...slot,
      model: resolveSafeModelForSlot(slot.provider, slot.model, required),
    })));
    if (!effectiveFailover) break;
  }

  if (!effectiveFailover && result.length > 1) {
    return [result[0]];
  }
  return result;
}

export function buildRouteMeta(
  slot: ResolvedKeySlot,
  latencyMs: number,
  ttfbMs: number | null,
  failoverChain: FailoverAttemptLog[],
  strategy: RoutingStrategy,
  endpointUrl?: string,
): AiRouteMeta {
  const rec = getOrCreateHealth(slot.keyId, slot.provider);
  return {
    provider: slot.provider,
    providerName: PROVIDER_DESCRIPTORS[slot.provider].shortName,
    keyId: slot.keyId,
    keyLabel: slot.label,
    maskedKey: maskApiKey(slot.apiKey),
    source: slot.source,
    model: slot.model,
    endpointUrl: endpointUrl ?? (slot.source === 'binding' ? 'env.AI' : slot.baseUrl),
    latencyMs: Math.round(latencyMs),
    ttfbMs: ttfbMs !== null ? Math.round(ttfbMs) : null,
    fromFallback: failoverChain.length > 0,
    failoverChain,
    remainingRequests: rec.rateLimitInfo?.remainingRequests ?? null,
    remainingTokens: rec.rateLimitInfo?.remainingTokens ?? null,
    balanceUsd: rec.rateLimitInfo?.balanceUsd ?? null,
    strategy,
  };
}

export function buildRouteHeaders(meta: AiRouteMeta): Record<string, string> {
  return {
    'x-ai-provider': meta.provider,
    'x-ai-key-label': meta.keyLabel,
    'x-ai-model': meta.model,
    'x-ai-latency-ms': String(meta.latencyMs),
    'x-ai-failover': meta.fromFallback ? '1' : '0',
    'x-ai-attempts': String(meta.failoverChain.length + 1),
  };
}

/** Builds a masked public snapshot of all 9 providers for `GET /api/agent/providers`. */
export function buildProvidersSnapshot(pool: ResolvedPool): ProvidersApiResponse {
  const now = Date.now();
  const providers: ProviderPoolSnapshot[] = pool.prefs.providerOrder.map((providerId) => {
    const desc = PROVIDER_DESCRIPTORS[providerId];
    const slots = pool.byProvider[providerId];
    let serverKeyCount = 0;
    let userKeyCount = 0;
    let bindingAvailable = false;
    let healthyKeyCount = 0;
    let totalActiveKeyCount = 0;
    let bestLatencyMs: number | null = null;

    const maskedKeys: MaskedKeySlot[] = slots.map((slot) => {
      if (slot.source === 'server') serverKeyCount += 1;
      else if (slot.source === 'user') userKeyCount += 1;
      else if (slot.source === 'binding') bindingAvailable = true;

      const rec = getOrCreateHealth(slot.keyId, slot.provider);
      const cooldownRemainingSec = rec.cooldownUntil > now
        ? Math.ceil((rec.cooldownUntil - now) / 1000)
        : 0;
      const missingCfAccount = slot.provider === 'cloudflare' && slot.source !== 'binding' && !slot.accountId;

      if (slot.enabled && !missingCfAccount) {
        totalActiveKeyCount += 1;
        if (rec.status === 'healthy') {
          healthyKeyCount += 1;
          if (rec.ewmaLatencyMs !== null && (bestLatencyMs === null || rec.ewmaLatencyMs < bestLatencyMs)) {
            bestLatencyMs = rec.ewmaLatencyMs;
          }
        }
      }

      return {
        keyId: slot.keyId,
        provider: slot.provider,
        label: slot.label,
        maskedKey: maskApiKey(slot.apiKey),
        source: slot.source,
        enabled: slot.enabled,
        model: slot.model,
        baseUrl: slot.source === 'binding' ? null : slot.baseUrl,
        accountIdMasked: slot.provider === 'cloudflare' ? maskAccountId(slot.accountId) : null,
        status: missingCfAccount ? 'invalid' : rec.status,
        cooldownUntil: rec.cooldownUntil,
        cooldownRemainingSec,
        ewmaLatencyMs: rec.ewmaLatencyMs,
        lastLatencyMs: rec.lastLatencyMs,
        lastError: missingCfAccount ? 'Требуется CF_ACCOUNT_ID для REST API' : rec.lastError,
        lastHttpStatus: rec.lastHttpStatus,
        consecutiveErrors: rec.consecutiveErrors,
        successCount: rec.successCount,
        errorCount: rec.errorCount,
        rateLimitInfo: rec.rateLimitInfo,
      };
    });

    return {
      id: providerId,
      name: desc.name,
      role: desc.role,
      defaultModel: desc.defaultModel,
      selectedModel: pool.prefs.selectedModels[providerId]?.trim() || desc.defaultModel,
      defaultBaseUrl: desc.defaultBaseUrl,
      envVars: [desc.envPlural, desc.envSingle, ...(desc.envExtras ?? [])],
      supportsVision: desc.supportsVision,
      supportsAudio: desc.supportsAudio,
      supportsTts: desc.supportsTts,
      supportsBalanceCheck: desc.supportsBalanceCheck,
      isFreeFriendly: desc.isFreeFriendly,
      serverKeyCount,
      userKeyCount,
      bindingAvailable,
      healthyKeyCount,
      totalActiveKeyCount,
      bestLatencyMs,
      keys: maskedKeys,
    };
  });

  return {
    autoFailover: pool.prefs.autoFailover,
    strategy: pool.prefs.strategy,
    providerOrder: pool.prefs.providerOrder,
    cfAiBinding: pool.cfAiBinding,
    kvSyncEnabled: pool.kvSyncEnabled,
    updatedAt: new Date().toISOString(),
    providers,
  };
}
