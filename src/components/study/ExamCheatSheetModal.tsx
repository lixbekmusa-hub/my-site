import { useMemo, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { BookMarked, Check, Copy, FileText, X } from 'lucide-react';
import type { StudySourceRecord } from '../../services/studySourcesDb';
import { saveStudyNote } from '../../features/notes/notesStore';

interface ExamCheatSheetModalProps {
  source: StudySourceRecord;
  onClose: () => void;
}

export function ExamCheatSheetModal({ source, onClose }: ExamCheatSheetModalProps) {
  const [copied, setCopied] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const safeHtml = useMemo(() => {
    const raw = marked.parse(source.cheatSheet || `# Шпаргалка: ${source.title}`, { async: false });
    return DOMPurify.sanitize(typeof raw === 'string' ? raw : '');
  }, [source.cheatSheet, source.title]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(source.cheatSheet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Не удалось скопировать в буфер обмена.');
    }
  };

  const handleExportToNotes = async () => {
    setSavingNote(true);
    setError('');
    try {
      const id = await saveStudyNote(
        source.categoryId,
        `Шпаргалка: ${source.title}`,
        source.cheatSheet,
      );
      setSavedNoteId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить в Заметки.');
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Шпаргалка к экзамену: ${source.title}`}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl border border-warm-300 dark:border-white/[0.14] bg-white dark:bg-[#0d111a] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-warm-200 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-flame-600 dark:text-flame-400 shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-sm sm:text-base font-bold text-warm-900 dark:text-white truncate">
                Общая шпаргалка к экзамену
              </div>
              <div className="text-[11px] text-warm-500 dark:text-warm-400 truncate">
                {source.title} · {source.detectedLanguage}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-warm-300 dark:border-white/[0.14] hover:border-flame-500/50 text-warm-800 dark:text-warm-100 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Скопировано' : 'Копировать MD'}</span>
            </button>
            <button
              type="button"
              disabled={savingNote || Boolean(savedNoteId)}
              onClick={() => void handleExportToNotes()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-flame-600 text-white hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] disabled:opacity-70 cursor-pointer"
            >
              {savedNoteId ? <Check className="w-3.5 h-3.5" /> : <BookMarked className="w-3.5 h-3.5" />}
              <span>{savedNoteId ? 'Сохранено в Заметки' : savingNote ? 'Сохранение…' : 'В Заметки NetGuard'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть шпаргалку"
              className="p-1.5 rounded-lg hover:bg-warm-200/70 dark:hover:bg-white/[0.08] text-warm-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          className="flex-1 overflow-y-auto px-6 py-5 prose prose-sm dark:prose-invert max-w-none leading-relaxed"
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />

        {error && (
          <div className="px-5 py-2.5 text-xs text-rose-600 dark:text-rose-400 border-t border-warm-200 dark:border-white/[0.08]">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
