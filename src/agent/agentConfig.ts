import { clampAnimeTuner, DEFAULT_ANIME_TUNER, type AnimeTunerConfig } from './audioDsp';

export const AGENT_CONFIG_STORAGE_KEY = 'netguard_agent_config_v1';

export type AgentDisplayMode = 'off' | 'minimal' | 'chibi' | 'full' | 'waifu';
export type AgentPresetId = 'bro' | 'waifu' | 'chibi' | 'mentor';
export type AgentCommStyle = 'friendly' | 'caring' | 'business' | 'humorous' | 'custom';
export type AgentVoiceGender = 'female' | 'male';
export type AgentTtsEngine = 'auto' | 'browser' | 'server' | 'edge_neural' | 'zip_onnx' | 'zip_audiopack' | 'external_tts';
export type AgentAudioPackMode = 'combo' | 'pack_only';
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
  voiceGender: AgentVoiceGender;
  voiceUri: string; // '' = auto
  voicePitch: number; // 0.6..1.5
  voiceRate: number; // 0.7..1.4
  voiceVolume: number; // 0.1..1
  ttsEngine: AgentTtsEngine;
  activeVoicePackId: string; // '' = none
  presetVoicePacks: Partial<Record<AgentPresetId, string>>;
  audioPackMode: AgentAudioPackMode;
  externalTtsUrl: string;
  onnxSpeakerIds: Record<string, number>;
  animeTuner: AnimeTunerConfig;
  alyaMode: boolean; // RU + optional [jp: ...] interjections for Waifu preset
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
  title: string;
  subtitle: string;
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
    title: 'Кибер-Бро',
    subtitle: 'Дружелюбный напарник с лёгким юмором, без токсичности',
    defaultName: 'Кай',
    defaultGender: 'male',
    defaultStyle: 'friendly',
    defaultAccent: '#F59E0B',
    defaultPitch: 0.92,
    defaultRate: 1.02,
    defaultMode: 'full',
  },
  waifu: {
    id: 'waifu',
    title: 'Вайфу / Кибер-тян',
    subtitle: 'Тёплая, заботливая и слегка игривая аниме-компаньонка',
    defaultName: 'Мира',
    defaultGender: 'female',
    defaultStyle: 'caring',
    defaultAccent: '#10B981',
    defaultPitch: 1.12,
    defaultRate: 1.02,
    defaultMode: 'waifu',
  },
  chibi: {
    id: 'chibi',
    title: 'Чиби-страж',
    subtitle: 'Компактный кибер-маскот в углу экрана в стиле HUD',
    defaultName: 'Пикси',
    defaultGender: 'female',
    defaultStyle: 'humorous',
    defaultAccent: '#FBBF24',
    defaultPitch: 1.22,
    defaultRate: 1.06,
    defaultMode: 'chibi',
  },
  mentor: {
    id: 'mentor',
    title: 'Спокойный Ментор',
    subtitle: 'Собранный и деликатный коуч по здоровью и дисциплине',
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
  agentName: 'Мира',
  userName: '',
  accentColor: '#10B981',
  commStyle: 'caring',
  customPrompt: '',
  voiceGender: 'female',
  voiceUri: '',
  voicePitch: 1.12,
  voiceRate: 1.02,
  voiceVolume: 1,
  ttsEngine: 'auto',
  activeVoicePackId: '',
  presetVoicePacks: {},
  audioPackMode: 'combo',
  externalTtsUrl: '',
  onnxSpeakerIds: {},
  animeTuner: DEFAULT_ANIME_TUNER,
  alyaMode: false,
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
const VALID_TTS_ENGINES = new Set<AgentTtsEngine>(['auto', 'browser', 'server', 'edge_neural', 'zip_onnx', 'zip_audiopack', 'external_tts']);
const VALID_SPEED_MODES = new Set<AgentSpeedMode>(['auto', 'fast', 'accurate']);

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function loadAgentConfig(): AgentConfig {
  if (typeof window === 'undefined') return DEFAULT_AGENT_CONFIG;
  try {
    const raw = window.localStorage.getItem(AGENT_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_AGENT_CONFIG;
    const p = JSON.parse(raw) as Partial<AgentConfig>;
    const rawPerms = (p.permissions ?? {}) as Partial<Record<AgentPermissionCategory, AgentPermissionPolicy>>;
    const safePolicy = (cat: AgentPermissionCategory, fallback: AgentPermissionPolicy): AgentPermissionPolicy => {
      const val = rawPerms[cat];
      if (!val || !VALID_POLICIES.has(val)) return fallback;
      // Destructive actions can NEVER be auto-allowed
      if (cat === 'destructive' && val === 'allow') return 'ask';
      return val;
    };

    const pos = p.chibiPosition;
    return {
      holdToAiEnabled: typeof p.holdToAiEnabled === 'boolean' ? p.holdToAiEnabled : DEFAULT_AGENT_CONFIG.holdToAiEnabled,
      holdDurationMs: Math.round(clampNum(p.holdDurationMs, 350, 900, DEFAULT_AGENT_CONFIG.holdDurationMs)),
      autoListenOnHold: typeof p.autoListenOnHold === 'boolean' ? p.autoListenOnHold : DEFAULT_AGENT_CONFIG.autoListenOnHold,
      displayMode: p.displayMode && VALID_MODES.has(p.displayMode) ? p.displayMode : DEFAULT_AGENT_CONFIG.displayMode,
      preset: p.preset && VALID_PRESETS.has(p.preset) ? p.preset : DEFAULT_AGENT_CONFIG.preset,
      agentName: typeof p.agentName === 'string' && p.agentName.trim() ? p.agentName.trim().slice(0, 40) : DEFAULT_AGENT_CONFIG.agentName,
      userName: typeof p.userName === 'string' ? p.userName.trim().slice(0, 40) : '',
      accentColor: typeof p.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(p.accentColor)
        ? p.accentColor
        : DEFAULT_AGENT_CONFIG.accentColor,
      commStyle: p.commStyle && VALID_STYLES.has(p.commStyle) ? p.commStyle : DEFAULT_AGENT_CONFIG.commStyle,
      customPrompt: typeof p.customPrompt === 'string' ? p.customPrompt.slice(0, 600) : '',
      voiceGender: p.voiceGender === 'male' ? 'male' : 'female',
      voiceUri: typeof p.voiceUri === 'string' ? p.voiceUri : '',
      voicePitch: clampNum(p.voicePitch, 0.6, 1.5, DEFAULT_AGENT_CONFIG.voicePitch),
      voiceRate: clampNum(p.voiceRate, 0.7, 1.4, DEFAULT_AGENT_CONFIG.voiceRate),
      voiceVolume: clampNum(p.voiceVolume, 0.1, 1, DEFAULT_AGENT_CONFIG.voiceVolume),
      ttsEngine: p.ttsEngine && VALID_TTS_ENGINES.has(p.ttsEngine) ? p.ttsEngine : DEFAULT_AGENT_CONFIG.ttsEngine,
      activeVoicePackId: typeof p.activeVoicePackId === 'string' ? p.activeVoicePackId : '',
      presetVoicePacks: p.presetVoicePacks && typeof p.presetVoicePacks === 'object' ? p.presetVoicePacks : {},
      audioPackMode: p.audioPackMode === 'pack_only' ? 'pack_only' : 'combo',
      externalTtsUrl: typeof p.externalTtsUrl === 'string' ? p.externalTtsUrl.slice(0, 300) : '',
      onnxSpeakerIds: p.onnxSpeakerIds && typeof p.onnxSpeakerIds === 'object' ? p.onnxSpeakerIds : {},
      animeTuner: clampAnimeTuner(p.animeTuner),
      alyaMode: typeof p.alyaMode === 'boolean' ? p.alyaMode : DEFAULT_AGENT_CONFIG.alyaMode,
      speedMode: p.speedMode && VALID_SPEED_MODES.has(p.speedMode) ? p.speedMode : DEFAULT_AGENT_CONFIG.speedMode,
      autoSpeak: typeof p.autoSpeak === 'boolean' ? p.autoSpeak : DEFAULT_AGENT_CONFIG.autoSpeak,
      ttsMuted: typeof p.ttsMuted === 'boolean' ? p.ttsMuted : DEFAULT_AGENT_CONFIG.ttsMuted,
      permissions: {
        navigation: safePolicy('navigation', DEFAULT_AGENT_CONFIG.permissions.navigation),
        read_data: safePolicy('read_data', DEFAULT_AGENT_CONFIG.permissions.read_data),
        write_health: safePolicy('write_health', DEFAULT_AGENT_CONFIG.permissions.write_health),
        write_notes: safePolicy('write_notes', DEFAULT_AGENT_CONFIG.permissions.write_notes),
        change_settings: safePolicy('change_settings', DEFAULT_AGENT_CONFIG.permissions.change_settings),
        destructive: safePolicy('destructive', 'ask'),
      },
      proactiveEnabled: typeof p.proactiveEnabled === 'boolean' ? p.proactiveEnabled : DEFAULT_AGENT_CONFIG.proactiveEnabled,
      proactiveFrequency: p.proactiveFrequency && VALID_FREQS.has(p.proactiveFrequency)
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
  } catch {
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

/**
 * Resolves the voice pack bound to a specific character preset (waifu / bro / chibi / mentor),
 * falling back to the globally selected `activeVoicePackId`.
 */
export function resolveVoicePackIdForPreset(config: AgentConfig, preset?: AgentPresetId): string {
  const key = preset ?? config.preset;
  const bound = config.presetVoicePacks?.[key];
  if (typeof bound === 'string' && bound.trim()) return bound;
  return config.activeVoicePackId || '';
}
