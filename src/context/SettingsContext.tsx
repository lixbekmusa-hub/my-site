import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  playCyberSound,
  type SoundEffectType,
  type SoundTriggersConfig,
} from '../services/soundService';

export const SETTINGS_STORAGE_KEY = 'netguard_settings_v1';

export type ThemeId = 'cyber-milk' | 'cyber-obsidian' | 'crimson-alert' | 'oled-black';
export type DensityMode = 'comfortable' | 'compact';
export type MonoFontId = 'JetBrains Mono' | 'Fira Code' | 'Geist Mono';
export type AnimationLevel = 'max' | 'balanced' | 'performance';
export type AiPersonaId = 'mentor' | 'sensei' | 'senior';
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
export type CanvasFpsLimit = 30 | 60;

export interface NetGuardSettings {
  theme: ThemeId;
  showGrid: boolean;
  density: DensityMode;
  monoFont: MonoFontId;
  soundEnabled: boolean;
  soundVolume: number; // 0..100
  soundTriggers: SoundTriggersConfig;
  animationsLevel: AnimationLevel;
  showNoteBall: boolean;
  canvasFps: CanvasFpsLimit;
  aiPersona: AiPersonaId;
  activeAiProvider: AiProviderId;
}

export const DEFAULT_SETTINGS: NetGuardSettings = {
  theme: 'cyber-milk',
  showGrid: true,
  density: 'comfortable',
  monoFont: 'JetBrains Mono',
  soundEnabled: false,
  soundVolume: 45,
  soundTriggers: {
    terminal: true,
    ui: true,
    success: true,
    alert: true,
  },
  animationsLevel: 'max',
  showNoteBall: true,
  canvasFps: 60,
  aiPersona: 'mentor',
  activeAiProvider: 'gemini',
};

const VALID_THEMES = new Set<ThemeId>(['cyber-milk', 'cyber-obsidian', 'crimson-alert', 'oled-black']);
const VALID_FONTS = new Set<MonoFontId>(['JetBrains Mono', 'Fira Code', 'Geist Mono']);
const VALID_ANIM_LEVELS = new Set<AnimationLevel>(['max', 'balanced', 'performance']);
const VALID_PERSONAS = new Set<AiPersonaId>(['mentor', 'sensei', 'senior']);
const VALID_PROVIDERS = new Set<AiProviderId>([
  'gemini',
  'groq',
  'openrouter',
  'tooken',
  'cloudflare',
  'nvidia',
  'cohere',
  'openai',
  'deepseek',
]);

function monoFontStack(font: MonoFontId): string {
  return `"${font}", ui-monospace, SFMono-Regular, Menlo, monospace`;
}

export function loadSettings(): NetGuardSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<NetGuardSettings>;
    const triggers = parsed.soundTriggers;
    return {
      theme: parsed.theme && VALID_THEMES.has(parsed.theme) ? parsed.theme : DEFAULT_SETTINGS.theme,
      showGrid: typeof parsed.showGrid === 'boolean' ? parsed.showGrid : DEFAULT_SETTINGS.showGrid,
      density: parsed.density === 'compact' ? 'compact' : 'comfortable',
      monoFont: parsed.monoFont && VALID_FONTS.has(parsed.monoFont) ? parsed.monoFont : DEFAULT_SETTINGS.monoFont,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
      soundVolume: typeof parsed.soundVolume === 'number' && Number.isFinite(parsed.soundVolume)
        ? Math.max(0, Math.min(100, Math.round(parsed.soundVolume)))
        : DEFAULT_SETTINGS.soundVolume,
      soundTriggers: {
        terminal: typeof triggers?.terminal === 'boolean' ? triggers.terminal : true,
        ui: typeof triggers?.ui === 'boolean' ? triggers.ui : true,
        success: typeof triggers?.success === 'boolean' ? triggers.success : true,
        alert: typeof triggers?.alert === 'boolean' ? triggers.alert : true,
      },
      animationsLevel: parsed.animationsLevel && VALID_ANIM_LEVELS.has(parsed.animationsLevel)
        ? parsed.animationsLevel
        : DEFAULT_SETTINGS.animationsLevel,
      showNoteBall: typeof parsed.showNoteBall === 'boolean' ? parsed.showNoteBall : DEFAULT_SETTINGS.showNoteBall,
      canvasFps: parsed.canvasFps === 30 ? 30 : 60,
      aiPersona: parsed.aiPersona && VALID_PERSONAS.has(parsed.aiPersona) ? parsed.aiPersona : DEFAULT_SETTINGS.aiPersona,
      activeAiProvider: parsed.activeAiProvider && VALID_PROVIDERS.has(parsed.activeAiProvider)
        ? parsed.activeAiProvider
        : DEFAULT_SETTINGS.activeAiProvider,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface SettingsContextValue {
  settings: NetGuardSettings;
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  showGrid: boolean;
  setShowGrid: (show: boolean) => void;
  density: DensityMode;
  setDensity: (density: DensityMode) => void;
  monoFont: MonoFontId;
  setMonoFont: (font: MonoFontId) => void;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  soundVolume: number;
  setSoundVolume: (volume: number) => void;
  soundTriggers: SoundTriggersConfig;
  setSoundTrigger: (key: keyof SoundTriggersConfig, enabled: boolean) => void;
  playSound: (type: SoundEffectType, forcePreview?: boolean) => void;
  animationsLevel: AnimationLevel;
  setAnimationsLevel: (level: AnimationLevel) => void;
  showNoteBall: boolean;
  setShowNoteBall: (show: boolean) => void;
  canvasFps: CanvasFpsLimit;
  setCanvasFps: (fps: CanvasFpsLimit) => void;
  aiPersona: AiPersonaId;
  setAiPersona: (persona: AiPersonaId) => void;
  activeAiProvider: AiProviderId;
  setActiveAiProvider: (provider: AiProviderId) => void;
  resetSettings: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<NetGuardSettings>(loadSettings);

  // Sync HTML attributes and CSS variables immediately
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.dataset.grid = settings.showGrid ? 'on' : 'off';
    root.dataset.density = settings.density;
    root.dataset.animLevel = settings.animationsLevel;
    root.style.setProperty('--font-mono', monoFontStack(settings.monoFont));

    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  const update = useCallback(<K extends keyof NetGuardSettings>(key: K, value: NetGuardSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  const setSoundTrigger = useCallback((key: keyof SoundTriggersConfig, enabled: boolean) => {
    setSettings((prev) => ({
      ...prev,
      soundTriggers: { ...prev.soundTriggers, [key]: enabled },
    }));
  }, []);

  const playSound = useCallback(
    (type: SoundEffectType, forcePreview = false) => {
      playCyberSound(
        type,
        {
          enabled: settings.soundEnabled,
          volume: settings.soundVolume,
          triggers: settings.soundTriggers,
        },
        forcePreview,
      );
    },
    [settings.soundEnabled, settings.soundVolume, settings.soundTriggers],
  );

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      theme: settings.theme,
      setTheme: (theme) => update('theme', theme),
      showGrid: settings.showGrid,
      setShowGrid: (show) => update('showGrid', show),
      density: settings.density,
      setDensity: (density) => update('density', density),
      monoFont: settings.monoFont,
      setMonoFont: (font) => update('monoFont', font),
      soundEnabled: settings.soundEnabled,
      setSoundEnabled: (enabled) => update('soundEnabled', enabled),
      soundVolume: settings.soundVolume,
      setSoundVolume: (volume) => update('soundVolume', Math.max(0, Math.min(100, Math.round(volume)))),
      soundTriggers: settings.soundTriggers,
      setSoundTrigger,
      playSound,
      animationsLevel: settings.animationsLevel,
      setAnimationsLevel: (level) => update('animationsLevel', level),
      showNoteBall: settings.showNoteBall,
      setShowNoteBall: (show) => update('showNoteBall', show),
      canvasFps: settings.canvasFps,
      setCanvasFps: (fps) => update('canvasFps', fps),
      aiPersona: settings.aiPersona,
      setAiPersona: (persona) => update('aiPersona', persona),
      activeAiProvider: settings.activeAiProvider,
      setActiveAiProvider: (provider) => update('activeAiProvider', provider),
      resetSettings,
    }),
    [settings, update, setSoundTrigger, playSound, resetSettings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used inside SettingsProvider');
  }
  return ctx;
}
