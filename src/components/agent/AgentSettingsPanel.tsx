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
  PERMISSION_LABELS,
  resolveVoicePackIdForPreset,
  type AgentCommStyle,
  type AgentConfig,
  type AgentDisplayMode,
  type AgentMood,
  type AgentPermissionCategory,
  type AgentPermissionPolicy,
  type AgentPresetId,
  type AgentProactiveFrequency,
  type AgentSpeedMode,
  type AgentTtsEngine,
  type AgentVoiceGender,
} from '../../agent/agentConfig';
import {
  ANIME_PRESET_ORDER,
  ANIME_TUNER_PRESETS,
  type AnimeEqMode,
  type AnimeTunerPresetId,
} from '../../agent/audioDsp';
import { isEdgeNeuralTripped, resetEdgeNeuralCircuitBreaker } from '../../agent/onnxTtsEngine';
import { VoicePackLibrary } from './VoicePackLibrary';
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
  classifyVoiceGender,
  getRussianVoices,
  getVoiceCounts,
  getVoiceDiagnostics,
  isTtsSupported,
  pickBestVoiceDetailed,
  speakText,
  stopSpeaking,
  subscribeVoiceDiagnostics,
  subscribeVoicesChange,
  unlockSpeechSynthesis,
  waitForVoices,
  type VoiceDiagnostics,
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
  const [diag, setDiag] = useState<VoiceDiagnostics>(() => getVoiceDiagnostics());
  const [refreshingVoices, setRefreshingVoices] = useState(false);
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
    const unsubDiag = subscribeVoiceDiagnostics(setDiag);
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
    return () => {
      unsubDiag();
      unsubVoices();
      unsubMemory();
    };
  }, []);

  const voiceCounts = useMemo(() => getVoiceCounts(), [voices.length]);
  const selectedVoiceInfo = useMemo(
    () => pickBestVoiceDetailed(config.voiceGender, config.voiceUri, config.voicePitch, config.voiceRate),
    [config.voiceGender, config.voiceUri, config.voicePitch, config.voiceRate, voices.length],
  );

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
    unlockSpeechSynthesis();
    await waitForVoices(2500);
    setVoices(getRussianVoices());
    setRefreshingVoices(false);
  };

  const applyPreset = (id: AgentPresetId) => {
    const p = AGENT_PRESETS[id];
    onUpdateConfig((prev) => ({
      ...prev,
      preset: id,
      agentName: p.defaultName,
      voiceGender: p.defaultGender,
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

  const applyAnimePreset = (presetId: AnimeTunerPresetId) => {
    const p = ANIME_TUNER_PRESETS[presetId];
    onUpdateConfig((prev) => ({
      ...prev,
      voiceGender: presetId === 'natural' ? prev.voiceGender : 'female',
      animeTuner: {
        presetId,
        semitones: p.semitones,
        tempo: p.tempo,
        eq: p.eq,
      },
      voicePitch: presetId === 'natural' ? 1.0 : Number(Math.min(1.5, Math.pow(2, p.semitones / 12)).toFixed(2)),
      voiceRate: p.tempo,
    }));
    setPreviewMood(presetId === 'natural' ? 'idle' : 'happy');
    window.setTimeout(() => setPreviewMood('idle'), 900);
  };

  const handleTestVoice = (overrideGender?: AgentVoiceGender, overrideEngine?: AgentTtsEngine, alyaSample = false) => {
    // CRITICAL: unlock synchronously inside user click gesture
    unlockSpeechSynthesis();
    const g = alyaSample ? 'female' : (overrideGender ?? config.voiceGender);
    const eng = overrideEngine ?? config.ttsEngine;
    const sample = alyaSample
      ? (config.preset === 'waifu' && config.alyaMode
          ? '[jp: Ara~] Привет! Я твоя Аля в NetGuard. Ты сегодня отлично справляешься — не забудь выпить двести пятьдесят мл воды! [jp: Ganbatte!]'
          : 'Привет! Я твоя Аля в NetGuard. Ты сегодня отлично справляешься — выпей двести пятьдесят мл воды, а твой баланс уже 5.3/10!')
      : g === 'female'
        ? `Привет! Я ${config.agentName}. Проверка женского голоса завершена — я на связи!`
        : `Привет! Я ${config.agentName}. Проверка мужского голоса завершена — готов к работе.`;
    const activePackId = resolveVoicePackIdForPreset(config, config.preset);
    speakText(sample, {
      gender: g,
      preset: alyaSample ? 'waifu' : config.preset,
      voiceUri: overrideGender || alyaSample ? '' : config.voiceUri,
      pitch: overrideGender ? (g === 'male' ? 0.85 : 1.12) : config.voicePitch,
      rate: config.animeTuner.tempo,
      volume: config.voiceVolume,
      engine: eng,
      voicePackId: activePackId || undefined,
      audioPackMode: config.audioPackMode,
      externalTtsUrl: config.externalTtsUrl,
      onnxSpeakerId: activePackId ? (config.onnxSpeakerIds?.[activePackId] ?? 0) : 0,
      animeTuner: config.animeTuner,
      alyaMode: config.preset === 'waifu' && config.alyaMode,
      onStart: () => setPreviewMood('talking'),
      onEnd: () => setPreviewMood('idle'),
      onError: () => setPreviewMood('warning'),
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
                    <div className="font-display text-xs font-bold text-warm-900 dark:text-white">{p.title}</div>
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
                  onClick={() => handleTestVoice()}
                  className="ng-bio-btn px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Volume2 size={13} aria-hidden="true" />
                  Тест голоса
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
                    else unlockSpeechSynthesis();
                    onUpdateConfig((prev) => ({ ...prev, ttsMuted: !enabled }));
                  }}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer"
                />
              </label>
              <select
                value={config.ttsEngine}
                aria-label="Движок озвучки"
                onChange={(e) => {
                  resetEdgeNeuralCircuitBreaker();
                  onUpdateConfig((prev) => ({ ...prev, ttsEngine: e.target.value as AgentTtsEngine }));
                }}
                className="ng-knowledge-input w-full text-xs"
              >
                <option value="edge_neural">Edge Neural (Svetlana RU + просодия)</option>
                <option value="zip_onnx">Piper / ONNX (Ирина оффлайн + Аниме-тюнер)</option>
                <option value="auto">Авто (Браузер → Gemini TTS)</option>
                <option value="server">Gemini HD TTS (сервер + Аниме-тюнер)</option>
                <option value="zip_audiopack">ZIP Аудио-пак (фразы)</option>
                <option value="external_tts">Внешний RVC / GPT-SoVITS сервер</option>
                <option value="browser">Только браузер (TTS)</option>
              </select>
            </div>

            {/* Anime Voice Tuner (WSOLA Tempo-Preserving Pitch Shifter + Presence EQ) */}
            <div className="rounded-xl border border-rose-400/35 bg-rose-500/[0.06] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-display text-xs font-bold text-warm-900 dark:text-amber-50">
                    🎀 Аниме-тюнер тембра (Pitch Shift без ускорения + Voice EQ)
                  </div>
                  <div className="text-[11px] text-warm-600 dark:text-amber-200/70">
                    WSOLA меняет высоту и молодость голоса независимо от скорости речи — без «бурундука».
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleTestVoice('female', undefined, true)}
                  className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 shrink-0"
                >
                  <Volume2 size={13} aria-hidden="true" />
                  Послушать голос «Аля (RU)»
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {ANIME_PRESET_ORDER.map((pid) => {
                  const preset = ANIME_TUNER_PRESETS[pid];
                  const active = config.animeTuner.presetId === pid;
                  return (
                    <button
                      key={pid}
                      type="button"
                      title={preset.hint}
                      onClick={() => applyAnimePreset(pid)}
                      className={`px-2 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer text-left transition-all ${
                        active
                          ? 'border-rose-400 bg-rose-500/20 text-rose-900 dark:text-rose-100'
                          : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100/80 hover:border-rose-400/50'
                      }`}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-warm-700 dark:text-amber-100/80">Высота тона</span>
                    <span className="font-mono font-bold text-rose-700 dark:text-rose-200 tabular-nums">
                      {config.animeTuner.semitones > 0 ? `+${config.animeTuner.semitones.toFixed(1)}` : config.animeTuner.semitones.toFixed(1)} st
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-6}
                    max={6}
                    step={0.5}
                    value={config.animeTuner.semitones}
                    onChange={(e) => {
                      const semitones = Number(e.target.value);
                      onUpdateConfig((prev) => ({
                        ...prev,
                        voicePitch: Number(Math.max(0.6, Math.min(1.5, Math.pow(2, semitones / 12))).toFixed(2)),
                        animeTuner: { ...prev.animeTuner, presetId: 'alya', semitones },
                      }));
                    }}
                    className="w-full accent-rose-500 cursor-pointer"
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-warm-700 dark:text-amber-100/80">Скорость (Tempo)</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {config.animeTuner.tempo.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.3}
                    step={0.01}
                    value={config.animeTuner.tempo}
                    onChange={(e) => {
                      const tempo = Number(e.target.value);
                      onUpdateConfig((prev) => ({
                        ...prev,
                        voiceRate: tempo,
                        animeTuner: { ...prev.animeTuner, tempo },
                      }));
                    }}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </label>
                <div className="space-y-1">
                  <span className="text-warm-700 dark:text-amber-100/80 block">Аниме-яркость (EQ)</span>
                  <div className="flex gap-1">
                    {(['off', 'soft', 'on'] as AnimeEqMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onUpdateConfig((prev) => ({ ...prev, animeTuner: { ...prev.animeTuner, eq: mode } }))}
                        className={`flex-1 py-1.5 rounded-md border text-[11px] font-mono uppercase cursor-pointer ${
                          config.animeTuner.eq === mode
                            ? 'border-amber-400 bg-amber-500/20 text-amber-900 dark:text-amber-100 font-bold'
                            : 'border-[color:var(--ng-border)] text-warm-600 dark:text-amber-200/70'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center justify-between gap-2 rounded-lg border border-rose-400/25 bg-black/[0.02] dark:bg-black/20 px-3 py-2 text-xs cursor-pointer">
                <div className="min-w-0">
                  <div className="font-semibold text-warm-900 dark:text-amber-50">
                    🎌 Режим Аля (RU + JP реакции)
                  </div>
                  <div className="text-[10px] text-warm-600 dark:text-amber-200/65 leading-snug">
                    Для персонажа «Вайфу / Кибер-тян»: редкие милые междометия <code>Ara~</code> / <code>Ganbatte!</code>. Без загруженного Kokoro JP безопасно пропускаются.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.alyaMode}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, alyaMode: e.target.checked }))}
                  className="w-4 h-4 accent-rose-500 cursor-pointer shrink-0"
                />
              </label>

              {isEdgeNeuralTripped().tripped && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-900 dark:text-amber-200">
                  <span>Edge Neural недоступен в этой сессии — активен мгновенный fallback без задержек.</span>
                  <button
                    type="button"
                    onClick={() => resetEdgeNeuralCircuitBreaker()}
                    className="px-2 py-0.5 rounded bg-amber-500/25 border border-amber-500/40 font-bold cursor-pointer"
                  >
                    Сброс
                  </button>
                </div>
              )}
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
                        voiceUri: '',
                        voicePitch: g === 'male' ? 0.85 : 1.12,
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
                  onClick={() => handleTestVoice('female')}
                  className="flex-1 ng-knowledge-button text-xs py-1.5 justify-center"
                >
                  Тест Ж
                </button>
                <button
                  type="button"
                  onClick={() => handleTestVoice('male')}
                  className="flex-1 ng-knowledge-button text-xs py-1.5 justify-center"
                >
                  Тест М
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
                  {voices.map((v) => {
                    const g = classifyVoiceGender(v);
                    const tag = g === 'male' ? 'М' : g === 'female' ? 'Ж' : '·';
                    return (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        [{tag}] {v.name} ({v.lang})
                      </option>
                    );
                  })}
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
                  min={0.1}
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
                  min={0.6}
                  max={1.5}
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
                  min={0.7}
                  max={1.4}
                  step={0.02}
                  value={config.voiceRate}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, voiceRate: Number(e.target.value) }))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </label>
            </div>

            {/* Live Voice Diagnostics & Exact Latency Profiler */}
            {(() => {
              const counts = voiceCounts;
              const sel = selectedVoiceInfo;
              const totalCount = Math.max(diag.totalVoices, counts.total);
              const ruCount = Math.max(diag.ruVoicesCount, counts.ru);
              const isErr = diag.status === 'error';
              const isFallback = diag.status === 'fallback' || diag.fallbackActive;
              const isSpeaking = diag.status === 'speaking';
              const isOk = diag.status === 'completed';
              const engineLabel =
                diag.engineUsed === 'zip_onnx' ? 'ONNX/WASM (Worker)'
                  : diag.engineUsed === 'edge_neural' ? 'Edge Neural (Svetlana)'
                    : diag.engineUsed === 'zip_audiopack' ? 'Аудио-пак'
                      : diag.engineUsed === 'external_tts' ? 'Внешний RVC/TTS'
                        : diag.engineUsed === 'server' ? 'Gemini TTS (prefetch)'
                          : diag.engineUsed === 'browser' ? 'Браузер'
                            : 'ожидание';

              return (
                <>
                  <div
                    className={`rounded-xl border p-3 text-[11px] font-mono space-y-1.5 ${
                      isErr
                        ? 'border-rose-500/50 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                        : isFallback
                          ? 'border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                          : isSpeaking
                            ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                            : isOk
                              ? 'border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200'
                              : 'border-[color:var(--ng-border)] bg-black/[0.03] dark:bg-white/[0.03] text-warm-700 dark:text-amber-100/80'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-sans font-semibold text-xs">
                      <span>Живая диагностика голоса</span>
                      <span className="font-mono text-[10px] opacity-85">
                        Движок: {engineLabel} · {diag.status}
                      </span>
                    </div>
                    <div className="rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-black/25 px-2.5 py-1.5 text-[10px] tabular-nums">
                      Подготовка/Кэш: <strong>{diag.prepMs} мс</strong>
                      {' | '}Синтез/Запрос TTS: <strong>{diag.synthesisMs} мс</strong>
                      {' | '}DSP: <strong>{diag.dspMs} мс</strong>
                      {' | '}TTFA: <strong>{diag.startMs} мс</strong>
                      {' | '}Движок: <strong>{engineLabel}</strong>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 leading-snug">
                      <div>
                        SpeechSynthesis API: <strong>{isTtsSupported() ? 'Поддерживается' : 'Нет'}</strong>
                      </div>
                      <div>
                        Найдено голосов: <strong>{totalCount} (RU: {ruCount})</strong>
                      </div>
                      {diag.activePackName !== '—' && (
                        <div className="sm:col-span-2 truncate">
                          Активный .zip пакет: <strong>{diag.activePackName}</strong>
                        </div>
                      )}
                      <div className="sm:col-span-2 truncate">
                        Активный голос: <strong>{diag.engineUsed === 'browser' ? sel.label : diag.activeVoiceName}</strong>
                        {' | '}Громкость: <strong>{Math.round(config.voiceVolume * 100)}%</strong>
                        {' | '}Pitch <strong>{sel.effectivePitch}</strong> / Rate <strong>{sel.effectiveRate}</strong>
                      </div>
                      {sel.singleVoiceAdaptation && diag.engineUsed === 'browser' && (
                        <div className="sm:col-span-2 text-amber-700 dark:text-amber-300 font-sans text-[11px]">
                          В системе нет отдельных М/Ж русских голосов — применена адаптация тона ({config.voiceGender === 'male' ? 'ниже' : 'выше'}).
                        </div>
                      )}
                      <div className="sm:col-span-2">
                        Последнее событие: <strong>{diag.lastEvent}</strong>
                      </div>
                    </div>
                    {diag.lastError && (
                      <div className="flex items-start gap-1.5 pt-1 text-rose-700 dark:text-rose-300 font-sans text-xs">
                        <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{diag.lastError}</span>
                      </div>
                    )}
                    {totalCount === 0 && !diag.lastError && config.ttsEngine === 'browser' && (
                      <div className="text-amber-700 dark:text-amber-300 font-sans text-[11px]">
                        Браузер вернул 0 голосов. Переключите движок на «Авто» или «Gemini HD TTS (сервер)».
                      </div>
                    )}
                  </div>

                  {/* ZIP Voice Pack Library & Auto-Importer */}
                  <VoicePackLibrary
                    config={config}
                    onUpdateConfig={onUpdateConfig}
                    onPreviewMood={(m) => setPreviewMood(m)}
                  />
                </>
              );
            })()}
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
