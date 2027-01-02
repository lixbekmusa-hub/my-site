/**
 * Shared types and provider metadata for the Multi-Key & Multi-Provider AI Router.
 * Safe to import from Cloudflare Workers, Express `server.ts`, and browser React code.
 */

export type AiProviderId =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'tooken'
  | 'cloudflare'
  | 'nvidia'
  | 'cohere'
  | 'openai'
  | 'deepseek';

export type RoutingStrategy = 'min_latency' | 'round_robin' | 'free_first';

export type AiCapability = 'text' | 'vision' | 'audio' | 'json' | 'tts';

export type KeyHealthStatus = 'healthy' | 'cooldown' | 'exhausted_daily' | 'invalid';

export type KeySourceKind = 'server' | 'user' | 'binding';

export interface RateLimitInfo {
  remainingRequests: number | null;
  limitRequests: number | null;
  remainingTokens: number | null;
  limitTokens: number | null;
  limitResetAt: number | null; // epoch ms
  balanceUsd: number | null;
  creditsUsedUsd: number | null;
  dailyLimit: number | null;
  dailyRemaining: number | null;
  quotaLabel: string | null;
  updatedAt: number;
}

export interface KeyHealthRecord {
  keyId: string;
  provider: AiProviderId;
  status: KeyHealthStatus;
  cooldownUntil: number;
  ewmaLatencyMs: number | null;
  lastLatencyMs: number | null;
  lastTtfbMs: number | null;
  lastUsedAt: number | null;
  lastError: string | null;
  lastHttpStatus: number | null;
  consecutiveErrors: number;
  successCount: number;
  errorCount: number;
  rateLimitInfo: RateLimitInfo | null;
}

export interface MaskedKeySlot {
  keyId: string;
  provider: AiProviderId;
  label: string;
  maskedKey: string;
  source: KeySourceKind;
  enabled: boolean;
  model: string;
  baseUrl: string | null;
  accountIdMasked?: string | null;
  status: KeyHealthStatus;
  cooldownUntil: number;
  cooldownRemainingSec: number;
  ewmaLatencyMs: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastHttpStatus: number | null;
  consecutiveErrors: number;
  successCount: number;
  errorCount: number;
  rateLimitInfo: RateLimitInfo | null;
}

export interface ProviderPoolSnapshot {
  id: AiProviderId;
  name: string;
  role: string;
  defaultModel: string;
  selectedModel: string;
  defaultBaseUrl: string;
  envVars: string[];
  supportsVision: boolean;
  supportsAudio: boolean;
  supportsTts: boolean;
  supportsBalanceCheck: boolean;
  isFreeFriendly: boolean;
  serverKeyCount: number;
  userKeyCount: number;
  bindingAvailable: boolean;
  healthyKeyCount: number;
  totalActiveKeyCount: number;
  bestLatencyMs: number | null;
  keys: MaskedKeySlot[];
}

export interface ProvidersApiResponse {
  autoFailover: boolean;
  strategy: RoutingStrategy;
  providerOrder: AiProviderId[];
  cfAiBinding: boolean;
  kvSyncEnabled: boolean;
  updatedAt: string;
  providers: ProviderPoolSnapshot[];
}

export interface UserKeyOverrideEntry {
  id: string;
  provider: AiProviderId;
  apiKey: string;
  label?: string;
  baseUrl?: string;
  model?: string;
  accountId?: string;
  enabled?: boolean;
}

export interface AiRoutingPreferencesPayload {
  autoFailover?: boolean;
  strategy?: RoutingStrategy;
  providerOrder?: AiProviderId[];
  selectedModels?: Partial<Record<AiProviderId, string>>;
  disabledKeyIds?: string[];
  preferredProvider?: AiProviderId;
}

export interface AiOverridesHeaderPayload {
  keys?: UserKeyOverrideEntry[];
  prefs?: AiRoutingPreferencesPayload;
}

export interface FailoverAttemptLog {
  provider: AiProviderId;
  keyId: string;
  keyLabel: string;
  maskedKey?: string;
  model: string;
  endpointUrl?: string;
  status: number | null;
  reason: string;
  latencyMs: number;
}

export interface AiRouteMeta {
  provider: AiProviderId;
  providerName: string;
  keyId: string;
  keyLabel: string;
  maskedKey: string;
  source: KeySourceKind;
  model: string;
  endpointUrl?: string;
  latencyMs: number;
  ttfbMs: number | null;
  fromFallback: boolean;
  failoverChain: FailoverAttemptLog[];
  remainingRequests: number | null;
  remainingTokens: number | null;
  balanceUsd: number | null;
  strategy: RoutingStrategy;
}

export interface ProviderDescriptor {
  id: AiProviderId;
  name: string;
  shortName: string;
  role: string;
  envPlural: string;
  envSingle: string;
  envBaseUrl?: string;
  envExtras?: string[];
  defaultBaseUrl: string;
  defaultModel: string;
  defaultVisionModel?: string;
  defaultTtsModel?: string;
  suggestedModels: string[];
  supportsVision: boolean;
  supportsAudio: boolean;
  supportsTts: boolean;
  supportsBalanceCheck: boolean;
  isFreeFriendly: boolean;
  ttfbTimeoutMs: number;
  streamTimeoutMs: number;
  authScheme: 'gemini_header' | 'bearer' | 'cloudflare' | 'cohere';
}

export const DEFAULT_PROVIDER_ORDER: AiProviderId[] = [
  'gemini',
  'groq',
  'openrouter',
  'tooken',
  'cloudflare',
  'nvidia',
  'cohere',
  'openai',
  'deepseek',
];

export const FREE_FIRST_PROVIDER_ORDER: AiProviderId[] = [
  'gemini',
  'groq',
  'openrouter',
  'cloudflare',
  'nvidia',
  'cohere',
  'tooken',
  'deepseek',
  'openai',
];

export const PROVIDER_DESCRIPTORS: Record<AiProviderId, ProviderDescriptor> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    shortName: 'Gemini',
    role: 'Мультимодальный лидер: аудит лица, OCR PDF, аудио, чат и TTS.',
    envPlural: 'GEMINI_API_KEYS',
    envSingle: 'GEMINI_API_KEY',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-helium',
    defaultVisionModel: 'gemini-helium',
    defaultTtsModel: 'gemini-3.8-flash-tts',
    suggestedModels: ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-neon', 'gemini-4-hydrogen'],
    supportsVision: true,
    supportsAudio: true,
    supportsTts: true,
    supportsBalanceCheck: false,
    isFreeFriendly: true,
    ttfbTimeoutMs: 12_000,
    streamTimeoutMs: 90_000,
    authScheme: 'gemini_header',
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    shortName: 'Groq',
    role: 'Сверхбыстрый текстовый инференс (LPU) с контролем x-ratelimit заголовков.',
    envPlural: 'GROQ_API_KEYS',
    envSingle: 'GROQ_API_KEY',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-20b',
    defaultVisionModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
    suggestedModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3-32b'],
    supportsVision: true,
    supportsAudio: false,
    supportsTts: false,
    supportsBalanceCheck: false,
    isFreeFriendly: true,
    ttfbTimeoutMs: 6_500,
    streamTimeoutMs: 45_000,
    authScheme: 'bearer',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    role: 'Агрегатор сотен моделей + проверка дневных лимитов и кредитов через /auth/key.',
    envPlural: 'OPENROUTER_API_KEYS',
    envSingle: 'OPENROUTER_API_KEY',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemma-3-27b-it:free',
    defaultVisionModel: 'google/gemma-3-27b-it:free',
    suggestedModels: [
      'google/gemma-3-27b-it:free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'qwen/qwen-2.5-vl-72b-instruct:free',
      'deepseek/deepseek-chat-v3-0324:free',
    ],
    supportsVision: true,
    supportsAudio: false,
    supportsTts: false,
    supportsBalanceCheck: true,
    isFreeFriendly: true,
    ttfbTimeoutMs: 8_500,
    streamTimeoutMs: 60_000,
    authScheme: 'bearer',
  },
  tooken: {
    id: 'tooken',
    name: 'Tooken Club',
    shortName: 'Tooken',
    role: 'OpenAI-совместимый шлюз с живым балансом (/v1/balance), vision и /v1/audio/speech.',
    envPlural: 'TOOKEN_API_KEYS',
    envSingle: 'TOOKEN_API_KEY',
    envBaseUrl: 'TOOKEN_BASE_URL',
    defaultBaseUrl: 'https://tooken.club/v1',
    defaultModel: 'gpt-4o-mini',
    defaultVisionModel: 'gpt-4o-mini',
    defaultTtsModel: 'tts-1',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'claude-3-5-sonnet', 'gemini-2.5-flash'],
    supportsVision: true,
    supportsAudio: false,
    supportsTts: true,
    supportsBalanceCheck: true,
    isFreeFriendly: false,
    ttfbTimeoutMs: 8_000,
    streamTimeoutMs: 60_000,
    authScheme: 'bearer',
  },
  cloudflare: {
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    shortName: 'CF AI',
    role: 'Нативный binding env.AI на edge или REST API (CF_AI_API_TOKEN + CF_ACCOUNT_ID).',
    envPlural: 'CF_AI_API_TOKENS',
    envSingle: 'CF_AI_API_TOKEN',
    envExtras: ['CF_ACCOUNT_ID', 'env.AI'],
    defaultBaseUrl: 'https://api.cloudflare.com/client/v4',
    defaultModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    suggestedModels: [
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/meta/llama-3.1-8b-instruct',
      '@cf/qwen/qwen2.5-coder-32b-instruct',
    ],
    supportsVision: false,
    supportsAudio: false,
    supportsTts: false,
    supportsBalanceCheck: false,
    isFreeFriendly: true,
    ttfbTimeoutMs: 8_000,
    streamTimeoutMs: 50_000,
    authScheme: 'cloudflare',
  },
  nvidia: {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    shortName: 'NVIDIA',
    role: 'Высокоскоростные открытые модели через NVIDIA API с жёстким таймаутом.',
    envPlural: 'NVIDIA_API_KEYS',
    envSingle: 'NVIDIA_API_KEY',
    envBaseUrl: 'NVIDIA_BASE_URL',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    suggestedModels: [
      'meta/llama-3.3-70b-instruct',
      'nvidia/llama-3.1-nemotron-70b-instruct',
      'qwen/qwen2.5-coder-32b-instruct',
    ],
    supportsVision: false,
    supportsAudio: false,
    supportsTts: false,
    supportsBalanceCheck: false,
    isFreeFriendly: true,
    ttfbTimeoutMs: 7_500,
    streamTimeoutMs: 50_000,
    authScheme: 'bearer',
  },
  cohere: {
    id: 'cohere',
    name: 'Cohere',
    shortName: 'Cohere',
    role: 'Cohere v2 Chat API (Command A / R) — надёжный текстовый резерв (1000 req/mo trial).',
    envPlural: 'COHERE_API_KEYS',
    envSingle: 'COHERE_API_KEY',
    envBaseUrl: 'COHERE_BASE_URL',
    defaultBaseUrl: 'https://api.cohere.com/v2',
    defaultModel: 'command-a-03-2025',
    suggestedModels: ['command-a-03-2025', 'command-r-plus-08-2024', 'command-r-08-2024'],
    supportsVision: false,
    supportsAudio: false,
    supportsTts: false,
    supportsBalanceCheck: false,
    isFreeFriendly: true,
    ttfbTimeoutMs: 8_000,
    streamTimeoutMs: 55_000,
    authScheme: 'cohere',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    shortName: 'OpenAI',
    role: 'Резервный флагман для текста, vision, JSON-схем и озвучки TTS.',
    envPlural: 'OPENAI_API_KEYS',
    envSingle: 'OPENAI_API_KEY',
    envBaseUrl: 'OPENAI_BASE_URL',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    defaultVisionModel: 'gpt-4o-mini',
    defaultTtsModel: 'tts-1',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    supportsVision: true,
    supportsAudio: false,
    supportsTts: true,
    supportsBalanceCheck: false,
    isFreeFriendly: false,
    ttfbTimeoutMs: 8_000,
    streamTimeoutMs: 60_000,
    authScheme: 'bearer',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    role: 'Экономичный текстовый резерв для разбора кода, сетей и учебных конспектов.',
    envPlural: 'DEEPSEEK_API_KEYS',
    envSingle: 'DEEPSEEK_API_KEY',
    envBaseUrl: 'DEEPSEEK_BASE_URL',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    supportsVision: false,
    supportsAudio: false,
    supportsTts: false,
    supportsBalanceCheck: false,
    isFreeFriendly: false,
    ttfbTimeoutMs: 8_000,
    streamTimeoutMs: 60_000,
    authScheme: 'bearer',
  },
};

export const ALL_PROVIDER_IDS: AiProviderId[] = [...DEFAULT_PROVIDER_ORDER];

export function isAiProviderId(raw: unknown): raw is AiProviderId {
  return typeof raw === 'string' && raw in PROVIDER_DESCRIPTORS;
}

export function isRoutingStrategy(raw: unknown): raw is RoutingStrategy {
  return raw === 'min_latency' || raw === 'round_robin' || raw === 'free_first';
}
