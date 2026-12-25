import { useEffect } from 'react';
import { Code2, X } from 'lucide-react';
import { CodeExplorerSection } from './CodeExplorerSection';

interface CodeDrawerProps {
  open: boolean;
  onClose: () => void;
  onDownloadZip: () => void;
  zipBusy: boolean;
}

export function CodeDrawer({
  open,
  onClose,
  onDownloadZip,
  zipBusy,
}: CodeDrawerProps) {
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Исходный код проекта NetGuard"
    >
      {/* Glass backdrop scrim */}
      <button
        type="button"
        aria-label="Закрыть панель исходного кода"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/65 backdrop-blur-sm cursor-pointer"
      />

      {/* Slide-over drawer panel */}
      <div className="relative w-full max-w-[1060px] h-full bg-slate-50/95 dark:bg-[#080B11]/95 backdrop-blur-2xl border-l border-slate-200 dark:border-white/[0.1] shadow-[0_0_64px_rgba(0,0,0,0.7)] flex flex-col animate-ng-fade-up">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#0B0F17]/80 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Code2 className="w-5 h-5 text-cyan-600 dark:text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                Исходный код NetGuard (Python 3)
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Все файлы проекта, тесты, systemd и HTML-шаблоны отчётов
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
          <CodeExplorerSection onDownloadZip={onDownloadZip} zipBusy={zipBusy} />
        </div>
      </div>
    </div>
  );
}
