import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Cloud,
  Database,
  Download,
  FileArchive,
  HardDrive,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createFullBackup,
  downloadBackupJson,
  downloadBackupZip,
  factoryResetAllData,
  getLastBackupAt,
  measureLocalBackupFootprint,
  parseBackupFile,
  restoreFullBackup,
  type BackupStatsSummary,
  type NetGuardFullBackup,
  type RestoreMode,
} from '../../services/backupService';
import { archiveOldDailyLogs, countOldDailyLogKeys } from '../../services/storageQuotaGuard';
import { useSettings } from '../../context/SettingsContext';

interface BackupManagerProps {
  totalLessonsCount: number;
  doneLessonsCount: number;
  onDataRestored: () => void;
}

interface CloudSyncStatus {
  configured: boolean;
  d1: boolean;
  r2: boolean;
  mode: string;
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
    photosWith3DCount: 0,
    lessonsCount: 0,
    shortcutsCount: 0,
    approxKb: 0,
  });
  const [oldLogs, setOldLogs] = useState({ oldKeys: [] as string[], approxKb: 0 });
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => getLastBackupAt());
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{
    backup: NetGuardFullBackup;
    stats: BackupStatsSummary;
  } | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');
  const [resetConfirmText, setResetConfirmText] = useState('');

  const refreshFootprint = useCallback(async () => {
    const measured = await measureLocalBackupFootprint();
    setFootprint(measured);
    setOldLogs(countOldDailyLogKeys(90));
    setLastBackupAt(getLastBackupAt());
  }, []);

  useEffect(() => {
    void refreshFootprint();
    void fetch('/api/sync/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data === 'object') {
          setCloudStatus(data as CloudSyncStatus);
        }
      })
      .catch(() => {
        setCloudStatus(null);
      });
  }, [refreshFootprint]);

  const backupAgeDays = lastBackupAt
    ? Math.floor((Date.now() - Date.parse(lastBackupAt)) / 86_400_000)
    : null;
  const backupStale = backupAgeDays === null || backupAgeDays >= 7;

  const handleExportZip = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    playSound('click');
    try {
      const { backup, stats } = await createFullBackup();
      const filename = await downloadBackupZip(backup);
      setLastBackupAt(backup.exportedAt);
      playSound('success');
      setMessage({
        kind: 'ok',
        text: `ZIP-бэкап сохранён: ${filename} (${stats.notesCount} заметок, ${stats.photosCount} фото, ${stats.photosWith3DCount} с 3D, ${stats.lessonsCount} правил агента).`,
      });
    } catch (err: unknown) {
      playSound('alert');
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Не удалось создать ZIP-бэкап.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    playSound('click');
    try {
      const { backup, stats } = await createFullBackup();
      const filename = await downloadBackupJson(backup);
      setLastBackupAt(backup.exportedAt);
      playSound('success');
      setMessage({
        kind: 'ok',
        text: `JSON-копия сохранена: ${filename} (${stats.notesCount} заметок, ${stats.photosCount} фото, ${stats.photosWith3DCount} с 3D).`,
      });
    } catch (err: unknown) {
      playSound('alert');
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Не удалось создать JSON-копию.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveOldLogs = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const { movedDays, freedKb } = await archiveOldDailyLogs(90);
      await refreshFootprint();
      playSound('success');
      setMessage({
        kind: 'ok',
        text: movedDays > 0
          ? `Перенесено в архив IndexedDB: ${movedDays} дн. (освобождено ~${freedKb} КБ в localStorage).`
          : 'Старых логов старше 90 дней не найдено.',
      });
    } catch (err: unknown) {
      playSound('alert');
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Ошибка архивации логов.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    try {
      const parsed = await parseBackupFile(file);
      setRestoreMode('merge');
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
      await restoreFullBackup(pendingBackup.backup, restoreMode);
      confirmDialogRef.current?.close();
      setPendingBackup(null);
      await refreshFootprint();
      playSound('success');
      setMessage({
        kind: 'ok',
        text: restoreMode === 'replace'
          ? 'Данные полностью заменены из резервной копии. Обновление страницы…'
          : 'Данные успешно восстановлены и объединены. Обновление страницы…',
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
          <div className="text-[11px] font-mono text-warm-600 dark:text-amber-200/70">Фото (3D-точки)</div>
          <div className="font-display text-2xl font-black tabular-nums text-warm-900 dark:text-amber-50 mt-1">
            {footprint.photosCount}
            <span className="text-xs font-mono text-emerald-500 ml-1.5">({footprint.photosWith3DCount})</span>
          </div>
        </div>
        <div className="obsidian-panel p-4">
          <div className="text-[11px] font-mono text-warm-600 dark:text-amber-200/70">Объём локально</div>
          <div className="font-display text-2xl font-black tabular-nums text-warm-900 dark:text-amber-50 mt-1">
            {footprint.approxKb} КБ
          </div>
        </div>
      </div>

      {/* Backup reminder banner */}
      <div
        className={`rounded-xl border p-3.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
          backupStale
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
            : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
        }`}
      >
        <div className="inline-flex items-center gap-2 font-medium">
          <ShieldCheck size={15} aria-hidden="true" />
          <span>
            {lastBackupAt
              ? `Последний бэкап: ${new Date(lastBackupAt).toLocaleString('ru-RU')} (${backupAgeDays} дн. назад)`
              : 'Резервная копия ещё не создавалась — рекомендуем скачать .zip-архив.'}
          </span>
        </div>
        {footprint.lessonsCount > 0 || footprint.shortcutsCount > 0 ? (
          <span className="font-mono text-[11px] opacity-80">
            Память агента: {footprint.lessonsCount} правил · {footprint.shortcutsCount} шорткатов
          </span>
        ) : null}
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
              Полная резервная копия (ZIP v2 + JSON)
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Компактный .zip сохраняет бинарные фото, 478 3D-точек, biometrics3D, заметки, правила и шорткаты AI-агента, цели, питание и все настройки.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportZip()}
            className="ng-primary px-4 py-2.5 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            {busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <FileArchive size={15} aria-hidden="true" />}
            Скачать полный .zip
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportJson()}
            className="ng-knowledge-button px-4 py-2.5 text-xs font-semibold"
          >
            <Download size={15} aria-hidden="true" />
            Экспорт .json
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="ng-knowledge-button px-4 py-2.5 text-xs font-semibold"
          >
            <Upload size={15} aria-hidden="true" />
            Восстановить (.zip / .json)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,application/zip,application/json,.json"
            className="sr-only"
            onChange={(e) => void handleFilePicked(e.target.files?.[0])}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[color:var(--ng-border)]">
          <div className="flex items-center gap-2 text-[11px] font-mono text-warm-600 dark:text-amber-200/60">
            <HardDrive size={13} aria-hidden="true" />
            <span>Ключей в localStorage: {footprint.storageKeysCount} · Логи старше 90 дн.: {oldLogs.oldKeys.length} ({oldLogs.approxKb} КБ)</span>
          </div>
          {oldLogs.oldKeys.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleArchiveOldLogs()}
              className="ng-knowledge-button px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1.5"
            >
              <Archive size={13} aria-hidden="true" />
              Архивировать старые логи
            </button>
          )}
        </div>
      </div>

      {/* Optional Cloudflare D1 + R2 sync status */}
      <div className="obsidian-panel p-5 space-y-2.5 border-sky-500/25">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex items-center gap-2">
            <Cloud size={18} className="text-sky-400" aria-hidden="true" />
            <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
              Облачная синхронизация (Cloudflare D1 + R2)
            </h3>
          </div>
          <span
            className={`font-mono text-[11px] px-2 py-0.5 rounded-md border ${
              cloudStatus?.configured
                ? 'border-emerald-500/40 text-emerald-500 bg-emerald-500/10'
                : 'border-warm-300 dark:border-white/15 text-warm-600 dark:text-amber-200/70'
            }`}
          >
            {cloudStatus?.configured ? 'Подключено' : 'Локальный режим'}
          </span>
        </div>
        <p className="text-xs text-warm-600 dark:text-amber-200/75 leading-relaxed">
          {cloudStatus?.configured
            ? `Привязки активны: D1 (${cloudStatus.d1 ? 'да' : 'нет'}), R2 (${cloudStatus.r2 ? 'да' : 'нет'}).`
            : 'Сейчас данные хранятся локально в браузере. Эндпоинты /api/sync/* уже готовы — чтобы включить кросс-девайс синхронизацию, привяжите D1 (DB) и R2 (MEDIA) в wrangler.jsonc и задайте API_ACCESS_TOKEN.'}
        </p>
      </div>

      <div className="obsidian-panel p-5 border-rose-500/35 space-y-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle size={19} className="text-rose-500 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
              Аварийная очистка (Factory Reset)
            </h3>
            <p className="text-xs text-warm-600 dark:text-amber-200/75 mt-0.5">
              Удаляет все локальные данные NetGuard: localStorage, все 7 баз IndexedDB (заметки, фото, аватары, реакции, обучение агента, TTS-кэш, архив логов) и OPFS.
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
            Восстановить данные ({pendingBackup?.stats.formatLabel ?? ''})?
          </h3>
          <p className="text-xs text-warm-700 dark:text-amber-100/85 leading-relaxed">
            Резервная копия от{' '}
            <strong className="font-mono">
              {pendingBackup ? new Date(pendingBackup.stats.exportedAt).toLocaleString('ru-RU') : ''}
            </strong>.
          </p>
          {pendingBackup && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs font-mono">
              <div className="p-2 rounded-lg border border-[color:var(--ng-border)]">
                <div className="font-bold text-base">{pendingBackup.stats.storageKeysCount}</div>
                <div className="opacity-70">ключей</div>
              </div>
              <div className="p-2 rounded-lg border border-[color:var(--ng-border)]">
                <div className="font-bold text-base">{pendingBackup.stats.notesCount}</div>
                <div className="opacity-70">заметок</div>
              </div>
              <div className="p-2 rounded-lg border border-[color:var(--ng-border)]">
                <div className="font-bold text-base">{pendingBackup.stats.photosCount}</div>
                <div className="opacity-70">фото ({pendingBackup.stats.photosWith3DCount} 3D)</div>
              </div>
              <div className="p-2 rounded-lg border border-[color:var(--ng-border)]">
                <div className="font-bold text-base">{pendingBackup.stats.lessonsCount + pendingBackup.stats.shortcutsCount}</div>
                <div className="opacity-70">память AI</div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-xs">
            <button
              type="button"
              onClick={() => setRestoreMode('merge')}
              className={`rounded-lg border px-3 py-2 text-left cursor-pointer ${
                restoreMode === 'merge'
                  ? 'border-emerald-500/60 bg-emerald-500/10 font-bold'
                  : 'border-[color:var(--ng-border)]'
              }`}
            >
              <div>Объединить</div>
              <div className="text-[10px] opacity-70 font-normal">Сохранить текущие + добавить из копии</div>
            </button>
            <button
              type="button"
              onClick={() => setRestoreMode('replace')}
              className={`rounded-lg border px-3 py-2 text-left cursor-pointer ${
                restoreMode === 'replace'
                  ? 'border-amber-500/60 bg-amber-500/10 font-bold'
                  : 'border-[color:var(--ng-border)]'
              }`}
            >
              <div>Заменить чисто</div>
              <div className="text-[10px] opacity-70 font-normal">Очистить текущие и загрузить копию</div>
            </button>
          </div>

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
            Это действие необратимо удалит все заметки, фото лица, 3D-сканы, аватары, правила AI-агента, цели, замеры и прогресс уроков. Для подтверждения введите слово <strong className="font-mono text-rose-500">СБРОС</strong>:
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
