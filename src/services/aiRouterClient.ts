/**
 * Client-side Multi-Key & Multi-Provider AI Router configuration manager.
 * Stores user-added keys & routing preferences locally in `localStorage`
 * and encodes them into the ephemeral `X-AI-Key-Overrides` request header.
 *
 * Security note: Server keys are NEVER stored in the browser — only masked slots
 * returned by GET /api/agent/providers are rendered in Settings.
 */
import {
  DEFAULT_PROVIDER_ORDER,
  isAiProviderId,
  isProviderTier,
  isRoutingStrategy,
  type AiOverridesHeaderPayload,
  type AiProviderId,
  type AiRouteMeta,
  type ProviderTier,
  type ProvidersApiResponse,
  type RoutingStrategy,
  type UserKeyOverrideEntry,
} from '../../functions/api/_shared/aiTypes';

export type {
  AiProviderId,
  AiRouteMeta,
  ProviderTier,
  ProvidersApiResponse,
  RoutingStrategy,
  UserKeyOverrideEntry,
};

export interface ClientAiRouterState {
  autoFailover: boolean;
  allowEmergencyFallback: boolean;
  strategy: RoutingStrategy;
  providerOrder: AiProviderId[];
  providerTiers: Partial<Record<AiProviderId, ProviderTier>>;
  selectedModels: Partial<Record<AiProviderId, string>>;
  disabledKeyIds: string[];
  customBaseUrls: Partial<Record<AiProviderId, string>>;
  userKeys: UserKeyOverrideEntry[];
}

export const AI_ROUTER_STORAGE_KEY = 'netguard_ai_router_v1';
const AI_ROUTER_CHANGED_EVENT = 'netguard:ai-router-changed';

export const DEFAULT_CLIENT_AI_ROUTER_STATE: ClientAiRouterState = {
  autoFailover: true,
  allowEmergencyFallback: true,
  strategy: 'min_latency',
  providerOrder: [...DEFAULT_PROVIDER_ORDER],
  providerTiers: {},
  selectedModels: {},
  disabledKeyIds: [],
  customBaseUrls: {},
  userKeys: [],
};

function normalizeOrder(raw: unknown): AiProviderId[] {
  const out: AiProviderId[] = [];
  const seen = new Set<AiProviderId>();
  if (Array.isArray(raw)) {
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

export function loadClientAiRouterState(): ClientAiRouterState {
  if (typeof window === 'undefined') return DEFAULT_CLIENT_AI_ROUTER_STATE;
  try {
    const raw = window.localStorage.getItem(AI_ROUTER_STORAGE_KEY);
    if (!raw) return DEFAULT_CLIENT_AI_ROUTER_STATE;
    const parsed = JSON.parse(raw) as Partial<ClientAiRouterState>;
    const userKeys: UserKeyOverrideEntry[] = Array.isArray(parsed.userKeys)
      ? parsed.userKeys.filter(
          (k): k is UserKeyOverrideEntry =>
            Boolean(k && typeof k === 'object' && isAiProviderId(k.provider) && typeof k.apiKey === 'string' && k.apiKey.trim().length >= 6),
        )
      : [];
    const providerTiers: Partial<Record<AiProviderId, ProviderTier>> = {};
    if (parsed.providerTiers && typeof parsed.providerTiers === 'object') {
      for (const [k, v] of Object.entries(parsed.providerTiers as Record<string, unknown>)) {
        if (isAiProviderId(k) && isProviderTier(v)) {
          providerTiers[k] = v;
        }
      }
    }
    return {
      autoFailover: typeof parsed.autoFailover === 'boolean' ? parsed.autoFailover : true,
      allowEmergencyFallback: typeof parsed.allowEmergencyFallback === 'boolean' ? parsed.allowEmergencyFallback : true,
      strategy: isRoutingStrategy(parsed.strategy) ? parsed.strategy : 'min_latency',
      providerOrder: normalizeOrder(parsed.providerOrder),
      providerTiers,
      selectedModels: parsed.selectedModels && typeof parsed.selectedModels === 'object' ? parsed.selectedModels : {},
      disabledKeyIds: Array.isArray(parsed.disabledKeyIds)
        ? parsed.disabledKeyIds.filter((x): x is string => typeof x === 'string')
        : [],
      customBaseUrls: parsed.customBaseUrls && typeof parsed.customBaseUrls === 'object' ? parsed.customBaseUrls : {},
      userKeys,
    };
  } catch {
    return DEFAULT_CLIENT_AI_ROUTER_STATE;
  }
}

export function saveClientAiRouterState(next: ClientAiRouterState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AI_ROUTER_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(AI_ROUTER_CHANGED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribeAiRouterChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(AI_ROUTER_CHANGED_EVENT, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(AI_ROUTER_CHANGED_EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

function encodeBase64UrlUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Builds safe session headers containing user key overrides and routing prefs. */
export function buildAiRouterHeaders(preferredProvider?: AiProviderId): Record<string, string> {
  // User API keys may only travel over HTTPS (or loopback during local dev).
  if (typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
    if (protocol !== 'https:' && !isLoopback) return {};
  }
  const state = loadClientAiRouterState();
  const payload: AiOverridesHeaderPayload = {
    keys: state.userKeys.map((k) => ({
      ...k,
      baseUrl: k.baseUrl || state.customBaseUrls[k.provider] || undefined,
    })),
    prefs: {
      autoFailover: state.autoFailover,
      allowEmergencyFallback: state.allowEmergencyFallback,
      strategy: state.strategy,
      providerOrder: state.providerOrder,
      providerTiers: state.providerTiers,
      selectedModels: state.selectedModels,
      disabledKeyIds: state.disabledKeyIds,
      preferredProvider,
    },
  };
  try {
    const json = JSON.stringify(payload);
    // Keep header compact well below proxy limits
    const encoded = encodeBase64UrlUtf8(json);
    if (encoded.length > 15_500) {
      return {};
    }
    return { 'X-AI-Key-Overrides': encoded };
  } catch {
    return {};
  }
}

export function parseMultilineKeysInput(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(/[\r\n,;]+/)) {
    const cleaned = part.trim().replace(/^["']|["']$/g, '').trim();
    if (cleaned.length >= 6 && !seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

export function maskClientKey(raw: string): string {
  const s = raw.trim();
  if (s.length <= 10) return `${s.slice(0, 2)}***${s.slice(-2)}`;
  const prefixMatch = /^(tc_live_|tc_test_|sk-or-v1-|sk-proj-|nvapi-|gsk_|AIza|sk-|cfat_)/.exec(s);
  const len = prefixMatch ? Math.min(prefixMatch[0].length, 8) : 4;
  return `${s.slice(0, len)}...${s.slice(-4)}`;
}

/** Detects the likely provider from a pasted API key prefix so users never save keys under the wrong card. */
export function detectClientKeyProvider(rawKey: string): AiProviderId | null {
  const k = rawKey.trim();
  if (/^(tc_live_|tc_test_)/i.test(k)) return 'tooken';
  if (/^sk-or-/i.test(k)) return 'openrouter';
  if (/^gsk_/i.test(k)) return 'groq';
  if (/^nvapi-/i.test(k)) return 'nvidia';
  if (/^AIza/i.test(k)) return 'gemini';
  if (/^sk-proj-/i.test(k)) return 'openai';
  return null;
}

/** Formats a compact telemetry badge string from route metadata. */
export function formatRouteBadge(meta?: AiRouteMeta | null): string | null {
  if (!meta) return null;
  const ms = `${Math.max(1, Math.round(meta.latencyMs))}ms`;
  if (meta.emergencyMode) {
    return `⚠ Аварийный режим (использован резервный API: ${meta.providerName}) · ${meta.keyLabel} (${meta.model}) · ${ms}`;
  }
  if (meta.fromFallback && meta.failoverChain.length > 0) {
    const lastFail = meta.failoverChain[meta.failoverChain.length - 1];
    const reasonTag = lastFail.status ? `${lastFail.status}` : lastFail.reason;
    return `↻ Failover: ${lastFail.provider} ${lastFail.keyLabel} (${reasonTag}) → ${meta.providerName} ${meta.keyLabel} (${meta.model}) · ${ms}`;
  }
  return `⚡ ${meta.providerName} ${meta.keyLabel} (${meta.model}) · ${ms}`;
}

export async function fetchProvidersSnapshot(): Promise<ProvidersApiResponse> {
  const res = await fetch('/api/agent/providers', {
    method: 'GET',
    headers: {
      'cache-control': 'no-store',
      ...buildAiRouterHeaders(),
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as ProvidersApiResponse;
}

export async function postProvidersAction<T = Record<string, unknown>>(
  body: Record<string, unknown>,
): Promise<T> {
  const res = await fetch('/api/agent/providers', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildAiRouterHeaders(),
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  return data;
}
