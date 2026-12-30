import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronUp,
  FolderSearch,
  Music,
  PackageOpen,
  Pencil,
  Play,
  Server,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AGENT_PRESETS,
  type AgentAudioPackMode,
  type AgentConfig,
  type AgentPresetId,
  type AgentTtsEngine,
} from '../../agent/agentConfig';
import {
  clearOnnxCachesForPack,
  isExternalEndpointTripped,
  resetExternalCircuitBreaker,
  validateExternalTtsUrl,
  warmupOnnxPack,
} from '../../agent/onnxTtsEngine';
import {
  BUILTIN_IRINA_PACK_ID,
  downloadBuiltinIrinaPack,
  findInstalledJapaneseVoicePack,
  type BuiltinDownloadProgress,
} from '../../agent/builtinVoiceModels';
import { previewVoicePack, unlockSpeechSynthesis } from '../../agent/speechService';
import {
  deleteVoicePack,
  formatBytesCompact,
  getStorageQuotaEstimate,
  getVoicePacksSnapshot,
  renameVoicePack,
  subscribeVoicePacks,
  type StorageQuotaEstimate,
  type VoicePackRecord,
  type VoiceReactionCategory,
} from '../../agent/voicePackDb';
import { importVoicePackFromZip, type VoiceImportProgress } from '../../agent/zipVoiceImporter';

interface VoicePackLibraryProps {
  config: AgentConfig;
  onUpdateConfig: (updater: (prev: AgentConfig) => AgentConfig) => void;
  onPreviewMood?: (mood: 'idle' | 'talking' | 'warning' | 'happy') => void;
}

const PRESET_ORDER: AgentPresetId[] = ['waifu', 'bro', 'chibi', 'mentor'];

const CATEGORY_LABELS: Record<VoiceReactionCategory, string> = {
  greeting: 'Приветствие',
  confirm: 'Подтверждение',
  thinking: 'Раздумье',
  error: 'Ошибка / соль',
  proactive: 'Советы',
  other: 'Прочие',
};

function engineForPackType(type: VoicePackRecord['type']): AgentTtsEngine {
  if (type === 'onnx') return 'zip_onnx';
  if (type === 'external_required') return 'external_tts';
  return 'zip_audiopack';
}

export function VoicePackLibrary({
  config,
  onUpdateConfig,
  onPreviewMood,
}: VoicePackLibraryProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [packs, setPacks] = useState<VoicePackRecord[]>(() => getVoicePacksSnapshot());
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState<VoiceImportProgress | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showExternal, setShowExternal] = useState(Boolean(config.externalTtsUrl));
  const [saveHeavyWeights, setSaveHeavyWeights] = useState(false);
  const [quota, setQuota] = useState<StorageQuotaEstimate | null>(null);
  const [downloadingIrina, setDownloadingIrina] = useState<BuiltinDownloadProgress | null>(null);

  useEffect(() => {
    const refreshQuota = () => {
      void getStorageQuotaEstimate().then(setQuota).catch(() => {});
    };
    const unsub = subscribeVoicePacks(() => {
      setPacks([...getVoicePacksSnapshot()]);
      refreshQuota();
    });
    setPacks([...getVoicePacksSnapshot()]);
    refreshQuota();
    return unsub;
  }, []);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImportError(null);
    const files = Array.from(fileList);
    let lastImported: VoicePackRecord | null = null;

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      try {
        const record = await importVoicePackFromZip(file, {
          saveHeavyWeights,
          onProgress: (p) => {
            const batchSuffix = files.length > 1 ? ` (${i + 1}/${files.length})` : '';
            setProgress({ ...p, detail: `${p.detail}${batchSuffix}` });
          },
        });
        lastImported = record;
      } catch (err: unknown) {
        setImportError(err instanceof Error ? err.message : `Ошибка импорта ${file.name}`);
        setProgress({ stage: 'error', pct: 0, detail: 'Импорт прерван' });
        return;
      }
    }

    // Auto-select and warm up the newly imported compatible voice pack so it works out of the box
    if (lastImported && (lastImported.type === 'onnx' || lastImported.type === 'audiopack')) {
      const nextEngine = engineForPackType(lastImported.type);
      onUpdateConfig((prev) => ({
        ...prev,
        activeVoicePackId: lastImported.id,
        ttsEngine: nextEngine,
        presetVoicePacks: {
          ...prev.presetVoicePacks,
          [prev.preset]: lastImported.id,
        },
      }));
      if (lastImported.type === 'onnx') {
        void warmupOnnxPack(lastImported).catch(() => {});
      }
      onPreviewMood?.('happy');
      window.setTimeout(() => onPreviewMood?.('idle'), 1200);
    }

    window.setTimeout(() => setProgress(null), 2400);
  };

  const handleActivatePack = (pack: VoicePackRecord) => {
    const nextEngine = pack.type === 'external_required'
      ? (config.externalTtsUrl && validateExternalTtsUrl(config.externalTtsUrl) ? 'external_tts' : (pack.audioCount > 0 ? 'zip_audiopack' : 'external_tts'))
      : engineForPackType(pack.type);

    onUpdateConfig((prev) => ({
      ...prev,
      activeVoicePackId: pack.id,
      ttsEngine: nextEngine,
      presetVoicePacks: {
        ...prev.presetVoicePacks,
        [prev.preset]: pack.id,
      },
    }));
    if (pack.type === 'onnx') {
      void warmupOnnxPack(pack).catch(() => {});
    }
  };

  const handleTogglePresetBinding = (presetId: AgentPresetId, pack: VoicePackRecord) => {
    onUpdateConfig((prev) => {
      const current = prev.presetVoicePacks?.[presetId];
      const nextMap = { ...prev.presetVoicePacks };
      if (current === pack.id) {
        delete nextMap[presetId];
      } else {
        nextMap[presetId] = pack.id;
      }
      const isCurrentPreset = prev.preset === presetId;
      return {
        ...prev,
        presetVoicePacks: nextMap,
        ...(isCurrentPreset && current !== pack.id
          ? { activeVoicePackId: pack.id, ttsEngine: engineForPackType(pack.type) }
          : {}),
      };
    });
  };

  const handleDownloadIrina = async () => {
    if (downloadingIrina) return;
    unlockSpeechSynthesis();
    setImportError(null);
    setDownloadingIrina({ pct: 1, detail: 'Подготовка загрузки ru_RU-irina-medium…' });
    try {
      const record = await downloadBuiltinIrinaPack((p) => setDownloadingIrina(p));
      onUpdateConfig((prev) => ({
        ...prev,
        activeVoicePackId: record.id,
        ttsEngine: 'zip_onnx',
        voiceGender: 'female',
        presetVoicePacks: {
          ...prev.presetVoicePacks,
          [prev.preset]: record.id,
        },
      }));
      void warmupOnnxPack(record).catch(() => {});
      onPreviewMood?.('happy');
      window.setTimeout(() => {
        onPreviewMood?.('idle');
        setDownloadingIrina(null);
      }, 1800);
    } catch (err: unknown) {
      setImportError(err instanceof Error ? err.message : 'Не удалось скачать модель ru_RU-irina-medium.');
      setDownloadingIrina(null);
    }
  };

  const handleTestPack = (pack: VoicePackRecord) => {
    unlockSpeechSynthesis();
    setImportError(null);
    void previewVoicePack(pack.id, {
      gender: config.voiceGender,
      preset: config.preset,
      volume: config.voiceVolume,
      rate: config.voiceRate,
      pitch: config.voicePitch,
      speakerId: config.onnxSpeakerIds?.[pack.id] ?? 0,
      externalTtsUrl: config.externalTtsUrl,
      animeTuner: config.animeTuner,
      onStart: () => onPreviewMood?.('talking'),
      onEnd: () => onPreviewMood?.('idle'),
      onError: (msg) => {
        setImportError(msg);
        onPreviewMood?.('warning');
      },
    });
  };

  const handleDeletePack = async (id: string) => {
    clearOnnxCachesForPack(id);
    await deleteVoicePack(id);
    setConfirmDeleteId(null);
    onUpdateConfig((prev) => {
      const nextBindings = { ...prev.presetVoicePacks };
      for (const key of Object.keys(nextBindings) as AgentPresetId[]) {
        if (nextBindings[key] === id) delete nextBindings[key];
      }
      const wasActive = prev.activeVoicePackId === id;
      return {
        ...prev,
        activeVoicePackId: wasActive ? '' : prev.activeVoicePackId,
        ttsEngine: wasActive && (prev.ttsEngine === 'zip_onnx' || prev.ttsEngine === 'zip_audiopack') ? 'auto' : prev.ttsEngine,
        presetVoicePacks: nextBindings,
      };
    });
  };

  const handleSaveRename = async () => {
    if (!renamingId || !renameDraft.trim()) {
      setRenamingId(null);
      return;
    }
    await renameVoicePack(renamingId, renameDraft);
    setRenamingId(null);
  };

  const totalPackBytes = packs.reduce((sum, p) => sum + p.sizeBytes, 0);
  const externalUrlValid = !config.externalTtsUrl.trim() || validateExternalTtsUrl(config.externalTtsUrl) !== null;
  const irinaInstalled = packs.some((p) => p.id === BUILTIN_IRINA_PACK_ID);
  const jpPack = findInstalledJapaneseVoicePack();

  return (
    <div className="space-y-3 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-warm-900 dark:text-amber-50">
          <PackageOpen size={14} className="text-amber-500" aria-hidden="true" />
          <span>Библиотека голосов и импорт (.zip)</span>
        </div>
        <span className="font-mono text-[10px] text-warm-600 dark:text-amber-200/65 tabular-nums">
          {quota ? `${quota.backend.toUpperCase()} · свободно ${formatBytesCompact(quota.availableBytes)}` : 'OPFS / IDB'} · {packs.length} шт. ({formatBytesCompact(totalPackBytes)})
        </span>
      </div>

      {/* 1-Click Recommended Russian Female Offline Neural Voice */}
      <div className="rounded-xl border border-rose-400/35 bg-rose-500/[0.06] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-display text-xs font-bold text-warm-900 dark:text-amber-50">
              Рекомендуемый оффлайн-голос: Piper Ирина (`ru_RU-irina-medium`)
            </div>
            <div className="text-[11px] text-warm-600 dark:text-amber-200/70">
              ~63 МБ в OPFS, работает в Web Worker без интернета + WSOLA «Аниме-тюнер» (+3.0 st)
            </div>
          </div>
          {irinaInstalled ? (
            <button
              type="button"
              onClick={() => {
                const p = packs.find((x) => x.id === BUILTIN_IRINA_PACK_ID);
                if (p) handleActivatePack(p);
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/60 text-emerald-900 dark:text-emerald-200 text-xs font-bold cursor-pointer shrink-0 inline-flex items-center gap-1"
            >
              <Check size={12} aria-hidden="true" />
              Установлен
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(downloadingIrina)}
              onClick={() => void handleDownloadIrina()}
              className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold cursor-pointer shrink-0 disabled:opacity-60"
            >
              {downloadingIrina ? `${downloadingIrina.pct}%` : 'Скачать в 1 клик (~63 МБ)'}
            </button>
          )}
        </div>
        {downloadingIrina && (
          <div className="space-y-1">
            <div className="text-[10px] font-mono text-rose-800 dark:text-rose-200">{downloadingIrina.detail}</div>
            <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
              <div className="h-full bg-rose-500 transition-all duration-200" style={{ width: `${downloadingIrina.pct}%` }} />
            </div>
          </div>
        )}
        <div className="text-[10px] text-warm-600 dark:text-amber-200/65">
          Kokoro-82M JP (`jf_alpha`) для тегов <code>[jp: ...]</code>:{' '}
          <strong>{jpPack ? `подключён (${jpPack.name})` : 'не загружен (используется голос ОС ja-JP или безопасный пропуск без ошибок)'}</strong>
        </div>
      </div>

      {/* Drag & Drop ZIP Upload Zone */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        multiple
        className="sr-only"
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <div
        role="button"
        tabIndex={0}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void handleFilesSelected(e.dataTransfer.files);
        }}
        className={`rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition-all ${
          dragOver
            ? 'border-emerald-400 bg-emerald-500/15 scale-[1.01]'
            : 'border-[color:var(--ng-border)] hover:border-amber-400/70 bg-black/[0.02] dark:bg-white/[0.02]'
        }`}
      >
        <div className="inline-flex items-center gap-2 font-display text-xs font-bold text-warm-900 dark:text-amber-50">
          <Upload size={15} className="text-amber-500" aria-hidden="true" />
          <span>Импортировать голос (.zip) — потоковая распаковка без лимита 250 МБ</span>
        </div>
        <p className="text-[11px] text-warm-600 dark:text-amber-200/65 mt-1">
          Поддерживаются большие архивы (300 МБ – 1.5+ ГБ) в фоновом потоке OPFS: ONNX/Piper, аудио-паки и RVC превью
        </p>
      </div>

      <label className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--ng-border)] px-3 py-1.5 text-[11px] cursor-pointer">
        <span className="text-warm-700 dark:text-amber-100/80">
          Сохранять тяжёлые веса RVC (`.pth` / `.safetensors`) в OPFS (для отправки на свой сервер)
        </span>
        <input
          type="checkbox"
          checked={saveHeavyWeights}
          onChange={(e) => setSaveHeavyWeights(e.target.checked)}
          className="w-3.5 h-3.5 accent-amber-500 cursor-pointer shrink-0"
        />
      </label>

      {/* Live Import Progress Bar */}
      {progress && (
        <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
            <span className="truncate font-semibold text-sky-900 dark:text-sky-200">{progress.detail}</span>
            <span className="tabular-nums shrink-0">{progress.pct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                progress.stage === 'error'
                  ? 'bg-rose-500'
                  : progress.stage === 'done'
                    ? 'bg-emerald-500'
                    : 'bg-sky-500'
              }`}
              style={{ width: `${progress.pct}%` }}
            />
          </div>
        </div>
      )}

      {importError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-800 dark:text-rose-200">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
          <span className="flex-1">{importError}</span>
          <button
            type="button"
            onClick={() => setImportError(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Скрыть ошибку"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Audio-pack Mode Toggle */}
      {packs.some((p) => p.type === 'audiopack' || p.audioCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--ng-border)] px-3 py-2 text-[11px]">
          <span className="text-warm-700 dark:text-amber-100/80 font-medium">Режим аудио-пака для длинных ответов ИИ:</span>
          <div className="flex items-center gap-1.5">
            {([
              { id: 'combo', label: 'Фразы + TTS' },
              { id: 'pack_only', label: 'Только фразы + текст' },
            ] as Array<{ id: AgentAudioPackMode; label: string }>).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onUpdateConfig((prev) => ({ ...prev, audioPackMode: m.id }))}
                className={`px-2 py-1 rounded-md border cursor-pointer ${
                  config.audioPackMode === m.id
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 font-bold'
                    : 'border-[color:var(--ng-border)] text-warm-600 dark:text-amber-200/70'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Installed Voice Packs List */}
      {packs.length > 0 && (
        <div className="space-y-2">
          {packs.map((pack) => {
            const isActive = config.activeVoicePackId === pack.id &&
              (config.ttsEngine === 'zip_onnx' || config.ttsEngine === 'zip_audiopack' || config.ttsEngine === 'external_tts');
            const isExpanded = expandedId === pack.id;
            const isRenaming = renamingId === pack.id;

            const badge = pack.type === 'onnx'
              ? { icon: BrainCircuit, label: 'ONNX Нейро-голос', cls: 'border-sky-500/40 bg-sky-500/15 text-sky-800 dark:text-sky-200' }
              : pack.type === 'audiopack'
                ? { icon: Music, label: `Аудио-пак (${pack.audioCount} фраз)`, cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200' }
                : { icon: AlertTriangle, label: 'Требует внешний сервер', cls: 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200' };
            const BadgeIcon = badge.icon;

            return (
              <div
                key={pack.id}
                className={`rounded-xl border p-3 space-y-2.5 text-xs transition-all ${
                  isActive
                    ? 'border-emerald-400 bg-emerald-500/10'
                    : 'border-[color:var(--ng-border)] bg-black/[0.02] dark:bg-white/[0.02]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    {isRenaming ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameDraft}
                          maxLength={64}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          className="ng-knowledge-input text-xs py-1 flex-1 min-w-[140px]"
                          aria-label="Новое имя пакета"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRename()}
                          className="px-2 py-1 rounded bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Check size={12} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className="px-1.5 py-1 rounded border border-[color:var(--ng-border)] cursor-pointer"
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-display font-bold text-warm-900 dark:text-amber-50 truncate">
                          {pack.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(pack.id);
                            setRenameDraft(pack.name);
                          }}
                          title="Переименовать"
                          className="opacity-60 hover:opacity-100 cursor-pointer"
                        >
                          <Pencil size={11} aria-hidden="true" />
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-semibold ${badge.cls}`}>
                        <BadgeIcon size={11} aria-hidden="true" />
                        {badge.label}
                      </span>
                      <span className="font-mono text-warm-600 dark:text-amber-200/65 tabular-nums">
                        {formatBytesCompact(pack.sizeBytes)} · {pack.fileCount} ф. · {(pack.storageBackend ?? 'idb').toUpperCase()}
                      </span>
                      {pack.skippedBytes && pack.skippedBytes > 0 ? (
                        <span className="font-mono text-emerald-700 dark:text-emerald-300/80">
                          сэкономлено {formatBytesCompact(pack.skippedBytes)}
                        </span>
                      ) : null}
                      {pack.sampleRate && (
                        <span className="font-mono text-warm-600 dark:text-amber-200/65">
                          {(pack.sampleRate / 1000).toFixed(1)} kHz
                        </span>
                      )}
                    </div>

                    {pack.externalHint && (
                      <p className="text-[11px] text-amber-800 dark:text-amber-200/90 leading-snug pt-0.5">
                        {pack.externalHint}
                      </p>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTestPack(pack)}
                      className="ng-knowledge-button !py-1 !px-2 text-[11px] inline-flex items-center gap-1"
                    >
                      <Play size={11} aria-hidden="true" />
                      Тест
                    </button>
                    <button
                      type="button"
                      onClick={() => handleActivatePack(pack)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 ${
                        isActive
                          ? 'border-emerald-400 bg-emerald-500 text-[#0c1a13]'
                          : 'border-[color:var(--ng-border)] hover:border-emerald-400 text-warm-800 dark:text-amber-100'
                      }`}
                    >
                      <Check size={11} aria-hidden="true" />
                      {isActive ? 'Активен' : 'Выбрать'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : pack.id)}
                      className="ng-knowledge-button !py-1 !px-2 text-[11px] inline-flex items-center gap-1"
                    >
                      <FolderSearch size={11} aria-hidden="true" />
                      Содержимое
                    </button>
                    {confirmDeleteId !== pack.id ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(pack.id)}
                        title="Удалить пакет из IndexedDB"
                        className="p-1.5 rounded-lg border border-[color:var(--ng-border)] hover:border-rose-400 text-rose-500 cursor-pointer"
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-1 rounded-lg border border-rose-500/50 bg-rose-500/15 px-1.5 py-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => void handleDeletePack(pack.id)}
                          className="px-1.5 py-0.5 rounded bg-rose-500 text-white font-bold cursor-pointer"
                        >
                          Удалить
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1 py-0.5 cursor-pointer"
                        >
                          Нет
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Multi-speaker selector for ONNX packs */}
                {pack.type === 'onnx' && pack.speakers.length > 1 && (
                  <label className="flex items-center gap-2 text-[11px]">
                    <span className="text-warm-600 dark:text-amber-200/70">Спикер в модели (speaker_id):</span>
                    <select
                      value={config.onnxSpeakerIds?.[pack.id] ?? 0}
                      onChange={(e) => {
                        const sid = Number(e.target.value);
                        onUpdateConfig((prev) => ({
                          ...prev,
                          onnxSpeakerIds: { ...prev.onnxSpeakerIds, [pack.id]: sid },
                        }));
                      }}
                      className="ng-knowledge-input !w-auto !py-1 !px-2 text-[11px]"
                    >
                      {pack.speakers.map((s) => (
                        <option key={s.id} value={s.id}>
                          #{s.id} — {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {/* Per-Character Binding Chips */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="text-warm-600 dark:text-amber-200/65">Привязать к персонажу:</span>
                  {PRESET_ORDER.map((presetId) => {
                    const bound = config.presetVoicePacks?.[presetId] === pack.id;
                    return (
                      <button
                        key={presetId}
                        type="button"
                        onClick={() => handleTogglePresetBinding(presetId, pack)}
                        className={`px-2 py-0.5 rounded-md border cursor-pointer ${
                          bound
                            ? 'border-amber-400 bg-amber-500/20 text-amber-900 dark:text-amber-100 font-bold'
                            : 'border-[color:var(--ng-border)] text-warm-600 dark:text-amber-200/65 hover:border-amber-400/50'
                        }`}
                      >
                        {AGENT_PRESETS[presetId].title.split('/')[0].trim()}
                      </button>
                    );
                  })}
                </div>

                {/* Expandable ZIP Contents & Categories */}
                {isExpanded && (
                  <div className="rounded-lg border border-[color:var(--ng-border)] bg-black/[0.03] dark:bg-black/30 p-2.5 space-y-2 text-[11px]">
                    {pack.audioCount > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {(Object.keys(CATEGORY_LABELS) as VoiceReactionCategory[]).map((cat) => {
                          const count = pack.categories?.[cat]?.length ?? 0;
                          if (count === 0) return null;
                          return (
                            <span
                              key={cat}
                              className="px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 font-mono text-[10px]"
                            >
                              {CATEGORY_LABELS[cat]}: {count}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {pack.unsupportedFiles.length > 0 && (
                      <div className="text-amber-700 dark:text-amber-300 text-[10px]">
                        Не поддерживаются в чистом браузере: {pack.unsupportedFiles.slice(0, 6).join(', ')}
                        {pack.unsupportedFiles.length > 6 ? ` (+${pack.unsupportedFiles.length - 6})` : ''}
                      </div>
                    )}
                    <div className="max-h-36 overflow-y-auto space-y-0.5 font-mono text-[10px] text-warm-700 dark:text-amber-100/75 pr-1">
                      {pack.files.slice(0, 60).map((f) => (
                        <div key={f.path} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            [{f.kind}] {f.path}
                          </span>
                          <span className="shrink-0 opacity-70 tabular-nums">{formatBytesCompact(f.size)}</span>
                        </div>
                      ))}
                      {pack.files.length > 60 && (
                        <div className="opacity-60">…и ещё {pack.files.length - 60} файлов</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Optional Advanced External RVC / TTS Endpoint */}
      <div className="rounded-xl border border-[color:var(--ng-border)] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowExternal((v) => !v)}
          className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-semibold text-warm-700 dark:text-amber-100/80 hover:bg-black/[0.02] dark:hover:bg-white/[0.03] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Server size={12} className="text-sky-500" aria-hidden="true" />
            Расширенные: локальный / внешний Endpoint для RVC / Cloning
          </span>
          {showExternal ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
        </button>
        {showExternal && (
          <div className="px-3 pb-3 pt-1 space-y-1.5 border-t border-[color:var(--ng-border)] text-[11px]">
            <div className="flex items-center gap-1.5">
              <input
                type="url"
                value={config.externalTtsUrl}
                placeholder="http://127.0.0.1:8000/tts (оставьте пустым, если не используется)"
                onChange={(e) => {
                  resetExternalCircuitBreaker();
                  onUpdateConfig((prev) => ({ ...prev, externalTtsUrl: e.target.value.slice(0, 300) }));
                }}
                className={`ng-knowledge-input flex-1 text-xs font-mono ${!externalUrlValid ? '!border-rose-500' : ''}`}
              />
              {isExternalEndpointTripped(config.externalTtsUrl).tripped && (
                <button
                  type="button"
                  onClick={() => resetExternalCircuitBreaker()}
                  className="px-2 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200 text-[10px] font-bold cursor-pointer shrink-0"
                >
                  Сброс
                </button>
              )}
            </div>
            {!externalUrlValid ? (
              <p className="text-rose-500 text-[10px]">Укажите корректный URL с http:// или https://</p>
            ) : isExternalEndpointTripped(config.externalTtsUrl).tripped ? (
              <p className="text-amber-700 dark:text-amber-300 text-[10px] leading-snug">
                Внешний сервер не ответил — включён мгновенный fallback на текущую сессию (без ожидания таймаута).
              </p>
            ) : (
              <p className="text-warm-600 dark:text-amber-200/60 text-[10px] leading-snug">
                Для продвинутых: подключите свой локальный RVC / GPT-SoVITS / Cloning сервер с точным клоном актрисы дубляжа (например, Али). Пустое поле НЕ опрашивается; при сбое 1 раз отключается на сессию.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
