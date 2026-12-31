import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BrainCircuit,
  Check,
  Download,
  Lock,
  Mic,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {
  AGENT_PRESETS,
  GEMINI_VOICE_CATALOG,
  PERMISSION_LABELS,
  resolveCloudVoiceIdForPreset,
  type AgentCommStyle,
  type AgentConfig,
  type AgentDisplayMode,
  type AgentGeminiVoice,
  type AgentMood,
  type AgentPermissionCategory,
  type AgentPermissionPolicy,
  type AgentPresetId,
  type AgentProactiveFrequency,
  type AgentSpeedMode,
  type AgentVoiceCharacter,
  type AgentVoiceGender,
  type AgentVoiceProvider,
} from '../../agent/agentConfig';
import {
  deleteReactionClip,
  formatClipSize,
  listReactionClipsForPreset,
  REACTION_CLIP_SLOTS,
  saveReactionClip,
  subscribeReactionClips,
  type ReactionClipMeta,
  type ReactionClipSlot,
} from '../../agent/reactionClipsDb';
import {
  clearAllLearningMemory,
  deleteLearnedLesson,
  deleteLearnedShortcut,
  exportLearningMemoryJson,
  getLearningMetricsSnapshot,
  getLessonsSnapshot,
  getShortcutsSnapshot,
  subscribeLearningMemory,
  updateLearnedLesson,
  type LearnedLesson,
  type LearnedShortcut,
} from '../../agent/learningMemory';
import {
  deleteAgentAvatar,
  notifyAvatarsChanged,
  saveAgentAvatar,
} from '../../agent/avatarDb';
import {
  fetchCloudTtsStatus,
  getRussianVoices,
  getVoiceStatus,
  playReactionClip,
  playSpeakerTestChime,
  probeGeminiTtsModels,
  refreshVoices,
  speakText,
  stopSpeaking,
  subscribeVoiceStatus,
  subscribeVoicesChange,
  unlockAudioAndSpeech,
  type CloudTtsStatus,
  type VoiceStatus,
} from '../../agent/speechService';
import { CompanionAvatar, useCustomAvatarUrl } from './CompanionAvatar';

interface AgentSettingsPanelProps {
  config: AgentConfig;
  onUpdateConfig: (updater: (prev: AgentConfig) => AgentConfig) => void;
  onOpenAgent: () => void;
  onTriggerProactiveTip: () => void;
}

const DISPLAY_MODES: Array<{ id: AgentDisplayMode; label: string }> = [
  { id: 'off', label: 'Выкл' },
  { id: 'minimal', label: 'Только чат' },
  { id: 'chibi', label: 'Chibi' },
  { id: 'full', label: 'Полный перс' },
  { id: 'waifu', label: 'Вайфу' },
];

const COMM_STYLES: Array<{ id: AgentCommStyle; label: string }> = [
  { id: 'friendly', label: 'Дружелюбный' },
  { id: 'caring', label: 'Тёплый-заботливый' },
  { id: 'business', label: 'Деловой' },
  { id: 'humorous', label: 'С юмором' },
  { id: 'custom', label: 'Кастомный промт' },
];

const ACCENT_SWATCHES = ['#10B981', '#F59E0B', '#F43F5E', '#38BDF8', '#A855F7'];
const PERM_CATEGORIES: AgentPermissionCategory[] = [
  'navigation',
  'read_data',
  'write_health',
  'write_notes',
  'change_settings',
  'destructive',
];

const SPEED_MODES: Array<{ id: AgentSpeedMode; label: string; hint: string }> = [
  { id: 'auto', label: 'Авто (Умный выбор)', hint: 'Tier 0 для команд и диктовки, low для чата, high для расчётов' },
  { id: 'fast', label: 'Всегда быстро', hint: 'Максимальная скорость: Tier 0 + low даже для сложных вопросов' },
  { id: 'accurate', label: 'Максимум точности', hint: 'Всегда глубокий разбор (high) на все запросы к ИИ' },
];

export function AgentSettingsPanel({
  config,
  onUpdateConfig,
  onOpenAgent,
  onTriggerProactiveTip,
}: AgentSettingsPanelProps) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>(() => getVoiceStatus());
  const [cloudStatus, setCloudStatus] = useState<CloudTtsStatus>({
    geminiConfigured: false,
    fishAudioConfigured: false,
    elevenlabsConfigured: false,
  });
  const [clips, setClips] = useState<Record<ReactionClipSlot, ReactionClipMeta | null>>({
    greeting: null,
    success: null,
    tip: null,
    praise: null,
  });
  const [clipError, setClipError] = useState<string | null>(null);
  const [chimeFeedback, setChimeFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [refreshingVoices, setRefreshingVoices] = useState(false);
  const [probingGemini, setProbingGemini] = useState(false);
  const [previewMood, setPreviewMood] = useState<AgentMood>('idle');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lessons, setLessons] = useState<LearnedLesson[]>(() => getLessonsSnapshot());
  const [shortcuts, setShortcuts] = useState<LearnedShortcut[]>(() => getShortcutsSnapshot());
  const [metrics, setMetrics] = useState(() => getLearningMetricsSnapshot());
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [editingRuleDraft, setEditingRuleDraft] = useState('');
  const [confirmClearMemory, setConfirmClearMemory] = useState(false);
  const portraitInputRef = useRef<HTMLInputElement | null>(null);
  const chibiInputRef = useRef<HTMLInputElement | null>(null);
  const customPortraitUrl = useCustomAvatarUrl('portrait');
  const customChibiUrl = useCustomAvatarUrl('chibi');

  useEffect(() => {
    const unsubStatus = subscribeVoiceStatus(setVoiceStatus);
    const unsubVoices = subscribeVoicesChange(() => {
      setVoices(getRussianVoices());
    });
    const unsubMemory = subscribeLearningMemory(() => {
      setLessons([...getLessonsSnapshot()]);
      setShortcuts([...getShortcutsSnapshot()]);
      setMetrics(getLearningMetricsSnapshot());
    });
    setVoices(getRussianVoices());
    setLessons([...getLessonsSnapshot()]);
    setShortcuts([...getShortcutsSnapshot()]);
    setMetrics(getLearningMetricsSnapshot());
    void fetchCloudTtsStatus().then(setCloudStatus);
    return () => {
      unsubStatus();
      unsubVoices();
      unsubMemory();
    };
  }, []);

  useEffect(() => {
    void listReactionClipsForPreset(config.preset).then(setClips);
    return subscribeReactionClips(() => {
      void listReactionClipsForPreset(config.preset).then(setClips);
    });
  }, [config.preset]);

  const handleStartEditLesson = (lesson: LearnedLesson) => {
    setEditingLessonId(lesson.id);
    setEditingRuleDraft(lesson.expectedRule);
  };

  const handleSaveEditLesson = async () => {
    if (!editingLessonId) return;
    const trimmed = editingRuleDraft.trim();
    if (!trimmed) return;
    await updateLearnedLesson(editingLessonId, { expectedRule: trimmed.slice(0, 260) });
    setEditingLessonId(null);
    setEditingRuleDraft('');
  };

  const handleExportMemory = () => {
    const json = exportLearningMemoryJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `netguard-agent-memory-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleConfirmClearMemory = async () => {
    await clearAllLearningMemory();
    setConfirmClearMemory(false);
    setEditingLessonId(null);
  };

  const handleRefreshVoices = async () => {
    setRefreshingVoices(true);
    unlockAudioAndSpeech();
    const list = await refreshVoices();
    setVoices(list);
    setRefreshingVoices(false);
  };

  const handleTestSpeakers = async () => {
    unlockAudioAndSpeech();
    const res = await playSpeakerTestChime(config.voiceVolume);
    setChimeFeedback({ ok: res.ok, text: res.message });
    window.setTimeout(() => setChimeFeedback(null), 4000);
  };

  const handleUploadClip = async (slot: ReactionClipSlot, file: File | undefined) => {
    if (!file) return;
    setClipError(null);
    try {
      await saveReactionClip(config.preset, slot, file);
    } catch (err: unknown) {
      setClipError(err instanceof Error ? err.message : 'Не удалось сохранить клип.');
    }
  };

  const applyPreset = (id: AgentPresetId) => {
    const p = AGENT_PRESETS[id];
    onUpdateConfig((prev) => ({
      ...prev,
      preset: id,
      agentName: p.defaultName,
      voiceGender: p.defaultGender,
      voiceCharacter: id === 'bro' || id === 'mentor' ? 'wise_male' : 'gentle_female',
      voiceUri: '',
      commStyle: p.defaultStyle,
      accentColor: p.defaultAccent,
      voicePitch: p.defaultPitch,
      voiceRate: p.defaultRate,
      displayMode: p.defaultMode,
    }));
    setPreviewMood('happy');
    window.setTimeout(() => setPreviewMood('idle'), 1400);
  };

  const refreshCloudDiagnostics = async () => {
    const next = await fetchCloudTtsStatus();
    setCloudStatus(next);
  };

  const handleProbeGeminiModels = async () => {
    setProbingGemini(true);
    try {
      const next = await probeGeminiTtsModels();
      setCloudStatus(next);
    } finally {
      setProbingGemini(false);
    }
  };

  const handleTestVoice = (overridePreset?: AgentPresetId) => {
    unlockAudioAndSpeech();
    const targetPreset = overridePreset ?? config.preset;
    const p = AGENT_PRESETS[targetPreset];
    const character: AgentVoiceCharacter = overridePreset
      ? targetPreset === 'bro' || targetPreset === 'mentor'
        ? 'wise_male'
        : 'gentle_female'
      : config.voiceCharacter;
    const geminiVoice: AgentGeminiVoice = overridePreset
      ? targetPreset === 'bro' || targetPreset === 'mentor'
        ? 'Charon'
        : 'Aoede'
      : config.geminiVoice;
    void speakText({
      text: p.sampleLine,
      preset: targetPreset,
      gender: overridePreset ? p.defaultGender : config.voiceGender,
      voiceCharacter: character,
      voicePriority: config.voicePriority,
      femaleEdgeVoice: config.femaleEdgeVoice,
      femaleGeminiVoice: config.femaleGeminiVoice,
      geminiVoice,
      geminiFallbackToEdge: config.geminiFallbackToEdge,
      warmDeEsser: config.warmDeEsser,
      hdOnlyVoices: config.hdOnlyVoices,
      voiceUri: overridePreset ? '' : config.voiceUri,
      pitch: overridePreset ? p.defaultPitch : config.voicePitch,
      rate: overridePreset ? p.defaultRate : config.voiceRate,
      volume: config.voiceVolume,
      provider: config.voiceProvider,
      cloudVoiceId: resolveCloudVoiceIdForPreset(config, targetPreset),
      onStart: () => setPreviewMood('talking'),
      onEnd: () => {
        setPreviewMood('idle');
        void refreshCloudDiagnostics();
      },
      onError: () => {
        setPreviewMood('warning');
        void refreshCloudDiagnostics();
      },
    });
  };

  const handlePreviewGeminiVoice = (voiceId: AgentGeminiVoice) => {
    const entry = GEMINI_VOICE_CATALOG.find((v) => v.id === voiceId);
    if (!entry) return;
    unlockAudioAndSpeech();
    onUpdateConfig((prev) => ({
      ...prev,
      geminiVoice: voiceId,
      voiceGender: entry.gender,
      voiceCharacter: entry.gender === 'male' ? 'wise_male' : 'gentle_female',
      ...(entry.id === 'Zephyr' || entry.id === 'Kore' ? { femaleGeminiVoice: entry.id } : {}),
    }));
    void speakText({
      text: entry.previewText,
      preset: entry.gender === 'male' ? 'bro' : 'waifu',
      gender: entry.gender,
      voiceCharacter: entry.gender === 'male' ? 'wise_male' : 'gentle_female',
      voicePriority: 'quality',
      geminiVoice: entry.id,
      geminiFallbackToEdge: false,
      warmDeEsser: config.warmDeEsser,
      hdOnlyVoices: true,
      volume: config.voiceVolume,
      provider: 'gemini_tts',
      onStart: () => setPreviewMood('talking'),
      onEnd: () => {
        setPreviewMood('idle');
        void refreshCloudDiagnostics();
      },
      onError: () => {
        setPreviewMood('warning');
        void refreshCloudDiagnostics();
      },
    });
  };

  const handleUploadAvatar = async (slot: 'portrait' | 'chibi', file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    try {
      await saveAgentAvatar(slot, file);
      notifyAvatarsChanged();
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Ошибка загрузки файла.');
    }
  };

  const handleClearAvatar = async (slot: 'portrait' | 'chibi') => {
    await deleteAgentAvatar(slot);
    notifyAvatarsChanged();
  };

  return (
    <div className="obsidian-panel p-5 space-y-6 border-emerald-500/25">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <Sparkles size={13} aria-hidden="true" />
            <span>Голосовой AI-Агент и Компаньон</span>
          </div>
          <h2 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
            Персонаж, голос, удержание и разрешения
          </h2>
          <p className="text-xs text-warm-600 dark:text-amber-200/70">
            Настройки применяются мгновенно и сохраняются локально. Загрузка своих PNG/GIF хранится в IndexedDB.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onTriggerProactiveTip}
            className="ng-knowledge-button text-xs py-1.5 px-3"
          >
            <Bell size={13} aria-hidden="true" />
            Тест совета
          </button>
          <button
            type="button"
            onClick={onOpenAgent}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#120E0A] font-bold text-xs cursor-pointer inline-flex items-center gap-1.5"
          >
            <Sparkles size={13} aria-hidden="true" />
            Открыть чат
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Controls */}
        <div className="lg:col-span-8 space-y-5">
          {/* 1. Trigger & Hold */}
          <section className="space-y-3 pb-4 border-b border-[color:var(--ng-border)]">
            <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-50">
              1. Вызов с кнопки Заметок (Tap vs Hold-to-AI)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--ng-border)] px-3 py-2.5 cursor-pointer">
                <span>Удержание Заметок вызывает ИИ</span>
                <input
                  type="checkbox"
                  checked={config.holdToAiEnabled}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, holdToAiEnabled: e.target.checked }))}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--ng-border)] px-3 py-2.5 cursor-pointer">
                <span>Сразу слушать голос при открытии</span>
                <input
                  type="checkbox"
                  checked={config.autoListenOnHold}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, autoListenOnHold: e.target.checked }))}
                  className="w-4 h-4 accent-sky-500 cursor-pointer"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-warm-700 dark:text-amber-100/80">Длительность удержания</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {config.holdDurationMs} мс
                </span>
              </div>
              <input
                type="range"
                min={350}
                max={900}
                step={25}
                value={config.holdDurationMs}
                onChange={(e) => onUpdateConfig((prev) => ({ ...prev, holdDurationMs: Number(e.target.value) }))}
                className="w-full accent-emerald-500 cursor-pointer"
              />
            </label>
          </section>

          {/* 2. Appearance & Character */}
          <section className="space-y-3 pb-4 border-b border-[color:var(--ng-border)]">
            <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-50">
              2. Внешность, персонаж и стиль общения
            </h3>

            <div className="flex flex-wrap gap-1.5">
              {DISPLAY_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateConfig((prev) => ({ ...prev, displayMode: m.id }))}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    config.displayMode === m.id
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 font-bold'
                      : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100/75'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(Object.keys(AGENT_PRESETS) as AgentPresetId[]).map((id) => {
                const p = AGENT_PRESETS[id];
                const active = config.preset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => applyPreset(id)}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                      active
                        ? 'border-amber-400 bg-amber-500/15'
                        : 'border-[color:var(--ng-border)] hover:border-amber-400/50'
                    }`}
                  >
                    <div className="font-display text-xs font-bold text-warm-900 dark:text-white">{p.badge} {p.title}</div>
                    <div className="text-[11px] text-warm-600 dark:text-amber-200/70 mt-0.5 leading-snug">
                      {p.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <label className="space-y-1">
                <span className="text-[11px] text-warm-600 dark:text-amber-200/70">Имя агента</span>
                <input
                  type="text"
                  maxLength={40}
                  value={config.agentName}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, agentName: e.target.value }))}
                  className="ng-knowledge-input w-full text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-warm-600 dark:text-amber-200/70">Как к вам обращаться</span>
                <input
                  type="text"
                  maxLength={40}
                  placeholder="Например: Алекс"
                  value={config.userName}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, userName: e.target.value }))}
                  className="ng-knowledge-input w-full text-xs"
                />
              </label>
              <div className="space-y-1">
                <span className="text-[11px] text-warm-600 dark:text-amber-200/70 block">Цвет подсветки</span>
                <div className="flex items-center gap-2 pt-1.5">
                  {ACCENT_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Цвет ${hex}`}
                      onClick={() => onUpdateConfig((prev) => ({ ...prev, accentColor: hex }))}
                      className={`w-6 h-6 rounded-full cursor-pointer border-2 transition-transform ${
                        config.accentColor.toLowerCase() === hex.toLowerCase()
                          ? 'scale-110 border-white'
                          : 'border-transparent opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {COMM_STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onUpdateConfig((prev) => ({ ...prev, commStyle: s.id }))}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                    config.commStyle === s.id
                      ? 'border-amber-400 bg-amber-500/20 text-amber-900 dark:text-amber-200 font-semibold'
                      : 'border-[color:var(--ng-border)] text-warm-600 dark:text-amber-200/70'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {config.commStyle === 'custom' && (
              <textarea
                rows={2}
                maxLength={600}
                value={config.customPrompt}
                onChange={(e) => onUpdateConfig((prev) => ({ ...prev, customPrompt: e.target.value }))}
                placeholder="Опишите характер агента: стиль речи, любимые фразы, степень строгости…"
                className="ng-knowledge-input w-full text-xs resize-none"
              />
            )}

            {/* Custom PNG/GIF/WebP Uploads */}
            <input
              ref={portraitInputRef}
              type="file"
              accept="image/png,image/gif,image/webp,image/jpeg"
              className="sr-only"
              onChange={(e) => {
                void handleUploadAvatar('portrait', e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={chibiInputRef}
              type="file"
              accept="image/png,image/gif,image/webp,image/jpeg"
              className="sr-only"
              onChange={(e) => {
                void handleUploadAvatar('chibi', e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => portraitInputRef.current?.click()}
                className="ng-knowledge-button text-xs py-1.5 px-3"
              >
                <Upload size={13} aria-hidden="true" />
                Свой портрет (PNG/GIF)
              </button>
              {customPortraitUrl && (
                <button
                  type="button"
                  onClick={() => void handleClearAvatar('portrait')}
                  className="text-rose-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={12} aria-hidden="true" />Сброс портрета
                </button>
              )}
              <button
                type="button"
                onClick={() => chibiInputRef.current?.click()}
                className="ng-knowledge-button text-xs py-1.5 px-3"
              >
                <Upload size={13} aria-hidden="true" />
                Свой Chibi (PNG/GIF)
              </button>
              {customChibiUrl && (
                <button
                  type="button"
                  onClick={() => void handleClearAvatar('chibi')}
                  className="text-rose-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={12} aria-hidden="true" />Сброс Chibi
                </button>
              )}
            </div>
            {uploadError && <p className="text-xs text-rose-500">{uploadError}</p>}
          </section>

          {/* 3. Voice (TTS & STT) */}
          <section className="space-y-3 pb-4 border-b border-[color:var(--ng-border)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-50 inline-flex items-center gap-1.5">
                  <Mic size={14} aria-hidden="true" />
                  3. Голос (Мужской / Женский · TTS & STT)
                </h3>
                <p className="text-[11px] text-warm-600 dark:text-amber-200/65 mt-0.5">
                  Работает независимо от переключателя «Звуки (SFX)».
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleTestSpeakers()}
                  className="ng-knowledge-button px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Volume2 size={13} aria-hidden="true" />
                  Проверка динамиков (Web Audio)
                </button>
                <button
                  type="button"
                  onClick={() => handleTestVoice()}
                  className="ng-bio-btn px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Volume2 size={13} aria-hidden="true" />
                  Тест голоса персонажа
                </button>
                <button
                  type="button"
                  onClick={() => stopSpeaking()}
                  title="Остановить речь"
                  className="ng-knowledge-button px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
                >
                  <Square size={11} aria-hidden="true" />
                  Стоп
                </button>
              </div>
            </div>

            {chimeFeedback && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  chimeFeedback.ok
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-900 dark:text-rose-200'
                }`}
              >
                {chimeFeedback.text}
              </div>
            )}

            {/* Honest 3-mode voice engine selector */}
            <div className="space-y-2 text-xs">
              <div className="text-[11px] font-semibold text-warm-700 dark:text-amber-100/85">
                Режим голосового движка (без тихой подмены)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(() => {
                  const isGeminiMode = config.voiceProvider === 'gemini_tts';
                  const isStudioMode =
                    config.voiceProvider === 'elevenlabs' ||
                    config.voiceProvider === 'openai_tts' ||
                    config.voiceProvider === 'fish_audio';
                  const isReserveMode = !isGeminiMode && !isStudioMode;
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => onUpdateConfig((prev) => ({ ...prev, voiceProvider: 'gemini_tts' }))}
                        className={`px-2.5 py-2 rounded-lg border text-left text-[11px] leading-snug cursor-pointer transition-all ${
                          isGeminiMode
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 font-bold'
                            : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100/75 hover:border-emerald-400/50'
                        }`}
                      >
                        <div>✨ Нативные голоса Gemini</div>
                        <div className="text-[10px] font-normal opacity-75 mt-0.5">Aoede / Charon / Leda / Fenrir</div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateConfig((prev) => ({
                            ...prev,
                            voiceProvider: isStudioMode ? prev.voiceProvider : 'elevenlabs',
                          }))
                        }
                        className={`px-2.5 py-2 rounded-lg border text-left text-[11px] leading-snug cursor-pointer transition-all ${
                          isStudioMode
                            ? 'border-amber-400 bg-amber-500/20 text-amber-900 dark:text-amber-200 font-bold'
                            : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100/75 hover:border-amber-400/50'
                        }`}
                      >
                        <div>🎙 Студийные сторонние</div>
                        <div className="text-[10px] font-normal opacity-75 mt-0.5">ElevenLabs / OpenAI / Fish Audio</div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateConfig((prev) => ({
                            ...prev,
                            voiceProvider: isReserveMode ? prev.voiceProvider : 'edge_tts',
                          }))
                        }
                        className={`px-2.5 py-2 rounded-lg border text-left text-[11px] leading-snug cursor-pointer transition-all ${
                          isReserveMode
                            ? 'border-sky-400 bg-sky-500/20 text-sky-900 dark:text-sky-200 font-bold'
                            : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100/75 hover:border-sky-400/50'
                        }`}
                      >
                        <div>⚡ Упрощённый резерв</div>
                        <div className="text-[10px] font-normal opacity-75 mt-0.5">Edge 96kbps / Системный</div>
                      </button>
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <label className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--ng-border)] px-3 py-2 cursor-pointer">
                <span>Авто-озвучка ответов</span>
                <input
                  type="checkbox"
                  checked={config.autoSpeak}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, autoSpeak: e.target.checked }))}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--ng-border)] px-3 py-2 cursor-pointer">
                <span className="inline-flex items-center gap-1">
                  {config.ttsMuted ? <VolumeX size={13} className="text-rose-400" aria-hidden="true" /> : <Volume2 size={13} className="text-emerald-400" aria-hidden="true" />}
                  Голос (TTS)
                </span>
                <input
                  type="checkbox"
                  checked={!config.ttsMuted}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    if (!enabled) stopSpeaking();
                    else unlockAudioAndSpeech();
                    onUpdateConfig((prev) => ({ ...prev, ttsMuted: !enabled }));
                  }}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer"
                />
              </label>
              <select
                value={config.voiceProvider}
                aria-label="Режим озвучки"
                onChange={(e) => onUpdateConfig((prev) => ({ ...prev, voiceProvider: e.target.value as AgentVoiceProvider }))}
                className="ng-knowledge-input w-full text-xs"
              >
                <option value="gemini_tts">✨ Gemini Native TTS (WAV 24kHz)</option>
                <option value="elevenlabs">🎙 ElevenLabs (через сервер)</option>
                <option value="openai_tts">🎙 OpenAI TTS (nova / onyx)</option>
                <option value="fish_audio">🎙 Fish Audio (через сервер)</option>
                <option value="edge_tts">⚡ Edge Neural 96kbps (Svetlana / Brian)</option>
                <option value="hybrid">⚡ Авто-каскад (по приоритету)</option>
                <option value="web_speech">⚡ Только браузер (0 мс)</option>
              </select>
            </div>

            {/* Honest Gemini Native Audio live diagnostic box (NO API key inputs in browser UI) */}
            <div
              className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                cloudStatus.geminiConfigured
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-amber-500/45 bg-amber-500/10'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-display text-xs font-bold text-warm-900 dark:text-amber-50">
                  Статус Gemini Native Audio (серверная диагностика)
                </div>
                <button
                  type="button"
                  disabled={probingGemini}
                  onClick={() => void handleProbeGeminiModels()}
                  className="ng-knowledge-button px-2.5 py-1 text-[11px] inline-flex items-center gap-1 disabled:opacity-60"
                >
                  <RefreshCw size={11} className={probingGemini ? 'animate-spin' : ''} aria-hidden="true" />
                  {probingGemini ? 'Проверка моделей…' : 'Проверить'}
                </button>
              </div>
              <div className="font-mono text-[11px] leading-relaxed space-y-1.5 text-warm-800 dark:text-amber-100/90 break-words">
                <div>
                  Ключ сервера (<code>GEMINI_API_KEY</code>):{' '}
                  <strong className={cloudStatus.geminiConfigured ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}>
                    {cloudStatus.geminiConfigured ? 'задан' : 'не задан'}
                  </strong>
                  {typeof cloudStatus.geminiTimeoutMs === 'number' && (
                    <span className="opacity-75"> · таймаут: {Math.round(cloudStatus.geminiTimeoutMs / 1000)}с</span>
                  )}
                  {cloudStatus.preferredFastestModel && (
                    <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                      {' '}· закреплена быстрая: {cloudStatus.preferredFastestModel}
                    </span>
                  )}
                </div>

                {cloudStatus.lastListModels && (
                  <div className="text-[10px] opacity-85">
                    ListModels (HTTP {cloudStatus.lastListModels.status}, {cloudStatus.lastListModels.latencyMs}мс):{' '}
                    {cloudStatus.lastListModels.ok
                      ? cloudStatus.lastListModels.audioModels.length > 0
                        ? `доступны аудио-модели: ${cloudStatus.lastListModels.audioModels.join(', ')}`
                        : 'аудио/TTS модели не найдены в списке ключа'
                      : cloudStatus.lastListModels.error || 'ошибка'}
                  </div>
                )}

                {Array.isArray(cloudStatus.geminiModels) && cloudStatus.geminiModels.length > 0 && (
                  <div className="grid grid-cols-1 gap-1.5 pt-1">
                    {cloudStatus.geminiModels.map((m) => {
                      const isPinned = cloudStatus.preferredFastestModel === m.model;
                      return (
                        <div
                          key={m.model}
                          className={`rounded-lg border px-2.5 py-1.5 text-[10px] leading-snug ${
                            m.ok === true
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                              : m.ok === false
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-900 dark:text-rose-200'
                                : 'border-[color:var(--ng-border)] bg-black/[0.03] dark:bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                            <span>
                              {m.model}
                              {isPinned ? ' ★ быстрая' : ''}
                            </span>
                            <span>
                              {m.ok === true && m.lastLatencyMs !== null
                                ? `OK · ${m.lastLatencyMs}мс${typeof m.lastTtfbMs === 'number' ? ` (TTFB ${m.lastTtfbMs}мс)` : ''}`
                                : m.ok === false
                                  ? `HTTP ${m.lastStatus ?? '—'} · ${m.lastCode ?? 'ERR'}${m.lastLatencyMs !== null ? ` · ${m.lastLatencyMs}мс` : ''}`
                                  : 'не проверялась'}
                            </span>
                          </div>
                          <div className="opacity-85 mt-0.5">
                            endpoint: {m.endpoint}
                            {m.availableInList === false ? ' · отсутствует в ListModels' : m.availableInList === true ? ' · есть в ListModels' : ''}
                            {m.inCooldown ? ' · пауза (circuit breaker)' : ''}
                            {m.lastMessage ? ` · ${m.lastMessage}` : ''}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {cloudStatus.lastGeminiDiagnostic && (
                  <div
                    className={
                      cloudStatus.lastGeminiDiagnostic.ok
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-700 dark:text-rose-300'
                    }
                  >
                    HTTP {cloudStatus.lastGeminiDiagnostic.status} · {cloudStatus.lastGeminiDiagnostic.code} · {cloudStatus.lastGeminiDiagnostic.model}:{' '}
                    {cloudStatus.lastGeminiDiagnostic.message}
                  </div>
                )}
              </div>
              <p className="text-[11px] text-warm-700 dark:text-amber-200/80 leading-snug">
                В целях безопасности API-ключи не вводятся в браузере и не хранятся в <code>localStorage</code>. Задайте{' '}
                <code>GEMINI_API_KEY</code> в секретах сервера: локально — <code>Settings → Secrets</code>, на Cloudflare —{' '}
                <code>wrangler secret put GEMINI_API_KEY</code>.
              </p>
              <label className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--ng-border)] bg-black/[0.03] dark:bg-black/20 px-3 py-2 cursor-pointer">
                <span className="text-[11px]">
                  Разрешить откат на Edge 96kbps, если Gemini недоступен
                </span>
                <input
                  type="checkbox"
                  checked={config.geminiFallbackToEdge}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, geminiFallbackToEdge: e.target.checked }))}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                />
              </label>
            </div>

            {/* All 7 Gemini Native voices with live preview buttons */}
            <div className="space-y-2.5 text-xs">
              <div className="text-[11px] font-semibold text-warm-700 dark:text-amber-100/85">
                Голоса Gemini Native Audio (24 kHz WAV · 7 голосов с эмоциональной режиссурой)
              </div>
              <div className="space-y-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-warm-600 dark:text-amber-200/65">
                  Женские голоса (Aoede, Leda, Zephyr, Kore)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {GEMINI_VOICE_CATALOG.filter((v) => v.gender === 'female').map((entry) => {
                    const active = config.geminiVoice === entry.id;
                    return (
                      <div
                        key={entry.id}
                        className={`rounded-lg border p-2.5 flex items-start justify-between gap-2 transition-all ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/15'
                            : 'border-[color:var(--ng-border)] hover:border-emerald-400/50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateConfig((prev) => ({
                              ...prev,
                              voiceProvider: 'gemini_tts',
                              geminiVoice: entry.id,
                              voiceGender: 'female',
                              voiceCharacter: 'gentle_female',
                              ...(entry.id === 'Zephyr' || entry.id === 'Kore' ? { femaleGeminiVoice: entry.id } : {}),
                            }))
                          }
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="font-display text-xs font-bold text-warm-900 dark:text-amber-50">
                            {entry.title}
                          </div>
                          <div className="text-[10px] text-warm-600 dark:text-amber-200/75 leading-snug mt-0.5">
                            {entry.desc}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePreviewGeminiVoice(entry.id)}
                          className="ng-knowledge-button px-2 py-1 text-[10px] font-semibold shrink-0 cursor-pointer"
                        >
                          ▶ Превью
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-warm-600 dark:text-amber-200/65">
                  Мужские голоса (Charon, Orus, Fenrir)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {GEMINI_VOICE_CATALOG.filter((v) => v.gender === 'male').map((entry) => {
                    const active = config.geminiVoice === entry.id;
                    return (
                      <div
                        key={entry.id}
                        className={`rounded-lg border p-2.5 flex flex-col justify-between gap-2 transition-all ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/15'
                            : 'border-[color:var(--ng-border)] hover:border-emerald-400/50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateConfig((prev) => ({
                              ...prev,
                              voiceProvider: 'gemini_tts',
                              geminiVoice: entry.id,
                              voiceGender: 'male',
                              voiceCharacter: 'wise_male',
                            }))
                          }
                          className="text-left min-w-0 cursor-pointer"
                        >
                          <div className="font-display text-xs font-bold text-warm-900 dark:text-amber-50">
                            {entry.title}
                          </div>
                          <div className="text-[10px] text-warm-600 dark:text-amber-200/75 leading-snug mt-0.5">
                            {entry.desc}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePreviewGeminiVoice(entry.id)}
                          className="ng-knowledge-button px-2 py-1 text-[10px] font-semibold w-full justify-center cursor-pointer"
                        >
                          ▶ Превью
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[11px] font-semibold text-warm-700 dark:text-amber-100/85">
                Приоритет озвучки (для режима «Авто»)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    {
                      id: 'quality',
                      label: '✨ Максимум живости (Gemini HD TTS → Edge 96kbps)',
                    },
                    {
                      id: 'speed',
                      label: '⚡ Максимальная скорость (Edge 96kbps → Gemini HD)',
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onUpdateConfig((prev) => ({ ...prev, voicePriority: item.id }))}
                    className={`px-2.5 py-2 rounded-lg border text-left text-[11px] leading-snug cursor-pointer transition-all ${
                      config.voicePriority === item.id
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 font-bold'
                        : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100/75 hover:border-emerald-400/50'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[11px] font-semibold text-warm-700 dark:text-amber-100/85">
                Характер подачи голоса (натуральный тембр + Warm De-Esser)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'gentle_female', label: '🌸 Нежный женский (Пикми-няшка)' },
                    { id: 'wise_male', label: '🦉 Глубокий мудрый мужской (Билли / Ментор)' },
                    { id: 'manual', label: '⚙️ Ручной (свои Pitch / Rate)' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onUpdateConfig((prev) => ({
                        ...prev,
                        voiceCharacter: item.id,
                        voiceGender: item.id === 'wise_male' ? 'male' : item.id === 'gentle_female' ? 'female' : prev.voiceGender,
                        voicePitch: item.id === 'wise_male' ? 0.98 : item.id === 'gentle_female' ? 1.0 : prev.voicePitch,
                        voiceRate: item.id === 'manual' ? prev.voiceRate : 0.98,
                      }))
                    }
                    className={`px-2.5 py-2 rounded-lg border text-left text-[11px] leading-snug cursor-pointer transition-all ${
                      config.voiceCharacter === item.id
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 font-bold'
                        : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100/75 hover:border-emerald-400/50'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-warm-600 dark:text-amber-200/70">Женский голос (Edge 96kbps)</span>
                  <select
                    value={config.femaleEdgeVoice}
                    onChange={(e) =>
                      onUpdateConfig((prev) => ({
                        ...prev,
                        femaleEdgeVoice: e.target.value === 'dariya' ? 'dariya' : 'svetlana',
                      }))
                    }
                    className="ng-knowledge-input w-full text-xs"
                  >
                    <option value="svetlana">Светлана (ru-RU-SvetlanaNeural · чистый)</option>
                    <option value="dariya">Дария (резерв → Светлана, если недоступна)</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-warm-600 dark:text-amber-200/70">Женский голос (Gemini HD WAV)</span>
                  <select
                    value={config.femaleGeminiVoice}
                    onChange={(e) =>
                      onUpdateConfig((prev) => ({
                        ...prev,
                        femaleGeminiVoice: e.target.value === 'Kore' ? 'Kore' : 'Zephyr',
                      }))
                    }
                    className="ng-knowledge-input w-full text-xs"
                  >
                    <option value="Zephyr">Zephyr (нежный, расслабленный)</option>
                    <option value="Kore">Kore (тёплый, спокойный)</option>
                  </select>
                </label>
              </div>

              <label className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--ng-border)] px-3 py-2 cursor-pointer">
                <span className="text-[11px]">
                  Сглаживание тембра (Warm De-Esser): −3 dB @ 3.2 кГц, −4 dB @ 6.5 кГц, fade 25/30 мс
                </span>
                <input
                  type="checkbox"
                  checked={config.warmDeEsser}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, warmDeEsser: e.target.checked }))}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--ng-border)] px-3 py-2 cursor-pointer">
                <span className="text-[11px]">
                  Только HD Neural голоса (не падать на роботизированный резерв)
                </span>
                <input
                  type="checkbox"
                  checked={config.hdOnlyVoices}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, hdOnlyVoices: e.target.checked }))}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="flex gap-2">
                {(['female', 'male'] as AgentVoiceGender[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() =>
                      onUpdateConfig((prev) => ({
                        ...prev,
                        voiceGender: g,
                        voiceCharacter: g === 'male' ? 'wise_male' : 'gentle_female',
                        voiceUri: '',
                        voicePitch: g === 'male' ? 0.98 : 1.0,
                        voiceRate: 0.98,
                      }))
                    }
                    className={`flex-1 py-2 rounded-lg border font-semibold cursor-pointer ${
                      config.voiceGender === g
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-900 dark:text-emerald-200'
                        : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100/75'
                    }`}
                  >
                    {g === 'female' ? 'Женский' : 'Мужской'}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleTestVoice('bro')}
                  className="flex-1 ng-knowledge-button text-xs py-1.5 justify-center"
                >
                  💪 Билли
                </button>
                <button
                  type="button"
                  onClick={() => handleTestVoice('waifu')}
                  className="flex-1 ng-knowledge-button text-xs py-1.5 justify-center"
                >
                  🎀 Пикми
                </button>
              </div>
            </div>

            <div className="flex items-end gap-2 text-xs">
              <label className="block flex-1 space-y-1">
                <span className="text-[11px] text-warm-600 dark:text-amber-200/70">Конкретный голос браузера / ОС</span>
                <select
                  value={config.voiceUri}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, voiceUri: e.target.value }))}
                  className="ng-knowledge-input w-full text-xs"
                >
                  <option value="">Автоподбор ({config.voiceGender === 'male' ? 'Мужской' : 'Женский'} ru-RU)</option>
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => void handleRefreshVoices()}
                title="Обновить список голосов ОС"
                className="ng-knowledge-button py-2 px-2.5 shrink-0"
              >
                <RefreshCw size={13} className={refreshingVoices ? 'animate-spin' : ''} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-warm-700 dark:text-amber-100/80">Громкость</span>
                  <span className="font-mono tabular-nums">{Math.round(config.voiceVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={config.voiceVolume}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, voiceVolume: Number(e.target.value) }))}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-warm-700 dark:text-amber-100/80">Тон (Pitch)</span>
                  <span className="font-mono tabular-nums">{config.voicePitch.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.3}
                  step={0.02}
                  value={config.voicePitch}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, voicePitch: Number(e.target.value) }))}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-warm-700 dark:text-amber-100/80">Скорость (Rate)</span>
                  <span className="font-mono tabular-nums">{config.voiceRate.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={1.3}
                  step={0.02}
                  value={config.voiceRate}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, voiceRate: Number(e.target.value) }))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </label>
            </div>

            {/* Live step-by-step trace */}
            <div
              className={`rounded-xl border p-3 text-[11px] font-mono space-y-1.5 ${
                voiceStatus.phase === 'error' || voiceStatus.phase === 'blocked'
                  ? 'border-rose-500/45 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                  : voiceStatus.phase === 'playing' || voiceStatus.phase === 'done'
                    ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                    : 'border-[color:var(--ng-border)] bg-black/[0.03] dark:bg-white/[0.03] text-warm-700 dark:text-amber-100/80'
              }`}
            >
              <div className="font-sans font-semibold text-xs">Трассировка звука (живой статус)</div>
              <div className="leading-relaxed break-words">{voiceStatus.traceLine}</div>
              {voiceStatus.lastError && (
                <div className="flex items-start gap-1.5 pt-1 text-rose-700 dark:text-rose-300 font-sans text-xs">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{voiceStatus.lastError}</span>
                </div>
              )}
            </div>

            {/* Instant Reaction Clips (IndexedDB, max 2 MB each) */}
            <div className="rounded-xl border border-[color:var(--ng-border)] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-display text-xs font-bold text-warm-900 dark:text-amber-50">
                    Мгновенные реакции персонажа ({AGENT_PRESETS[config.preset].badge} {AGENT_PRESETS[config.preset].title})
                  </div>
                  <div className="text-[11px] text-warm-600 dark:text-amber-200/70">
                    Короткие .mp3 / .wav / .ogg до 2 МБ — хранятся локально в IndexedDB, старт &lt; 10 мс.
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <span>Включить</span>
                  <input
                    type="checkbox"
                    checked={config.reactionClipsEnabled}
                    onChange={(e) => onUpdateConfig((prev) => ({ ...prev, reactionClipsEnabled: e.target.checked }))}
                    className="w-4 h-4 accent-emerald-500 cursor-pointer"
                  />
                </label>
              </div>
              {clipError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-800 dark:text-rose-200">
                  {clipError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {REACTION_CLIP_SLOTS.map((slot) => {
                  const meta = clips[slot.id];
                  return (
                    <div
                      key={slot.id}
                      className="rounded-lg border border-[color:var(--ng-border)] p-2.5 flex flex-col gap-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-warm-900 dark:text-amber-50">{slot.label}</div>
                          <div className="text-[10px] text-warm-600 dark:text-amber-200/65 truncate">
                            {meta ? `${meta.fileName} (${formatClipSize(meta.sizeBytes)})` : slot.hint}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <label className="ng-knowledge-button px-2 py-1 text-[11px] cursor-pointer inline-flex items-center gap-1">
                          <Upload size={11} aria-hidden="true" />
                          {meta ? 'Заменить' : 'Загрузить'}
                          <input
                            type="file"
                            accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
                            className="sr-only"
                            onChange={(e) => {
                              void handleUploadClip(slot.id, e.target.files?.[0]);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        {meta && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                unlockAudioAndSpeech();
                                void playReactionClip(config.preset, slot.id, config.voiceVolume);
                              }}
                              className="ng-knowledge-button px-2 py-1 text-[11px] cursor-pointer inline-flex items-center gap-1"
                            >
                              <Volume2 size={11} aria-hidden="true" />
                              Пуск
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteReactionClip(config.preset, slot.id)}
                              className="ng-knowledge-button px-2 py-1 text-[11px] text-rose-500 cursor-pointer inline-flex items-center gap-1"
                            >
                              <Trash2 size={11} aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Optional Cloud Voice API IDs (server-side keys only — never input keys in UI) */}
            <div className="rounded-xl border border-[color:var(--ng-border)] p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-display text-xs font-bold text-warm-900 dark:text-amber-50">
                  Облачный Voice API (опционально)
                </div>
                <div className="flex flex-wrap gap-2 text-[10px] font-mono">
                  <span className={cloudStatus.edgeAvailable !== false ? 'text-emerald-600 dark:text-emerald-300' : 'text-warm-500 dark:text-amber-200/55'}>
                    Edge Neural: {cloudStatus.edgeAvailable !== false ? 'готов' : 'пауза'}
                  </span>
                  <span className={cloudStatus.geminiConfigured ? 'text-emerald-600 dark:text-emerald-300' : 'text-warm-500 dark:text-amber-200/55'}>
                    Gemini HD: {cloudStatus.geminiConfigured ? 'ключ задан' : 'нет ключа'}
                  </span>
                  <span className={cloudStatus.openaiConfigured ? 'text-emerald-600 dark:text-emerald-300' : 'text-warm-500 dark:text-amber-200/55'}>
                    OpenAI TTS: {cloudStatus.openaiConfigured ? 'ключ задан' : 'нет ключа'}
                  </span>
                  <span className={cloudStatus.fishAudioConfigured ? 'text-emerald-600 dark:text-emerald-300' : 'text-warm-500 dark:text-amber-200/55'}>
                    Fish Audio: {cloudStatus.fishAudioConfigured ? 'ключ задан' : 'нет ключа'}
                  </span>
                  <span className={cloudStatus.elevenlabsConfigured ? 'text-emerald-600 dark:text-emerald-300' : 'text-warm-500 dark:text-amber-200/55'}>
                    ElevenLabs: {cloudStatus.elevenlabsConfigured ? 'ключ задан' : 'нет ключа'}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-warm-600 dark:text-amber-200/70">
                API-ключи задаются только на сервере (<code>FISH_AUDIO_API_KEY</code>, <code>ELEVENLABS_API_KEY</code>). Здесь указываются только публичные Voice ID.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] text-warm-700 dark:text-amber-100/80">💪 Voice ID для Билли</span>
                  <input
                    type="text"
                    value={config.billyVoiceId}
                    onChange={(e) => onUpdateConfig((prev) => ({ ...prev, billyVoiceId: e.target.value.slice(0, 80) }))}
                    placeholder="Публичный ID голоса"
                    className="ng-knowledge-input w-full text-xs font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-warm-700 dark:text-amber-100/80">🎀 Voice ID для Пикми</span>
                  <input
                    type="text"
                    value={config.pickmeVoiceId}
                    onChange={(e) => onUpdateConfig((prev) => ({ ...prev, pickmeVoiceId: e.target.value.slice(0, 80) }))}
                    placeholder="Публичный ID голоса"
                    className="ng-knowledge-input w-full text-xs font-mono"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* 4. Permissions */}
          <section className="space-y-3 pb-4 border-b border-[color:var(--ng-border)]">
            <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-50 inline-flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-emerald-500" aria-hidden="true" />
              4. Разрешения Агента (Безопасность)
            </h3>
            <div className="space-y-2">
              {PERM_CATEGORIES.map((cat) => {
                const meta = PERMISSION_LABELS[cat];
                const policy = config.permissions[cat];
                return (
                  <div
                    key={cat}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--ng-border)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-warm-900 dark:text-amber-50 inline-flex items-center gap-1">
                        {meta.locked && <Lock size={11} className="text-rose-400" aria-hidden="true" />}
                        {meta.label}
                      </div>
                      <div className="text-[11px] text-warm-600 dark:text-amber-200/65">{meta.hint}</div>
                    </div>
                    <select
                      value={policy}
                      aria-label={`Разрешение: ${meta.label}`}
                      onChange={(e) => {
                        const val = e.target.value as AgentPermissionPolicy;
                        onUpdateConfig((prev) => ({
                          ...prev,
                          permissions: {
                            ...prev.permissions,
                            [cat]: cat === 'destructive' && val === 'allow' ? 'ask' : val,
                          },
                        }));
                      }}
                      className="ng-knowledge-input !w-auto !py-1 !px-2 text-xs"
                    >
                      {!meta.locked && <option value="allow">Авто</option>}
                      <option value="ask">Спрашивать (1 тап)</option>
                      <option value="deny">Запрещено</option>
                    </select>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 5. Proactive Companion */}
          <section className="space-y-3 pb-4 border-b border-[color:var(--ng-border)]">
            <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-50 inline-flex items-center gap-1.5">
              <Bell size={14} className="text-amber-500" aria-hidden="true" />
              5. Проактивные советы и забота
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--ng-border)] px-3 py-2.5 cursor-pointer">
                <span>Включить проактивные советы</span>
                <input
                  type="checkbox"
                  checked={config.proactiveEnabled}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, proactiveEnabled: e.target.checked, mutedTodayDate: '' }))}
                  className="w-4 h-4 accent-amber-500 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--ng-border)] px-3 py-2.5 cursor-pointer">
                <span>Озвучивать советы голосом</span>
                <input
                  type="checkbox"
                  checked={config.proactiveSpeak}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, proactiveSpeak: e.target.checked }))}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <label className="space-y-1">
                <span className="text-[11px] text-warm-600 dark:text-amber-200/70">Частота</span>
                <select
                  value={config.proactiveFrequency}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, proactiveFrequency: e.target.value as AgentProactiveFrequency }))}
                  className="ng-knowledge-input w-full text-xs"
                >
                  <option value="rare">Редко (30–55 мин)</option>
                  <option value="moderate">Умеренно (15–32 мин)</option>
                  <option value="frequent">Часто (6–14 мин)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-warm-600 dark:text-amber-200/70">Тихие часы (с)</span>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={config.quietHoursStart}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, quietHoursStart: Math.max(0, Math.min(23, Number(e.target.value))) }))}
                  className="ng-knowledge-input w-full text-xs font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-warm-600 dark:text-amber-200/70">Тихие часы (до)</span>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={config.quietHoursEnd}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, quietHoursEnd: Math.max(0, Math.min(23, Number(e.target.value))) }))}
                  className="ng-knowledge-input w-full text-xs font-mono"
                />
              </label>
            </div>
          </section>

          {/* 6. Memory, Routing & Self-Learning */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-50 inline-flex items-center gap-1.5">
                  <BrainCircuit size={14} className="text-sky-500" aria-hidden="true" />
                  6. Память и самообучение
                </h3>
                <p className="text-[11px] text-warm-600 dark:text-amber-200/65 mt-0.5">
                  Агент учится на ваших поправках локально (IndexedDB), ускоряет частые команды и подставляет правила в контекст.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportMemory}
                  className="ng-knowledge-button text-xs py-1.5 px-2.5 inline-flex items-center gap-1"
                >
                  <Download size={12} aria-hidden="true" />
                  Экспорт JSON
                </button>
                {!confirmClearMemory ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearMemory(true)}
                    disabled={lessons.length === 0 && shortcuts.length === 0 && metrics.totalRuns === 0}
                    className="ng-knowledge-button text-xs py-1.5 px-2.5 inline-flex items-center gap-1 text-rose-600 dark:text-rose-300 border-rose-500/30 disabled:opacity-45"
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    Очистить память ошибок
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/10 px-2 py-1 text-[11px]">
                    <span className="text-rose-700 dark:text-rose-200 font-semibold">Сбросить всё?</span>
                    <button
                      type="button"
                      onClick={() => void handleConfirmClearMemory()}
                      className="px-2 py-0.5 rounded bg-rose-500 text-white font-bold cursor-pointer"
                    >
                      Да
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearMemory(false)}
                      className="px-1.5 py-0.5 rounded border border-[color:var(--ng-border)] cursor-pointer"
                    >
                      Отмена
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Adaptive Speed Mode Selector */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-warm-700 dark:text-amber-100/80">
                Режим скорости и глубины мышления
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {SPEED_MODES.map((m) => {
                  const active = (config.speedMode ?? 'auto') === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateConfig((prev) => ({ ...prev, speedMode: m.id }))}
                      className={`rounded-xl border p-2.5 text-left cursor-pointer transition-all ${
                        active
                          ? 'border-sky-400 bg-sky-500/15'
                          : 'border-[color:var(--ng-border)] hover:border-sky-400/50'
                      }`}
                    >
                      <div className="font-display text-xs font-bold text-warm-900 dark:text-white">{m.label}</div>
                      <div className="text-[10px] text-warm-600 dark:text-amber-200/70 mt-0.5 leading-snug">
                        {m.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* KPI Metrics Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
                <div className="text-[11px] text-warm-600 dark:text-amber-200/70">Точность команд</div>
                <div className="font-mono text-xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                  {metrics.accuracyPct}%
                </div>
                <div className="font-mono text-[10px] text-warm-600 dark:text-amber-200/60 mt-1 tabular-nums">
                  👍 {metrics.successCount} · 👎 {metrics.correctionCount} · отказ {metrics.deniedCount}
                </div>
              </div>
              <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3">
                <div className="text-[11px] text-warm-600 dark:text-amber-200/70">Средняя скорость</div>
                <div className="font-mono text-xl font-extrabold text-sky-700 dark:text-sky-300 tabular-nums mt-0.5">
                  {metrics.avgSpeedSec > 0 ? `${metrics.avgSpeedSec.toFixed(1)} сек` : '—'}
                </div>
                <div className="font-mono text-[10px] text-warm-600 dark:text-amber-200/60 mt-1 tabular-nums">
                  T0: {metrics.tier0Count} ({metrics.tier0AvgMs} мс) · T1: {metrics.tier1Count} · T2: {metrics.tier2Count}
                </div>
              </div>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
                <div className="text-[11px] text-warm-600 dark:text-amber-200/70">Выучено правил</div>
                <div className="font-mono text-xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
                  {lessons.length}
                </div>
                <div className="font-mono text-[10px] text-warm-600 dark:text-amber-200/60 mt-1 tabular-nums">
                  Быстрых команд (Tier 0): {shortcuts.length}
                </div>
              </div>
            </div>

            {/* Learned Rules List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-warm-900 dark:text-amber-50">
                <span>Правила и уроки из исправлений ({lessons.length})</span>
              </div>
              {lessons.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[color:var(--ng-border)] px-3 py-3 text-[11px] text-warm-600 dark:text-amber-200/65">
                  Пока нет сохранённых уроков. Нажмите «👎 Поправить» под любым ответом агента в чате или напишите «Нет, я просил…».
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {lessons.map((lesson) => {
                    const isEditing = editingLessonId === lesson.id;
                    return (
                      <div
                        key={lesson.id}
                        className="rounded-xl border border-[color:var(--ng-border)] bg-black/[0.02] dark:bg-white/[0.02] px-3 py-2.5 text-xs space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            {isEditing ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <input
                                  type="text"
                                  value={editingRuleDraft}
                                  maxLength={260}
                                  onChange={(e) => setEditingRuleDraft(e.target.value)}
                                  className="ng-knowledge-input flex-1 min-w-[180px] text-xs py-1"
                                  aria-label="Текст правила"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditLesson()}
                                  className="px-2 py-1 rounded-md bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Check size={12} aria-hidden="true" />
                                  Сохранить
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingLessonId(null)}
                                  className="px-1.5 py-1 rounded-md border border-[color:var(--ng-border)] text-[11px] cursor-pointer"
                                  aria-label="Отменить правку"
                                >
                                  <X size={12} aria-hidden="true" />
                                </button>
                              </div>
                            ) : (
                              <div className="font-semibold text-warm-900 dark:text-amber-50 leading-snug">
                                {lesson.expectedRule}
                              </div>
                            )}
                            {lesson.userPhrase && (
                              <div className="text-[11px] text-warm-600 dark:text-amber-200/65 truncate">
                                Фраза: «{lesson.userPhrase}»
                              </div>
                            )}
                            <div className="font-mono text-[10px] text-warm-500 dark:text-amber-200/50">
                              Категория: {lesson.category} · срабатываний: {lesson.hits}
                            </div>
                          </div>
                          {!isEditing && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleStartEditLesson(lesson)}
                                title="Редактировать правило"
                                className="p-1.5 rounded-lg border border-[color:var(--ng-border)] hover:border-amber-400 cursor-pointer"
                              >
                                <Pencil size={12} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteLearnedLesson(lesson.id)}
                                title="Удалить правило"
                                className="p-1.5 rounded-lg border border-[color:var(--ng-border)] hover:border-rose-400 text-rose-500 cursor-pointer"
                              >
                                <Trash2 size={12} aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Learned Tier 0 Shortcuts */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-warm-900 dark:text-amber-50">
                <Zap size={13} className="text-emerald-500" aria-hidden="true" />
                <span>Мгновенные команды (кэш Tier 0 · {shortcuts.length})</span>
              </div>
              {shortcuts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[color:var(--ng-border)] px-3 py-2.5 text-[11px] text-warm-600 dark:text-amber-200/65">
                  Частые безопасные команды автоматически попадают сюда после 2 успешных выполнений или 1 вашей поправки.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {shortcuts.map((sc) => (
                    <div
                      key={sc.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-warm-900 dark:text-amber-50 truncate">
                          «{sc.rawPhrase}»
                        </div>
                        <div className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300/80">
                          {sc.actions.map((a) => a.title).join(' + ')} · {sc.source === 'correction' ? 'из поправки' : 'авто'} · ×{sc.hits}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteLearnedShortcut(sc.id)}
                        title="Удалить быструю команду"
                        className="p-1.5 rounded-lg border border-[color:var(--ng-border)] hover:border-rose-400 text-rose-500 cursor-pointer shrink-0"
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right Live Preview Card */}
        <aside className="lg:col-span-4 flex flex-col items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#120E0A]/90 p-5 text-amber-50">
          <div className="w-full flex items-center justify-between text-[11px] font-mono text-amber-200/70">
            <span>Предпросмотр</span>
            <span style={{ color: config.accentColor }}>{config.displayMode}</span>
          </div>

          <CompanionAvatar
            preset={config.preset}
            mood={previewMood}
            accentColor={config.accentColor}
            slot={config.displayMode === 'chibi' ? 'chibi' : 'portrait'}
            size={config.displayMode === 'chibi' ? 'lg' : 'full'}
          />

          <div className="text-center space-y-1">
            <div className="font-display text-lg font-extrabold text-white">{config.agentName}</div>
            <div className="text-xs text-amber-200/70">
              {AGENT_PRESETS[config.preset].title} · {config.voiceGender === 'male' ? 'Муж. голос' : 'Жен. голос'}
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-1.5 text-[10px]">
            {(['idle', 'happy', 'thinking', 'talking', 'caring', 'warning'] as AgentMood[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPreviewMood(m)}
                className={`px-2 py-1 rounded-md border cursor-pointer ${
                  previewMood === m ? 'border-amber-400 bg-amber-500/20 text-white' : 'border-white/15 text-amber-200/70'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
