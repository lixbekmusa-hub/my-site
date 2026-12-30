import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  HardDrive,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createFullBackup,
  downloadBackupJson,
  factoryResetAllData,
  measureLocalBackupFootprint,
  parseAndValidateBackup,
  restoreFullBackup,
  type BackupStatsSummary,
  type NetGuardFullBackup,
} from '../../services/backupService';
import { useSettings } from '../../context/SettingsContext';
import {
  clearAllVoicePacks,
  formatBytesCompact,
  getVoicePacksFootprint,
  subscribeVoicePacks,
} from '../../agent/voicePackDb';
import { clearOnnxCachesForPack } from '../../agent/onnxTtsEngine';

interface BackupManagerProps {
  totalLessonsCount: number;
  doneLessonsCount: number;
  onDataRestored: () => void;
}

export function BackupManager({
  totalLessonsCount,
  doneLessonsCount,
  onDataRestored,
}: BackupManagerProps) {
  const { playSound } = useSettings();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const resetDialogRef = useRef<HTMLDialogElement>(null);

  const [footprint, setFootprint] = useState({
    storageKeysCount: 0,
    notesCount: 0,
    photosCount: 0,
    approxKb: 0,
  });
  const [voiceFootprint, setVoiceFootprint] = useState({ count: 0, totalBytes: 0, totalMb: 0 });
  const [confirmClearVoices, setConfirmClearVoices] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{
    backup: NetGuardFullBackup;
    stats: BackupStatsSummary;
  } | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState('');

  const refreshFootprint = useCallback(async () => {
    const [measured, voices] = await Promise.all([
      measureLocalBackupFootprint(),
      getVoicePacksFootprint(),
    ]);
    setFootprint(measured);
    setVoiceFootprint(voices);
  }, []);

  useEffect(() => {
    void refreshFootprint();
    return subscribeVoicePacks(() => {
      void getVoicePacksFootprint().then(setVoiceFootprint);
    });
  }, [refreshFootprint]);

  const handleClearVoicePacks = async () => {
    setBusy(true);
    try {
      clearOnnxCachesForPack();
      await clearAllVoicePacks();
      setConfirmClearVoices(false);
      await refreshFootprint();
      playSound('success');
      setMessage({ kind: 'ok', text: 'Голосовые пакеты (.zip) успешно удалены из IndexedDB.' });
    } catch (err: unknown) {
      playSound('alert');
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Не удалось очистить голосовые пакеты.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    playSound('click');
    try {
      const { backup, stats } = await createFullBackup();
      const filename = downloadBackupJson(backup);
      playSound('success');
      setMessage({
        kind: 'ok',
        text: `Бэкап сохранён: ${filename} (${stats.storageKeysCount} разделов, ${stats.notesCount} заметок, ${stats.photosCount} фото).`,
      });
    } catch (err: unknown) {
      playSound('alert');
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Не удалось создать резервную копию.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    try {
      const text = await file.text();
      const parsed = parseAndValidateBackup(text);
      setPendingBackup(parsed);
      confirmDialogRef.current?.showModal();
    } catch (err: unknown) {
      playSound('alert');
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Не удалось прочитать файл бэкапа.',
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingBackup || busy) return;
    setBusy(true);
    try {
      await restoreFullBackup(pendingBackup.backup);
      confirmDialogRef.current?.close();
      setPendingBackup(null);
      await refreshFootprint();
      playSound('success');
      setMessage({
        kind: 'ok',
        text: 'Данные успешно восстановлены и объединены. Страница обновит состояние.',
      });
      onDataRestored();
    } catch (err: unknown) {
      playSound('alert');
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Ошибка при восстановлении данных.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOpenReset = () => {
    playSound('alert');
    setResetConfirmText('');
    resetDialogRef.current?.showModal();
  };

  const handleConfirmReset = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'СБРОС') return;
    setBusy(true);
    try {
      await factoryResetAllData();
      resetDialogRef.current?.close();
      onDataRestored();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="obsidian-panel p-4">
          <div className="text-[11px] font-mono text-warm-600 dark:text-amber-200/70">Уроки</div>
          <div className="font-display text-2xl font-black tabular-nums text-warm-900 dark:text-amber-50 mt-1">
            {doneLessonsCount}/{totalLessonsCount}
          </div>
        </div>
        <div className="obsidian-panel p-4">
          <div className="text-[11px] font-mono text-warm-600 dark:text-amber-200/70">Заметки</div>
          <div className="font-display text-2xl font-black tabular-nums text-warm-900 dark:text-amber-50 mt-1">
            {footprint.notesCount}
          </div>
        </div>
        <div className="obsidian-panel p-4">
          <div className="text-[11px] font-mono text-warm-600 dark:text-amber-200/70">Фото (Здоровье)</div>
          <div className="font-display text-2xl font-black tabular-nums text-warm-900 dark:text-amber-50 mt-1">
            {footprint.photosCount}
          </div>
        </div>
        <div className="obsidian-panel p-4">
          <div className="text-[11px] font-mono text-warm-600 dark:text-amber-200/70">Объём локально</div>
          <div className="font-display text-2xl font-black tabular-nums text-warm-900 dark:text-amber-50 mt-1">
            {footprint.approxKb} КБ
          </div>
        </div>
      </div>

      {message && (
        <div
          role="status"
          className={`rounded-xl border p-3.5 text-xs font-medium ${
            message.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-900 dark:text-rose-200'
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="obsidian-panel p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Database size={19} className="text-flame-500" aria-hidden="true" />
          <div>
            <h2 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
              Полная резервная копия (1-Click Full Backup)
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Экспортирует в один JSON: заметки и папки (IndexedDB), прогресс всех {totalLessonsCount} уроков, профиль и стрик, цели, замеры, питание и фото из «Здоровья».
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExport()}
            className="ng-primary px-4 py-2.5 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            {busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
            Экспортировать всё (.json)
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="ng-knowledge-button px-4 py-2.5 text-xs font-semibold"
          >
            <Upload size={15} aria-hidden="true" />
            Импортировать бэкап (.json)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(e) => void handleFilePicked(e.target.files?.[0])}
          />
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono text-warm-600 dark:text-amber-200/60">
          <HardDrive size={13} aria-hidden="true" />
          <span>Ключей в localStorage: {footprint.storageKeysCount} · Всё хранится локально на устройстве.</span>
        </div>
      </div>

      <div className="obsidian-panel p-5 border-amber-500/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
              Голосовые пакеты AI-Агента (IndexedDB)
            </h3>
            <p className="text-xs text-warm-600 dark:text-amber-200/75 mt-0.5">
              Хранятся отдельно от localStorage (netguard_voice_packs):{' '}
              <strong className="font-mono tabular-nums">
                {voiceFootprint.count} шт. · {formatBytesCompact(voiceFootprint.totalBytes)}
              </strong>
            </p>
          </div>
          {!confirmClearVoices ? (
            <button
              type="button"
              disabled={busy || voiceFootprint.count === 0}
              onClick={() => setConfirmClearVoices(true)}
              className="px-3.5 py-2 text-xs font-bold rounded-lg border border-amber-500/45 bg-amber-500/10 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 disabled:opacity-45 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 size={13} aria-hidden="true" />
              Очистить голоса (.zip)
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-500/10 px-2.5 py-1.5 text-xs">
              <span className="font-semibold text-rose-700 dark:text-rose-200">Удалить все пакеты?</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClearVoicePacks()}
                className="px-2.5 py-1 rounded bg-rose-500 text-white font-bold cursor-pointer"
              >
                Да
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearVoices(false)}
                className="px-2 py-1 rounded border border-[color:var(--ng-border)] cursor-pointer"
              >
                Отмена
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="obsidian-panel p-5 border-rose-500/35 space-y-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle size={19} className="text-rose-500 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
              Аварийная очистка (Factory Reset)
            </h3>
            <p className="text-xs text-warm-600 dark:text-amber-200/75 mt-0.5">
              Удаляет все локальные данные NetGuard: уроки, профиль, цели, настройки, дневной лог, заметки и фото. Рекомендуется сначала скачать бэкап.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleOpenReset}
          className="px-4 py-2 text-xs font-bold rounded-lg border border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Trash2 size={14} aria-hidden="true" />
          Сбросить прогресс к заводским настройкам
        </button>
      </div>

      <dialog
        ref={confirmDialogRef}
        className="ng-goals-dialog"
        aria-label="Подтверждение импорта бэкапа"
        onClick={(e) => { if (e.target === e.currentTarget) confirmDialogRef.current?.close(); }}
      >
        <div className="space-y-4">
          <h3 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
            Восстановить данные?
          </h3>
          <p className="text-xs text-warm-700 dark:text-amber-100/85 leading-relaxed">
            Текущие данные будут объединены с резервной копией от{' '}
            <strong className="font-mono">
              {pendingBackup ? new Date(pendingBackup.stats.exportedAt).toLocaleString('ru-RU') : ''}
            </strong>.
          </p>
          {pendingBackup && (
            <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
              <div className="p-2 rounded-lg border border-[color:var(--ng-border)]">
                <div className="font-bold text-base">{pendingBackup.stats.storageKeysCount}</div>
                <div className="opacity-70">разделов</div>
              </div>
              <div className="p-2 rounded-lg border border-[color:var(--ng-border)]">
                <div className="font-bold text-base">{pendingBackup.stats.notesCount}</div>
                <div className="opacity-70">заметок</div>
              </div>
              <div className="p-2 rounded-lg border border-[color:var(--ng-border)]">
                <div className="font-bold text-base">{pendingBackup.stats.photosCount}</div>
                <div className="opacity-70">фото</div>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => confirmDialogRef.current?.close()}
              className="ng-knowledge-button text-xs"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirmRestore()}
              className="ng-primary px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Восстановить
            </button>
          </div>
        </div>
      </dialog>

      <dialog
        ref={resetDialogRef}
        className="ng-goals-dialog"
        aria-label="Двойное подтверждение сброса"
        onClick={(e) => { if (e.target === e.currentTarget) resetDialogRef.current?.close(); }}
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-rose-500">
            <AlertTriangle size={20} aria-hidden="true" />
            <h3 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
              Подтверждение полного сброса
            </h3>
          </div>
          <p className="text-xs text-warm-700 dark:text-amber-100/85 leading-relaxed">
            Это действие необратимо удалит все заметки, фото лица, цели, замеры и прогресс уроков. Для подтверждения введите слово <strong className="font-mono text-rose-500">СБРОС</strong>:
          </p>
          <input
            type="text"
            value={resetConfirmText}
            onChange={(e) => setResetConfirmText(e.target.value)}
            placeholder="СБРОС"
            className="ng-knowledge-input font-mono text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => resetDialogRef.current?.close()}
              className="ng-knowledge-button text-xs"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={busy || resetConfirmText.trim().toUpperCase() !== 'СБРОС'}
              onClick={() => void handleConfirmReset()}
              className="px-4 py-2 text-xs font-bold rounded-lg bg-rose-600 text-white disabled:opacity-45 cursor-pointer"
            >
              Удалить всё
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
