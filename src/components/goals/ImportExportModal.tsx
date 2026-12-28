import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, FileJson, Upload, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  downloadTextFile,
  exportGoalsToCsv,
  exportGoalsToJson,
  exportGoalsToTxt,
  parseGoalsImport,
  type GoalItem,
  type GoalMilestone,
} from '../../data/initialGoals';

interface ImportExportModalProps {
  open: boolean;
  onClose: () => void;
  goals: readonly GoalItem[];
  milestones: readonly GoalMilestone[];
  onImportGoals: (items: GoalItem[]) => void;
}

export function ImportExportModal({
  open,
  onClose,
  goals,
  milestones,
  onImportGoals,
}: ImportExportModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [rawText, setRawText] = useState('');
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const parsed = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseGoalsImport(rawText);
  }, [rawText]);

  const handleFile = async (file: File) => {
    setFileError('');
    setStatusMessage('');
    if (/\.xlsx?$/i.test(file.name)) {
      setFileError('Бинарные файлы .xlsx не читаются напрямую в браузере. Сохраните таблицу в Excel как «CSV (UTF-8)» и загрузите её сюда.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFileError('Файл превышает допустимый размер (5 МБ).');
      return;
    }
    try {
      const content = await file.text();
      setRawText(content);
      setStatusMessage(`Загружен файл «${file.name}». Проверьте предпросмотр ниже.`);
    } catch {
      setFileError('Не удалось прочитать файл.');
    }
  };

  const applyImport = () => {
    if (!parsed || !parsed.goals.length) return;
    onImportGoals(parsed.goals);
    setRawText('');
    setStatusMessage('');
    setFileError('');
    onClose();
  };

  const triggerExport = (format: 'csv' | 'txt' | 'json') => {
    setFileError('');
    if (format === 'csv') {
      downloadTextFile('netguard-goals.csv', exportGoalsToCsv(goals), 'text/csv;charset=utf-8');
      setStatusMessage('Файл Excel (.csv, UTF-8 BOM) сформирован.');
    } else if (format === 'txt') {
      downloadTextFile('netguard-goals.txt', exportGoalsToTxt(goals), 'text/plain;charset=utf-8');
      setStatusMessage('Текстовый файл (.txt) сформирован.');
    } else {
      downloadTextFile(
        'netguard-goals.json',
        exportGoalsToJson({ version: 1, goals: [...goals], milestones: [...milestones] }),
        'application/json;charset=utf-8',
      );
      setStatusMessage('JSON-бэкап сформирован.');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-labelledby="ng-goals-io-title"
      className="ng-goals-dialog"
    >
      <div className="space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-warm-200 dark:border-amber-500/20 pb-3">
          <div>
            <h2 id="ng-goals-io-title" className="font-display text-lg font-bold text-warm-900 dark:text-amber-100">
              Импорт и экспорт целей
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
              Переносите график в Excel (.csv), текстовый список (.txt/.md) или полный JSON-бэкап.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно"
            className="ng-knowledge-icon !w-9 !min-h-9"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Export strip */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-warm-800 dark:text-amber-100 flex items-center gap-1.5">
            <Download size={14} aria-hidden="true" />
            <span>Экспортировать текущие цели ({goals.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => triggerExport('csv')}
              className="ng-knowledge-button justify-start px-3 py-2.5"
            >
              <FileSpreadsheet size={16} aria-hidden="true" />
              <span>Excel (.csv)</span>
            </button>
            <button
              type="button"
              onClick={() => triggerExport('txt')}
              className="ng-knowledge-button justify-start px-3 py-2.5"
            >
              <FileText size={16} aria-hidden="true" />
              <span>TXT / Markdown</span>
            </button>
            <button
              type="button"
              onClick={() => triggerExport('json')}
              className="ng-knowledge-button justify-start px-3 py-2.5"
            >
              <FileJson size={16} aria-hidden="true" />
              <span>JSON-бэкап</span>
            </button>
          </div>
        </div>

        {/* Import dropzone */}
        <div className="space-y-2.5 pt-2 border-t border-warm-200 dark:border-amber-500/20">
          <div className="text-xs font-semibold text-warm-800 dark:text-amber-100 flex items-center gap-1.5">
            <Upload size={14} aria-hidden="true" />
            <span>Импорт из файла или буфера обмена</span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile(file);
            }}
            className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
              dragging
                ? 'border-amber-400 bg-amber-500/10'
                : 'border-warm-300 dark:border-amber-500/30 bg-warm-100/60 dark:bg-[#140F0A]/70'
            }`}
          >
            <p className="text-xs text-warm-700 dark:text-amber-100/85">
              Перетащите файл <span className="font-mono">.csv</span>, <span className="font-mono">.txt</span>, <span className="font-mono">.md</span> или <span className="font-mono">.json</span> сюда
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-2.5 ng-knowledge-button"
            >
              Выбрать файл
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.csv,.json,.xlsx,text/plain,text/csv,application/json"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleFile(file);
              }}
            />
          </div>

          <label className="grid gap-1 text-xs">
            <span className="text-warm-600 dark:text-amber-200/75">Или вставьте строки вручную:</span>
            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setFileError('');
                setStatusMessage('');
              }}
              placeholder={`[x] 2027-05 | Сдать CCNA | Сети | Приоритет: S | Прогресс: 100%\n[ ] 2027-06 | Настроить WireGuard VPN на VPS | Linux | Приоритет: A | Прогресс: 40%`}
              className="ng-knowledge-input font-mono text-xs leading-relaxed resize-y"
            />
          </label>
        </div>

        {/* Status / Errors */}
        {fileError && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>{fileError}</span>
          </div>
        )}
        {statusMessage && (
          <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Parse preview */}
        {parsed && (
          <div className="rounded-xl border border-warm-200 dark:border-amber-500/25 bg-warm-100/70 dark:bg-[#140F0A]/80 p-3 space-y-2 text-xs">
            {parsed.errors.length > 0 ? (
              <p className="text-rose-700 dark:text-rose-300">{parsed.errors[0]}</p>
            ) : (
              <>
                <div className="font-semibold text-warm-900 dark:text-amber-200 tabular-nums">
                  Будет добавлено {parsed.goals.length} новых целей
                  {parsed.skippedLines > 0 ? ` (пропущено строк: ${parsed.skippedLines})` : ''}
                </div>
                <ul className="max-h-36 overflow-auto space-y-1 text-warm-700 dark:text-amber-100/80">
                  {parsed.goals.slice(0, 8).map((g) => (
                    <li key={g.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        [{g.done ? 'x' : ' '}] {g.title}
                      </span>
                      <span className="font-mono text-[11px] shrink-0 text-warm-500 dark:text-amber-300/70">
                        {g.category} · {g.priority} · {g.progress}%
                      </span>
                    </li>
                  ))}
                  {parsed.goals.length > 8 && (
                    <li className="text-warm-500 dark:text-amber-200/60">
                      …и ещё {parsed.goals.length - 8}
                    </li>
                  )}
                </ul>
              </>
            )}
          </div>
        )}

        {/* Footer actions */}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" className="ng-knowledge-button" onClick={onClose}>
            Закрыть
          </button>
          <button
            type="button"
            disabled={!parsed || parsed.goals.length === 0}
            onClick={applyImport}
            className="ng-knowledge-button ng-knowledge-primary"
          >
            Добавить в цели{parsed && parsed.goals.length > 0 ? ` (${parsed.goals.length})` : ''}
          </button>
        </div>
      </div>
    </dialog>
  );
}
