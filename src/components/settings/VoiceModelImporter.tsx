import { useCallback, useEffect, useRef, useState } from 'react';
import { HardDrive, Loader2, Play, Trash2, Upload, X } from 'lucide-react';
import {
  VOICE_MODELS_CHANGED_EVENT,
  deleteVoiceArchive,
  formatVoiceBytes,
  getVoiceStorageQuota,
  importVoiceArchive,
  loadVoicePreviewUrl,
  listVoiceArchives,
  type VoiceArchiveRecord,
  type VoiceImportProgress,
  type VoiceStorageQuota,
} from '../../services/zipVoiceImporter';

/**
 * Streaming voice-model archive importer (ONNX / RVC / audio previews).
 * Streams the ZIP inside a Web Worker into OPFS with no artificial size cap.
 */
export function VoiceModelImporter() {
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [archives, setArchives] = useState<VoiceArchiveRecord[]>(() => listVoiceArchives());
  const [quota, setQuota] = useState<VoiceStorageQuota>({ usage: 0, quota: 0, available: 0 });
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<VoiceImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setArchives(listVoiceArchives());
    void getVoiceStorageQuota().then(setQuota);
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener(VOICE_MODELS_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(VOICE_MODELS_CHANGED_EVENT, refresh);
      abortRef.current?.abort();
      audioRef.current?.pause();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, [refresh]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setProgress(null);
    setImporting(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await importVoiceArchive(file, {
        signal: controller.signal,
        onProgress: setProgress,
      });
      refresh();
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Импорт отменён. Уже распакованные файлы удалены при следующей очистке.');
      } else {
        setError(err instanceof Error ? err.message : 'Не удалось импортировать архив');
      }
    } finally {
      abortRef.current = null;
      setImporting(false);
      setProgress(null);
    }
  };

  const togglePreview = async (rec: VoiceArchiveRecord) => {
    setError(null);
    if (previewId === rec.id) {
      audioRef.current?.pause();
      audioRef.current = null;
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
      setPreviewId(null);
      return;
    }
    const url = await loadVoicePreviewUrl(rec);
    if (!url) {
      setError('Аудио-превью не найдено в этом архиве.');
      return;
    }
    audioRef.current?.pause();
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = url;
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onended = () => {
      if (previewUrlRef.current === url) {
        URL.revokeObjectURL(url);
        previewUrlRef.current = null;
      }
      setPreviewId(null);
    };
    setPreviewId(rec.id);
    try {
      await audio.play();
    } catch {
      setPreviewId(null);
      setError('Браузер заблокировал воспроизведение превью. Нажмите ещё раз.');
    }
  };

  const handleDelete = async (rec: VoiceArchiveRecord) => {
    if (previewId === rec.id) {
      audioRef.current?.pause();
      audioRef.current = null;
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
      setPreviewId(null);
    }
    await deleteVoiceArchive(rec.id);
    refresh();
  };

  const pct = progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <div className="rounded-xl border border-[color:var(--ng-border)] p-3.5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-display text-xs font-bold text-warm-900 dark:text-amber-50">
            Голосовые модели и RVC-архивы (потоковый импорт .zip)
          </div>
          <div className="text-[11px] text-warm-600 dark:text-amber-200/70">
            Без лимита 250 МБ: архив распаковывается в Web Worker по одному файлу прямо в OPFS. {
              quota.quota > 0
                ? `Свободно ${formatVoiceBytes(quota.available)} из ${formatVoiceBytes(quota.quota)}.`
                : 'Квота браузера недоступна.'
            }
          </div>
        </div>
        <label className="ng-knowledge-button px-2.5 py-1.5 text-[11px] cursor-pointer inline-flex items-center gap-1.5">
          {importing ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Upload size={12} aria-hidden="true" />}
          Импортировать .zip
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            className="sr-only"
            disabled={importing}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void handleFile(file);
            }}
          />
        </label>
      </div>

      {importing && (
        <div className="rounded-lg border border-sky-400/40 bg-sky-500/10 p-2.5 space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">
              {progress
                ? `Файл ${progress.current}/${progress.total}: ${progress.entry}`
                : 'Чтение центрального каталога ZIP…'}
            </span>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-300 cursor-pointer"
            >
              <X size={11} aria-hidden="true" /> Отмена
            </button>
          </div>
          <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
            <div className="h-full bg-sky-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
          <div className="flex justify-between text-[10px] text-warm-600 dark:text-amber-200/70">
            <span>{pct}%</span>
            {progress && <span>{formatVoiceBytes(progress.processedBytes)} / {formatVoiceBytes(progress.totalBytes)}</span>}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {archives.length === 0 ? (
        <div className="text-[11px] text-warm-600 dark:text-amber-200/70 flex items-center gap-1.5">
          <HardDrive size={12} aria-hidden="true" /> Импортированные голосовые архивы появятся здесь и сохранятся между сессиями.
        </div>
      ) : (
        <div className="space-y-2">
          {archives.map((rec) => (
            <div
              key={rec.id}
              className="rounded-lg border border-[color:var(--ng-border)] p-2.5 flex flex-col gap-1.5 text-[11px]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-warm-900 dark:text-amber-50 truncate">{rec.fileName}</div>
                  <div className="text-[10px] text-warm-600 dark:text-amber-200/65">
                    {rec.storedFiles} файлов · {formatVoiceBytes(rec.totalBytes)} · {rec.storage.toUpperCase()}
                    {rec.skippedFiles > 0 ? ` · пропущено ${rec.skippedFiles}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {rec.previewPath && (
                    <button
                      type="button"
                      onClick={() => void togglePreview(rec)}
                      className="ng-knowledge-button px-2 py-1 text-[10px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play size={10} aria-hidden="true" /> {previewId === rec.id ? 'Стоп' : 'Превью'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(rec)}
                    title="Удалить архив и все распакованные файлы"
                    className="p-1 rounded-lg text-rose-600 dark:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {rec.hasOnnx && <span className="px-1.5 py-0.5 rounded border border-emerald-400/40 text-emerald-700 dark:text-emerald-300">ONNX</span>}
                {rec.hasRvc && <span className="px-1.5 py-0.5 rounded border border-violet-400/40 text-violet-700 dark:text-violet-300">RVC .pth</span>}
                {rec.hasIndex && <span className="px-1.5 py-0.5 rounded border border-sky-400/40 text-sky-700 dark:text-sky-300">.index</span>}
                {rec.previewPath && <span className="px-1.5 py-0.5 rounded border border-amber-400/40 text-amber-700 dark:text-amber-300">аудио-превью</span>}
              </div>
              {rec.topLevel.length > 0 && (
                <div className="text-[10px] text-warm-600 dark:text-amber-200/60 truncate">
                  {rec.topLevel.slice(0, 4).join(' · ')}{rec.topLevel.length > 4 ? ' …' : ''}
                </div>
              )}
              {rec.hasRvc && (
                <div className="text-[10px] text-warm-600 dark:text-amber-200/70">
                  RVC-модель сохранена локально. Для синтеза голоса нужен локальный RVC-сервер — импорт прошёл без ошибок.
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
