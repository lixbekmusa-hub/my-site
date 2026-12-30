import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Lock,
  Mic,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  AGENT_PRESETS,
  PERMISSION_LABELS,
  type AgentCommStyle,
  type AgentConfig,
  type AgentDisplayMode,
  type AgentMood,
  type AgentPermissionCategory,
  type AgentPermissionPolicy,
  type AgentPresetId,
  type AgentProactiveFrequency,
  type AgentVoiceGender,
} from '../../agent/agentConfig';
import {
  deleteAgentAvatar,
  notifyAvatarsChanged,
  saveAgentAvatar,
} from '../../agent/avatarDb';
import {
  classifyVoiceGender,
  getRussianVoices,
  isTtsSupported,
  speakText,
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

export function AgentSettingsPanel({
  config,
  onUpdateConfig,
  onOpenAgent,
  onTriggerProactiveTip,
}: AgentSettingsPanelProps) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [previewMood, setPreviewMood] = useState<AgentMood>('idle');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const portraitInputRef = useRef<HTMLInputElement | null>(null);
  const chibiInputRef = useRef<HTMLInputElement | null>(null);
  const customPortraitUrl = useCustomAvatarUrl('portrait');
  const customChibiUrl = useCustomAvatarUrl('chibi');

  useEffect(() => {
    if (!isTtsSupported()) return;
    const sync = () => setVoices(getRussianVoices());
    sync();
    window.speechSynthesis.addEventListener?.('voiceschanged', sync);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', sync);
    };
  }, []);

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

  const handleTestVoice = () => {
    const sample = config.preset === 'waifu'
      ? `Привет! Я ${config.agentName}. Если нужно — зажми кнопку заметок, и я сразу помогу!`
      : `Привет! Я ${config.agentName}. Готов помочь с водой, Едамером, заметками и учёбой.`;
    speakText(sample, {
      gender: config.voiceGender,
      voiceUri: config.voiceUri,
      pitch: config.voicePitch,
      rate: config.voiceRate,
      onStart: () => setPreviewMood('talking'),
      onEnd: () => setPreviewMood('idle'),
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
              <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-50 inline-flex items-center gap-1.5">
                <Mic size={14} aria-hidden="true" />
                3. Голос (Мужской / Женский · TTS & STT)
              </h3>
              <button
                type="button"
                onClick={handleTestVoice}
                className="ng-bio-btn px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <Volume2 size={13} aria-hidden="true" />
                Тест голоса
              </button>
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
                        voicePitch: g === 'male' ? 0.92 : 1.12,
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
              <label className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--ng-border)] px-3 py-2 cursor-pointer">
                <span>Авто-озвучка ответов</span>
                <input
                  type="checkbox"
                  checked={config.autoSpeak}
                  onChange={(e) => onUpdateConfig((prev) => ({ ...prev, autoSpeak: e.target.checked }))}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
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
          <section className="space-y-3">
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
