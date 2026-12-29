import { useEffect, useRef } from 'react';
import { ShieldCheck, SlidersHorizontal, X } from 'lucide-react';

interface GeminiApiModalProps {
  open: boolean;
  onClose: () => void;
  strictness: 'strict' | 'balanced';
  onChangeStrictness: (mode: 'strict' | 'balanced') => void;
}

export function GeminiApiModal({
  open,
  onClose,
  strictness,
  onChangeStrictness,
}: GeminiApiModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="ng-goals-dialog"
      aria-label="Параметры AI-аудита Cyber-Oracle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <SlidersHorizontal size={18} className="text-emerald-500" aria-hidden="true" />
              Настройки Cyber-Oracle
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
              Параметры 2-фазного краниофациального аудита через серверный SSE Gemini Vision (`gemini-helium`, `thinking_level: medium`).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно"
            className="ng-knowledge-icon"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-warm-800 dark:text-amber-100">
            Тон анализа
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onChangeStrictness('strict')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                strictness === 'strict'
                  ? 'border-emerald-400 bg-emerald-500/15'
                  : 'border-warm-200 dark:border-white/10'
              }`}
            >
              <div className="font-display text-sm font-bold text-warm-900 dark:text-white">
                Жёсткий аудит
              </div>
              <div className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
                Прямой разбор отёчности, угла челюсти и осанки без лести.
              </div>
            </button>
            <button
              type="button"
              onClick={() => onChangeStrictness('balanced')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                strictness === 'balanced'
                  ? 'border-emerald-400 bg-emerald-500/15'
                  : 'border-warm-200 dark:border-white/10'
              }`}
            >
              <div className="font-display text-sm font-bold text-warm-900 dark:text-white">
                Сбалансированный
              </div>
              <div className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
                Спокойная экспертная оценка с акцентом на план правок.
              </div>
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-warm-800 dark:text-emerald-100/90 space-y-1.5">
          <div className="font-semibold inline-flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
            <ShieldCheck size={15} aria-hidden="true" />
            Приватность и подключение
          </div>
          <p className="leading-relaxed">
            Все еженедельные снимки хранятся только локально в IndexedDB твоего браузера. При запуске аудита выбранное фото отправляется на серверный маршрут приложения (`/api/health/face-audit`), где обрабатывается без сохранения.
          </p>
        </div>

        <div className="space-y-1.5 text-xs text-warm-600 dark:text-amber-200/75">
          <div className="font-semibold text-warm-800 dark:text-amber-100">Чек-лист честного фото:</div>
          <ul className="list-disc pl-4 space-y-1">
            <li>Утренний свет от окна спереди, без жёстких теней сверху.</li>
            <li>Камера строго на уровне глаз на расстоянии вытянутой руки.</li>
            <li>Расслабленное лицо, ровная шея, без втягивания щёк и фильтров.</li>
          </ul>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="ng-bio-btn px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            Готово
          </button>
        </div>
      </div>
    </dialog>
  );
}
