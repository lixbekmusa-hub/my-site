export const AGENT_CONFIG_STORAGE_KEY = 'netguard_agent_config_v1';

export type AgentDisplayMode = 'off' | 'minimal' | 'chibi' | 'full' | 'waifu';
export type AgentPresetId = 'bro' | 'waifu' | 'chibi' | 'mentor';
export type AgentCommStyle = 'friendly' | 'caring' | 'business' | 'humorous' | 'custom';
export type AgentVoiceGender = 'female' | 'male';
export type AgentVoiceProvider = 'hybrid' | 'web_speech' | 'fish_audio' | 'elevenlabs';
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
  voiceGender: AgentVoiceGender;
  voiceUri: string; // '' = auto
  voicePitch: number; // 0.70..1.30 (allows Billy 0.78 & Pick-Me 1.12)
  voiceRate: number; // 0.80..1.30
  voiceVolume: number; // 0.1..1.0
  reactionClipsEnabled: boolean;
  billyVoiceId: string; // public cloud Voice ID (Fish Audio / ElevenLabs)
  pickmeVoiceId: string; // public cloud Voice ID (Fish Audio / ElevenLabs)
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
  sampleLine: string;
  defaultName: string;
  defaultGender: AgentVoiceGender;
  defaultStyle: AgentCommStyle;
  defaultAccent: string;
  defaultPitch: number;
  defaultRate: number;
  defaultMode: AgentDisplayMode;
}

export const AGENT_PRESETS: Record<AgentPresetId, AgentPresetMeta> = {
  bro: {
    id: 'bro',
    badge: '💪',
    title: 'Билли Херрингтон',
    subtitle: 'Добрый старший бро из зала: белок, вода, осанка Chin Tucks и позитив без токсичности',
    sampleLine: 'Здорово, чемпион! Отличный настрой. Выпей стакан воды, расправь плечи и погнали делать результат!',
    defaultName: 'Билли',
    defaultGender: 'male',
    defaultStyle: 'friendly',
    defaultAccent: '#F59E0B',
    defaultPitch: 0.78,
    defaultRate: 0.96,
    defaultMode: 'full',
  },
  waifu: {
    id: 'waifu',
    badge: '🎀',
    title: 'Пикми-няшка',
    subtitle: 'Милая, заботливая и игривая помощница на чистом живом русском языке',
    sampleLine: 'Приветик, солнышко! Ты сегодня такой молодец! Не забудь попить водички и не ешь солёное на ночь, ладно?',
    defaultName: 'Пикми-няшка',
    defaultGender: 'female',
    defaultStyle: 'caring',
    defaultAccent: '#F472B6',
    defaultPitch: 1.12,
    defaultRate: 1.04,
    defaultMode: 'waifu',
  },
  chibi: {
    id: 'chibi',
    badge: '✨',
    title: 'Чиби-страж',
    subtitle: 'Компактный кибер-маскот в углу экрана в стиле HUD',
    sampleLine: 'Привет! Я Пикси, слежу за твоим фокусом и балансом воды.',
    defaultName: 'Пикси',
    defaultGender: 'female',
    defaultStyle: 'humorous',
    defaultAccent: '#FBBF24',
    defaultPitch: 1.1,
    defaultRate: 1.05,
    defaultMode: 'chibi',
  },
  mentor: {
    id: 'mentor',
    badge: '🧠',
    title: 'Спокойный Ментор',
    subtitle: 'Собранный и деликатный коуч по здоровью и дисциплине',
    sampleLine: 'Добрый день. Проверяем показатели воды, питания и план на сегодня.',
    defaultName: 'Орион',
    defaultGender: 'male',
    defaultStyle: 'business',
    defaultAccent: '#34D399',
    defaultPitch: 0.88,
    defaultRate: 0.97,
    defaultMode: 'full',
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
  agentName: 'Пикми-няшка',
  userName: '',
  accentColor: '#F472B6',
  commStyle: 'caring',
  customPrompt: '',
  voiceProvider: 'hybrid',
  voiceGender: 'female',
  voiceUri: '',
  voicePitch: 1.12,
  voiceRate: 1.04,
  voiceVolume: 1.0,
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
const VALID_POLICIES = new Set<AgentPermissionPolicy>(['allow', 'ask', 'deny']);
const VALID_FREQS = new Set<AgentProactiveFrequency>(['rare', 'moderate', 'frequent']);
const VALID_PROVIDERS = new Set<AgentVoiceProvider>(['hybrid', 'web_speech', 'fish_audio', 'elevenlabs']);
const VALID_SPEED_MODES = new Set<AgentSpeedMode>(['auto', 'fast', 'accurate']);

const LEGACY_KEYS = [
  'ttsEngine',
  'audioPackMode',
  'activeVoicePackId',
  'presetVoicePacks',
  'externalTtsUrl',
  'externalTtsMode',
  'externalTtsStreaming',
  'externalTtsUseProxy',
  'externalTtsRefText',
  'externalTtsHfFnIndex',
  'onnxSpeakerIds',
  'animeTuner',
  'alyaMode',
  'ttsEnabled',
  'voiceId',
] as const;

let lastMigrationReport = {
  migrated: false,
  fixes: [] as string[],
  summary: 'OK',
};

export function getLastMigrationReport(): { migrated: boolean; fixes: string[]; summary: string } {
  return lastMigrationReport;
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function sanitizeVoiceId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 80);
  return /^[a-zA-Z0-9_-]{0,80}$/.test(trimmed) ? trimmed : '';
}

export function loadAgentConfig(): AgentConfig {
  if (typeof window === 'undefined') return DEFAULT_AGENT_CONFIG;
  const fixes: string[] = [];
  try {
    const raw = window.localStorage.getItem(AGENT_CONFIG_STORAGE_KEY);
    if (!raw) {
      lastMigrationReport = { migrated: false, fixes: [], summary: 'OK (чистые настройки)' };
      return DEFAULT_AGENT_CONFIG;
    }

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const p = parsed as Partial<AgentConfig>;
    let needsSave = false;

    // 1. Detect & migrate removed legacy voice providers
    const rawLegacyEngine = typeof parsed.ttsEngine === 'string' ? parsed.ttsEngine : undefined;
    const rawProvider = typeof parsed.voiceProvider === 'string' ? parsed.voiceProvider : undefined;
    let voiceProvider: AgentVoiceProvider = 'hybrid';
    if (rawProvider && VALID_PROVIDERS.has(rawProvider as AgentVoiceProvider)) {
      voiceProvider = rawProvider as AgentVoiceProvider;
    } else if (rawProvider) {
      voiceProvider = 'hybrid';
      fixes.push(`провайдер ${rawProvider} → hybrid`);
      needsSave = true;
    } else if (rawLegacyEngine) {
      voiceProvider = 'hybrid';
      fixes.push(`старый движок ${rawLegacyEngine} → hybrid`);
      needsSave = true;
    }

    // 2. Check legacy keys cleanup
    const foundLegacyKeys = LEGACY_KEYS.filter((k) => k in parsed);
    if (foundLegacyKeys.length > 0) {
      needsSave = true;
      fixes.push(`очищены старые поля (${foundLegacyKeys.length})`);
    }

    // 3. Normalize broken volume (e.g. 0 or NaN)
    const rawVol = parsed.voiceVolume;
    let voiceVolume = DEFAULT_AGENT_CONFIG.voiceVolume;
    if (typeof rawVol !== 'number' || !Number.isFinite(rawVol) || rawVol <= 0.05) {
      voiceVolume = 1.0;
      if (rawVol !== undefined) {
        fixes.push(`громкость ${String(rawVol)} → 100%`);
        needsSave = true;
      }
    } else {
      voiceVolume = clampNum(rawVol, 0.1, 1.0, 1.0);
    }

    // 4. Normalize rate & pitch
    const rawRate = parsed.voiceRate;
    const preset: AgentPresetId =
      p.preset && VALID_PRESETS.has(p.preset) ? p.preset : DEFAULT_AGENT_CONFIG.preset;
    const presetMeta = AGENT_PRESETS[preset];
    let voiceRate = presetMeta.defaultRate;
    if (typeof rawRate !== 'number' || !Number.isFinite(rawRate) || rawRate < 0.5 || rawRate > 1.8) {
      voiceRate = 1.0;
      if (rawRate !== undefined) {
        fixes.push(`скорость ${String(rawRate)} → 1.0`);
        needsSave = true;
      }
    } else {
      voiceRate = clampNum(rawRate, 0.8, 1.3, 1.0);
    }

    const voicePitch = clampNum(p.voicePitch, 0.7, 1.3, presetMeta.defaultPitch);

    // 5. Repair silence caused by legacy broken engines + muted/disabled state
    let autoSpeak = typeof p.autoSpeak === 'boolean' ? p.autoSpeak : DEFAULT_AGENT_CONFIG.autoSpeak;
    let ttsMuted = typeof p.ttsMuted === 'boolean' ? p.ttsMuted : DEFAULT_AGENT_CONFIG.ttsMuted;
    if (parsed.ttsEnabled === false && !rawLegacyEngine) {
      autoSpeak = true;
      ttsMuted = false;
      fixes.push('старый ttsEnabled:false → ВКЛ');
      needsSave = true;
    } else if (rawLegacyEngine && rawLegacyEngine !== 'browser' && rawLegacyEngine !== 'auto') {
      // Unmute if a dead engine previously forced silence
      if (ttsMuted || !autoSpeak) {
        autoSpeak = true;
        ttsMuted = false;
        fixes.push('снята тишина после старого движка');
        needsSave = true;
      }
    }

    const rawPerms = (p.permissions ?? {}) as Partial<Record<AgentPermissionCategory, AgentPermissionPolicy>>;
    const safePolicy = (cat: AgentPermissionCategory, fallback: AgentPermissionPolicy): AgentPermissionPolicy => {
      const val = rawPerms[cat];
      if (!val || !VALID_POLICIES.has(val)) return fallback;
      if (cat === 'destructive' && val === 'allow') return 'ask';
      return val;
    };

    const pos = p.chibiPosition;
    const config: AgentConfig = {
      holdToAiEnabled: typeof p.holdToAiEnabled === 'boolean' ? p.holdToAiEnabled : DEFAULT_AGENT_CONFIG.holdToAiEnabled,
      holdDurationMs: Math.round(clampNum(p.holdDurationMs, 350, 900, DEFAULT_AGENT_CONFIG.holdDurationMs)),
      autoListenOnHold: typeof p.autoListenOnHold === 'boolean' ? p.autoListenOnHold : DEFAULT_AGENT_CONFIG.autoListenOnHold,
      displayMode: p.displayMode && VALID_MODES.has(p.displayMode) ? p.displayMode : DEFAULT_AGENT_CONFIG.displayMode,
      preset,
      agentName:
        typeof p.agentName === 'string' && p.agentName.trim()
          ? p.agentName.trim().slice(0, 40)
          : presetMeta.defaultName,
      userName: typeof p.userName === 'string' ? p.userName.trim().slice(0, 40) : '',
      accentColor:
        typeof p.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(p.accentColor)
          ? p.accentColor
          : presetMeta.defaultAccent,
      commStyle: p.commStyle && VALID_STYLES.has(p.commStyle) ? p.commStyle : DEFAULT_AGENT_CONFIG.commStyle,
      customPrompt: typeof p.customPrompt === 'string' ? p.customPrompt.slice(0, 600) : '',
      voiceProvider,
      voiceGender: p.voiceGender === 'male' ? 'male' : presetMeta.defaultGender,
      voiceUri: typeof p.voiceUri === 'string' ? p.voiceUri : '',
      voicePitch,
      voiceRate,
      voiceVolume,
      reactionClipsEnabled: typeof p.reactionClipsEnabled === 'boolean' ? p.reactionClipsEnabled : true,
      billyVoiceId: sanitizeVoiceId(p.billyVoiceId),
      pickmeVoiceId: sanitizeVoiceId(p.pickmeVoiceId),
      speedMode: p.speedMode && VALID_SPEED_MODES.has(p.speedMode) ? p.speedMode : DEFAULT_AGENT_CONFIG.speedMode,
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
        p.proactiveFrequency && VALID_FREQS.has(p.proactiveFrequency)
          ? p.proactiveFrequency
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
        fixes,
        summary: `исправлено (${fixes.join(', ')})`,
      };
    } else {
      lastMigrationReport = { migrated: false, fixes: [], summary: 'OK' };
    }
    return config;
  } catch {
    saveAgentConfig(DEFAULT_AGENT_CONFIG);
    lastMigrationReport = {
      migrated: true,
      fixes: ['сброшен битый JSON localStorage'],
      summary: 'сброшен битый JSON настроек → default',
    };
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
