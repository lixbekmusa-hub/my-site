export const AGENT_CONFIG_STORAGE_KEY = 'netguard_agent_config_v1';

export type AgentDisplayMode = 'off' | 'minimal' | 'chibi' | 'full' | 'waifu';
export type AgentPresetId = 'bro' | 'waifu' | 'chibi' | 'mentor';
export type AgentCommStyle = 'friendly' | 'caring' | 'business' | 'humorous' | 'custom';
export type AgentVoiceGender = 'female' | 'male';
export type AgentVoiceCharacter = 'gentle_female' | 'wise_male' | 'manual';
export type AgentVoicePriority = 'quality' | 'speed';
export type AgentFemaleEdgeVoice = 'svetlana' | 'dariya';
export type AgentFemaleGeminiVoice = 'Zephyr' | 'Kore';
export type AgentGeminiVoice = 'Aoede' | 'Leda' | 'Zephyr' | 'Kore' | 'Charon' | 'Orus' | 'Fenrir';

export interface GeminiVoiceCatalogEntry {
  id: AgentGeminiVoice;
  gender: AgentVoiceGender;
  title: string;
  desc: string;
  previewText: string;
}

export const GEMINI_VOICE_CATALOG: GeminiVoiceCatalogEntry[] = [
  {
    id: 'Aoede',
    gender: 'female',
    title: 'Aoede',
    desc: 'Нежный, обаятельный, тёплый (Пикми-няшка / Заботливая)',
    previewText: 'Привет, солнышко! Я так рада тебя слышать, выпей глоточек тёплой воды и улыбнись.',
  },
  {
    id: 'Leda',
    gender: 'female',
    title: 'Leda',
    desc: 'Молодой, воздушный, милый (лёгкий естественный тембр)',
    previewText: 'Всё идёт замечательно! Давай сделаем ещё один лёгкий шаг к твоей цели.',
  },
  {
    id: 'Zephyr',
    gender: 'female',
    title: 'Zephyr',
    desc: 'Яркий, живой, энергичный (дружелюбный, позитивный)',
    previewText: 'Отличный настрой! Сегодня всё получится легко и в удовольствие.',
  },
  {
    id: 'Kore',
    gender: 'female',
    title: 'Kore',
    desc: 'Мягкий, уверенный, бархатный (спокойная подача)',
    previewText: 'Держи спокойный ритм и помни, что забота о себе важнее спешки.',
  },
  {
    id: 'Charon',
    gender: 'male',
    title: 'Charon',
    desc: 'Глубокий, мудрый, спокойный (наставник)',
    previewText: 'Спокойно выдохни, расправь плечи и держи фокус на главном шаге.',
  },
  {
    id: 'Orus',
    gender: 'male',
    title: 'Orus',
    desc: 'Уверенный, тёплый, мужской (собранный голос)',
    previewText: 'Хорошая работа. Продолжаем ровно и уверенно, результат уже рядом.',
  },
  {
    id: 'Fenrir',
    gender: 'male',
    title: 'Fenrir',
    desc: 'Харизматичный, живой, выразительный (Билли / Старший бро)',
    previewText: 'Здорово, чемпион! Стакан воды, ровная спина — и вперёд к новым победам.',
  },
];

export type AgentVoiceProvider =
  | 'hybrid'
  | 'edge_tts'
  | 'gemini_tts'
  | 'openai_tts'
  | 'web_speech'
  | 'fish_audio'
  | 'elevenlabs';
export type AgentSpeedMode = 'auto' | 'fast' | 'accurate';
export type AgentPermissionPolicy = 'allow' | 'ask' | 'deny';
export type AgentProactiveFrequency = 'rare' | 'moderate' | 'frequent';

export type AgentPermissionCategory =
  | 'navigation'
  | 'read_data'
  | 'write_health'
  | 'write_notes'
  | 'change_settings'
  | 'destructive';

export type AgentMood = 'idle' | 'listening' | 'thinking' | 'talking' | 'happy' | 'caring' | 'warning';

export interface AgentMigrationReport {
  migrated: boolean;
  issues: string[];
  summary: string;
}

export interface AgentConfig {
  holdToAiEnabled: boolean;
  holdDurationMs: number; // 350..900
  autoListenOnHold: boolean;
  displayMode: AgentDisplayMode;
  preset: AgentPresetId;
  agentName: string;
  userName: string;
  accentColor: string;
  commStyle: AgentCommStyle;
  customPrompt: string;
  voiceProvider: AgentVoiceProvider;
  voiceCharacter: AgentVoiceCharacter;
  voicePriority: AgentVoicePriority;
  femaleEdgeVoice: AgentFemaleEdgeVoice;
  femaleGeminiVoice: AgentFemaleGeminiVoice;
  geminiVoice: AgentGeminiVoice;
  geminiFallbackToEdge: boolean;
  warmDeEsser: boolean;
  hdOnlyVoices: boolean;
  voiceGender: AgentVoiceGender;
  voiceUri: string; // '' = auto
  voicePitch: number; // 0.70..1.30
  voiceRate: number; // 0.80..1.30
  voiceVolume: number; // 0.05..1
  reactionClipsEnabled: boolean;
  billyVoiceId: string;
  pickmeVoiceId: string;
  speedMode: AgentSpeedMode;
  autoSpeak: boolean;
  ttsMuted: boolean;
  permissions: Record<AgentPermissionCategory, AgentPermissionPolicy>;
  proactiveEnabled: boolean;
  proactiveFrequency: AgentProactiveFrequency;
  proactiveSpeak: boolean;
  quietHoursStart: number; // 0..23
  quietHoursEnd: number; // 0..23
  mutedTodayDate: string; // YYYY-MM-DD when user clicked "Тихо на сегодня"
  chibiPosition: { xRatio: number; yRatio: number };
}

export interface AgentPresetMeta {
  id: AgentPresetId;
  badge: string;
  title: string;
  subtitle: string;
  defaultName: string;
  defaultGender: AgentVoiceGender;
  defaultStyle: AgentCommStyle;
  defaultAccent: string;
  defaultPitch: number;
  defaultRate: number;
  defaultMode: AgentDisplayMode;
  sampleLine: string;
}

export const AGENT_PRESETS: Record<AgentPresetId, AgentPresetMeta> = {
  bro: {
    id: 'bro',
    badge: '💪',
    title: 'Билли Херрингтон',
    subtitle: 'Добрый спорт-бро: Chin Tucks, белок, вода и анти-отёк без токсичности',
    defaultName: 'Билли',
    defaultGender: 'male',
    defaultStyle: 'friendly',
    defaultAccent: '#F59E0B',
    defaultPitch: 0.98,
    defaultRate: 0.98,
    defaultMode: 'full',
    sampleLine: 'Здорово, чемпион! Выпей стакан воды и расправь плечи — держим форму на максимум.',
  },
  waifu: {
    id: 'waifu',
    badge: '🎀',
    title: 'Пикми-няшка',
    subtitle: 'Тёплая, нежная и заботливая компаньонка на чистом русском',
    defaultName: 'Няшка',
    defaultGender: 'female',
    defaultStyle: 'caring',
    defaultAccent: '#EC4899',
    defaultPitch: 1.0,
    defaultRate: 0.98,
    defaultMode: 'waifu',
    sampleLine: 'Привет, солнышко! Я так рада тебя слышать, не забудь попить водички сегодня.',
  },
  chibi: {
    id: 'chibi',
    badge: '⚡',
    title: 'Чиби-страж',
    subtitle: 'Компактный кибер-маскот в углу экрана в стиле HUD',
    defaultName: 'Пикси',
    defaultGender: 'female',
    defaultStyle: 'humorous',
    defaultAccent: '#FBBF24',
    defaultPitch: 1.02,
    defaultRate: 1.0,
    defaultMode: 'chibi',
    sampleLine: 'Системы NetGuard в порядке! Чем помочь прямо сейчас?',
  },
  mentor: {
    id: 'mentor',
    badge: '🧭',
    title: 'Спокойный Ментор',
    subtitle: 'Собранный и деликатный коуч по здоровью и дисциплине',
    defaultName: 'Орион',
    defaultGender: 'male',
    defaultStyle: 'business',
    defaultAccent: '#34D399',
    defaultPitch: 0.98,
    defaultRate: 0.98,
    defaultMode: 'full',
    sampleLine: 'Держим спокойный темп. Сфокусируемся на следующем шаге.',
  },
};

export const PERMISSION_LABELS: Record<AgentPermissionCategory, { label: string; hint: string; locked?: boolean }> = {
  navigation: { label: 'Навигация', hint: 'Открытие разделов, уроков и вкладок' },
  read_data: { label: 'Чтение сводок', hint: 'Просмотр воды, БЖУ, заметок и целей' },
  write_health: { label: 'Вода и Еда', hint: 'Запись воды, еды, флага «солёное на ночь»' },
  write_notes: { label: 'Заметки', hint: 'Создание и дополнение заметок' },
  change_settings: { label: 'Настройки UI', hint: 'Смена тем HUD и звуков SFX' },
  destructive: { label: 'Удаление и сброс', hint: 'Удаление заметок — подтверждается всегда', locked: true },
};

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  holdToAiEnabled: true,
  holdDurationMs: 500,
  autoListenOnHold: false,
  displayMode: 'chibi',
  preset: 'waifu',
  agentName: 'Няшка',
  userName: '',
  accentColor: '#EC4899',
  commStyle: 'caring',
  customPrompt: '',
  voiceProvider: 'hybrid',
  voiceCharacter: 'gentle_female',
  voicePriority: 'quality',
  femaleEdgeVoice: 'svetlana',
  femaleGeminiVoice: 'Zephyr',
  geminiVoice: 'Aoede',
  geminiFallbackToEdge: false,
  warmDeEsser: true,
  hdOnlyVoices: true,
  voiceGender: 'female',
  voiceUri: '',
  voicePitch: 1.0,
  voiceRate: 0.98,
  voiceVolume: 1,
  reactionClipsEnabled: true,
  billyVoiceId: '',
  pickmeVoiceId: '',
  speedMode: 'auto',
  autoSpeak: true,
  ttsMuted: false,
  permissions: {
    navigation: 'allow',
    read_data: 'allow',
    write_health: 'ask',
    write_notes: 'ask',
    change_settings: 'ask',
    destructive: 'ask',
  },
  proactiveEnabled: true,
  proactiveFrequency: 'moderate',
  proactiveSpeak: false,
  quietHoursStart: 23,
  quietHoursEnd: 8,
  mutedTodayDate: '',
  chibiPosition: { xRatio: 0.92, yRatio: 0.8 },
};

const VALID_MODES = new Set<AgentDisplayMode>(['off', 'minimal', 'chibi', 'full', 'waifu']);
const VALID_PRESETS = new Set<AgentPresetId>(['bro', 'waifu', 'chibi', 'mentor']);
const VALID_STYLES = new Set<AgentCommStyle>(['friendly', 'caring', 'business', 'humorous', 'custom']);
const VALID_PROVIDERS = new Set<AgentVoiceProvider>([
  'hybrid',
  'edge_tts',
  'gemini_tts',
  'openai_tts',
  'web_speech',
  'fish_audio',
  'elevenlabs',
]);
const VALID_CHARACTERS = new Set<AgentVoiceCharacter>(['gentle_female', 'wise_male', 'manual']);
const VALID_GEMINI_VOICES = new Set<AgentGeminiVoice>(['Aoede', 'Leda', 'Zephyr', 'Kore', 'Charon', 'Orus', 'Fenrir']);
const VALID_POLICIES = new Set<AgentPermissionPolicy>(['allow', 'ask', 'deny']);
const VALID_FREQS = new Set<AgentProactiveFrequency>(['rare', 'moderate', 'frequent']);
const VALID_SPEED_MODES = new Set<AgentSpeedMode>(['auto', 'fast', 'accurate']);

const LEGACY_KEYS = [
  'ttsEngine',
  'ttsEnabled',
  'activeVoicePackId',
  'presetVoicePacks',
  'audioPackMode',
  'externalTtsUrl',
  'onnxSpeakerIds',
  'alyaMode',
  'jpInterjections',
  'voicePackId',
  'dspPitch',
  'dspEq',
  'refVoiceId',
  'rvcEndpoint',
  'fishApiKey',
];

let lastMigrationReport: AgentMigrationReport = {
  migrated: false,
  issues: [],
  summary: 'ок',
};

export function getLastMigrationReport(): AgentMigrationReport {
  return lastMigrationReport;
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function sanitizeVoiceIdField(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

export function resolveCloudVoiceIdForPreset(config: AgentConfig, preset?: AgentPresetId): string {
  const key = preset ?? config.preset;
  if (key === 'bro' || key === 'mentor') return config.billyVoiceId.trim();
  return config.pickmeVoiceId.trim();
}

export function loadAgentConfig(): AgentConfig {
  const issues: string[] = [];
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    lastMigrationReport = { migrated: false, issues: [], summary: 'SSR' };
    return DEFAULT_AGENT_CONFIG;
  }

  try {
    const raw = window.localStorage.getItem(AGENT_CONFIG_STORAGE_KEY);
    if (!raw) {
      lastMigrationReport = { migrated: false, issues: [], summary: 'чисто (дефолт)' };
      return DEFAULT_AGENT_CONFIG;
    }

    const p = JSON.parse(raw) as Record<string, unknown>;
    let needsSave = false;

    const legacyEngine = typeof p.ttsEngine === 'string' ? p.ttsEngine : undefined;
    const rawProvider = typeof p.voiceProvider === 'string' ? p.voiceProvider : undefined;
    let voiceProvider: AgentVoiceProvider = DEFAULT_AGENT_CONFIG.voiceProvider;

    if (rawProvider && VALID_PROVIDERS.has(rawProvider as AgentVoiceProvider)) {
      voiceProvider = rawProvider as AgentVoiceProvider;
    } else if (rawProvider) {
      issues.push(`неверный провайдер ${rawProvider} → hybrid`);
      voiceProvider = 'hybrid';
      needsSave = true;
    } else if (legacyEngine === 'server') {
      issues.push('старый движок server → gemini_tts');
      voiceProvider = 'gemini_tts';
      needsSave = true;
    } else if (legacyEngine) {
      issues.push(`старый движок ${legacyEngine} → hybrid`);
      voiceProvider = 'hybrid';
      needsSave = true;
    }

    let removedLegacyCount = 0;
    for (const key of LEGACY_KEYS) {
      if (key in p) {
        removedLegacyCount += 1;
        needsSave = true;
      }
    }
    if (removedLegacyCount > 0) {
      issues.push(`очищены старые поля (${removedLegacyCount})`);
    }

    let voiceVolume = DEFAULT_AGENT_CONFIG.voiceVolume;
    if (typeof p.voiceVolume === 'number' && Number.isFinite(p.voiceVolume)) {
      if (p.voiceVolume <= 0.05) {
        voiceVolume = 1;
        issues.push(`громкость ${p.voiceVolume} → 100%`);
        needsSave = true;
      } else {
        voiceVolume = Math.max(0.05, Math.min(1, p.voiceVolume));
      }
    }

    let voiceRate = DEFAULT_AGENT_CONFIG.voiceRate;
    if (typeof p.voiceRate === 'number' && Number.isFinite(p.voiceRate)) {
      if (p.voiceRate < 0.7 || p.voiceRate > 1.35) {
        voiceRate = 1;
        issues.push(`скорость ${p.voiceRate} → 1.0`);
        needsSave = true;
      } else {
        voiceRate = clampNum(p.voiceRate, 0.8, 1.3, 1);
      }
    }

    const rawAutoSpeak = typeof p.autoSpeak === 'boolean' ? p.autoSpeak : DEFAULT_AGENT_CONFIG.autoSpeak;
    let autoSpeak = rawAutoSpeak;
    let ttsMuted = typeof p.ttsMuted === 'boolean' ? p.ttsMuted : DEFAULT_AGENT_CONFIG.ttsMuted;
    if (p.ttsEnabled === false && legacyEngine) {
      autoSpeak = true;
      ttsMuted = false;
      issues.push('сброшен старый mute');
      needsSave = true;
    }

    const rawPerms = (p.permissions ?? {}) as Partial<Record<AgentPermissionCategory, AgentPermissionPolicy>>;
    const safePolicy = (cat: AgentPermissionCategory, fallback: AgentPermissionPolicy): AgentPermissionPolicy => {
      const val = rawPerms[cat];
      if (!val || !VALID_POLICIES.has(val)) return fallback;
      if (cat === 'destructive' && val === 'allow') return 'ask';
      return val;
    };

    const pos = p.chibiPosition as { xRatio?: unknown; yRatio?: unknown } | undefined;
    const preset: AgentPresetId =
      typeof p.preset === 'string' && VALID_PRESETS.has(p.preset as AgentPresetId)
        ? (p.preset as AgentPresetId)
        : DEFAULT_AGENT_CONFIG.preset;

    const config: AgentConfig = {
      holdToAiEnabled: typeof p.holdToAiEnabled === 'boolean' ? p.holdToAiEnabled : DEFAULT_AGENT_CONFIG.holdToAiEnabled,
      holdDurationMs: Math.round(clampNum(p.holdDurationMs, 350, 900, DEFAULT_AGENT_CONFIG.holdDurationMs)),
      autoListenOnHold: typeof p.autoListenOnHold === 'boolean' ? p.autoListenOnHold : DEFAULT_AGENT_CONFIG.autoListenOnHold,
      displayMode:
        typeof p.displayMode === 'string' && VALID_MODES.has(p.displayMode as AgentDisplayMode)
          ? (p.displayMode as AgentDisplayMode)
          : DEFAULT_AGENT_CONFIG.displayMode,
      preset,
      agentName:
        typeof p.agentName === 'string' && p.agentName.trim()
          ? p.agentName.trim().slice(0, 40)
          : AGENT_PRESETS[preset].defaultName,
      userName: typeof p.userName === 'string' ? p.userName.trim().slice(0, 40) : '',
      accentColor:
        typeof p.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(p.accentColor)
          ? p.accentColor
          : AGENT_PRESETS[preset].defaultAccent,
      commStyle:
        typeof p.commStyle === 'string' && VALID_STYLES.has(p.commStyle as AgentCommStyle)
          ? (p.commStyle as AgentCommStyle)
          : DEFAULT_AGENT_CONFIG.commStyle,
      customPrompt: typeof p.customPrompt === 'string' ? p.customPrompt.slice(0, 600) : '',
      voiceProvider,
      voiceCharacter:
        typeof p.voiceCharacter === 'string' && VALID_CHARACTERS.has(p.voiceCharacter as AgentVoiceCharacter)
          ? (p.voiceCharacter as AgentVoiceCharacter)
          : preset === 'bro' || preset === 'mentor'
            ? 'wise_male'
            : 'gentle_female',
      voicePriority: p.voicePriority === 'speed' ? 'speed' : 'quality',
      femaleEdgeVoice: p.femaleEdgeVoice === 'dariya' ? 'dariya' : 'svetlana',
      femaleGeminiVoice: p.femaleGeminiVoice === 'Kore' ? 'Kore' : 'Zephyr',
      geminiVoice:
        typeof p.geminiVoice === 'string' && VALID_GEMINI_VOICES.has(p.geminiVoice as AgentGeminiVoice)
          ? (p.geminiVoice as AgentGeminiVoice)
          : preset === 'bro' || preset === 'mentor'
            ? 'Charon'
            : 'Aoede',
      geminiFallbackToEdge: typeof p.geminiFallbackToEdge === 'boolean' ? p.geminiFallbackToEdge : false,
      warmDeEsser: typeof p.warmDeEsser === 'boolean' ? p.warmDeEsser : DEFAULT_AGENT_CONFIG.warmDeEsser,
      hdOnlyVoices: typeof p.hdOnlyVoices === 'boolean' ? p.hdOnlyVoices : DEFAULT_AGENT_CONFIG.hdOnlyVoices,
      voiceGender: p.voiceGender === 'male' ? 'male' : 'female',
      voiceUri: typeof p.voiceUri === 'string' ? p.voiceUri : '',
      voicePitch: clampNum(p.voicePitch, 0.7, 1.3, AGENT_PRESETS[preset].defaultPitch),
      voiceRate,
      voiceVolume,
      reactionClipsEnabled:
        typeof p.reactionClipsEnabled === 'boolean'
          ? p.reactionClipsEnabled
          : DEFAULT_AGENT_CONFIG.reactionClipsEnabled,
      billyVoiceId: sanitizeVoiceIdField(p.billyVoiceId),
      pickmeVoiceId: sanitizeVoiceIdField(p.pickmeVoiceId),
      speedMode:
        typeof p.speedMode === 'string' && VALID_SPEED_MODES.has(p.speedMode as AgentSpeedMode)
          ? (p.speedMode as AgentSpeedMode)
          : DEFAULT_AGENT_CONFIG.speedMode,
      autoSpeak,
      ttsMuted,
      permissions: {
        navigation: safePolicy('navigation', DEFAULT_AGENT_CONFIG.permissions.navigation),
        read_data: safePolicy('read_data', DEFAULT_AGENT_CONFIG.permissions.read_data),
        write_health: safePolicy('write_health', DEFAULT_AGENT_CONFIG.permissions.write_health),
        write_notes: safePolicy('write_notes', DEFAULT_AGENT_CONFIG.permissions.write_notes),
        change_settings: safePolicy('change_settings', DEFAULT_AGENT_CONFIG.permissions.change_settings),
        destructive: safePolicy('destructive', 'ask'),
      },
      proactiveEnabled: typeof p.proactiveEnabled === 'boolean' ? p.proactiveEnabled : DEFAULT_AGENT_CONFIG.proactiveEnabled,
      proactiveFrequency:
        typeof p.proactiveFrequency === 'string' && VALID_FREQS.has(p.proactiveFrequency as AgentProactiveFrequency)
          ? (p.proactiveFrequency as AgentProactiveFrequency)
          : DEFAULT_AGENT_CONFIG.proactiveFrequency,
      proactiveSpeak: typeof p.proactiveSpeak === 'boolean' ? p.proactiveSpeak : false,
      quietHoursStart: Math.round(clampNum(p.quietHoursStart, 0, 23, 23)),
      quietHoursEnd: Math.round(clampNum(p.quietHoursEnd, 0, 23, 8)),
      mutedTodayDate: typeof p.mutedTodayDate === 'string' ? p.mutedTodayDate : '',
      chibiPosition: {
        xRatio: clampNum(pos?.xRatio, 0.04, 0.96, DEFAULT_AGENT_CONFIG.chibiPosition.xRatio),
        yRatio: clampNum(pos?.yRatio, 0.08, 0.92, DEFAULT_AGENT_CONFIG.chibiPosition.yRatio),
      },
    };

    if (needsSave) {
      saveAgentConfig(config);
      lastMigrationReport = {
        migrated: true,
        issues,
        summary: `исправлено (${issues.join(', ')})`,
      };
    } else {
      lastMigrationReport = {
        migrated: false,
        issues: [],
        summary: 'ок',
      };
    }

    return config;
  } catch {
    lastMigrationReport = {
      migrated: true,
      issues: ['битый JSON → дефолт'],
      summary: 'битый JSON → сброшено к дефолту',
    };
    saveAgentConfig(DEFAULT_AGENT_CONFIG);
    return DEFAULT_AGENT_CONFIG;
  }
}

export function saveAgentConfig(config: AgentConfig): void {
  try {
    window.localStorage.setItem(AGENT_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function isWithinQuietHours(config: AgentConfig, now = new Date()): boolean {
  const hour = now.getHours();
  const { quietHoursStart: start, quietHoursEnd: end } = config;
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

export function getProactiveRangeMs(freq: AgentProactiveFrequency): [number, number] {
  switch (freq) {
    case 'rare':
      return [30 * 60_000, 55 * 60_000];
    case 'frequent':
      return [6 * 60_000, 14 * 60_000];
    case 'moderate':
    default:
      return [15 * 60_000, 32 * 60_000];
  }
}
