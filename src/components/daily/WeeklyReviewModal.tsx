import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FilePlus2, Loader2, Sparkles, X } from 'lucide-react';
import type { GoalItem } from '../../data/initialGoals';
import { buildWeeklyReviewSnapshot } from '../../services/healthAnalytics';
import {
  buildAiRouterHeaders,
  formatRouteBadge,
  type AiRouteMeta,
} from '../../services/aiRouterClient';
import type { HealthState } from '../health/healthStorage';
import { todayIsoDate, type ProfileData } from '../profile/profileStorage';

interface WeeklyReviewPayload {
  headline: string;
  score: number;
  wins: string[];
  leaks: string[];
  correlations: string[];
  nextWeekPriorities: string[];
  noteMarkdown: string;
}

interface WeeklyReviewModalProps {
  open: boolean;
  onClose: () => void;
  healthState: HealthState;
  profile: ProfileData;
  goals: readonly GoalItem[];
  onSaveNote?: (
    folderId: 'health:audits' | 'health:measurements' | 'health:protocols',
    title: string,
    body: string,
  ) => Promise<void>;
}

export function WeeklyReviewModal({
  open,
  onClose,
  healthState,
  profile,
  goals,
  onSaveNote,
}: WeeklyReviewModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState<WeeklyReviewPayload | null>(null);
  const [routeMeta, setRouteMeta] = useState<AiRouteMeta | null>(null);
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const generate = async () => {
    setLoading(true);
    setError('');
    setSavedNotice('');
    try {
      const snapshot = buildWeeklyReviewSnapshot({ healthState, profile, goals });
      const res = await fetch('/api/agent/weekly-review', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...buildAiRouterHeaders(),
        },
        body: JSON.stringify({ snapshot }),
      });
      const data = (await res.json()) as {
        review?: WeeklyReviewPayload;
        route?: AiRouteMeta;
        error?: string;
      };
      if (!res.ok || !data.review) {
        setError(data.error || `Не удалось сформировать разбор (${res.status}).`);
        return;
      }
      setReview(data.review);
      setRouteMeta(data.route ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Сетевая ошибка при обращении к серверу.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && !review && !loading && !error) {
      void generate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSaveToNotes = async () => {
    if (!review || !onSaveNote) return;
    const dateKey = todayIsoDate();
    const title = `Воскресный разбор ${dateKey} (${Math.round(review.score)}/100)`;
    const body =
      review.noteMarkdown?.trim() ||
      `# ${title}\n\n${review.headline}\n\n## Сильные стороны\n${review.wins.map((w) => `- ${w}`).join('\n')}\n\n## Точки слива\n${review.leaks.map((l) => `- ${l}`).join('\n')}\n\n## Приоритеты\n${review.nextWeekPriorities.map((p) => `- ${p}`).join('\n')}`;
    await onSaveNote('health:protocols', title, body);
    setSavedNotice('Сохранено в Заметки → Здоровье / Протоколы');
  };

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      aria-label="Воскресный AI-разбор недели"
      className="m-auto w-[min(94vw,42rem)] max-h-[88dvh] overflow-y-auto rounded-2xl border border-amber-500/35 bg-[#120E09] text-amber-50 shadow-2xl p-0 backdrop:bg-black/75 backdrop:backdrop-blur-xs"
    >
      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-300 font-semibold">
              <Sparkles size={13} aria-hidden="true" />
              <span>AI-АНАЛИТИКА ЗА 7 ДНЕЙ</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white mt-0.5">
              Воскресный разбор недели
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть разбор"
            className="w-8 h-8 rounded-lg flex items-center justify-center border border-white/10 hover:border-amber-400/45 text-amber-100/75 cursor-pointer"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {loading && (
          <div className="flex items-center justify-center gap-2.5 py-10 text-sm text-amber-200/80">
            <Loader2 size={18} className="animate-spin text-amber-400" aria-hidden="true" />
            <span>Анализирую питание, натрий, сон, тренировки, лицо и учёбу…</span>
          </div>
        )}

        {error && !loading && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 space-y-2.5 text-xs text-rose-100">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => void generate()}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 font-semibold cursor-pointer"
            >
              Попробовать снова
            </button>
          </div>
        )}

        {review && !loading && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
              <div className="space-y-1 min-w-0">
                <div className="font-display text-base font-bold text-white leading-snug">
                  {review.headline}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-amber-200/70">
                  <span>Объективная сводка по фактическим записям</span>
                  {routeMeta && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md border border-amber-400/25 bg-black/30 text-[10px] text-amber-200/90">
                      {formatRouteBadge(routeMeta)}
                    </span>
                  )}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-mono text-3xl font-extrabold text-[#FEF08A] tabular-nums leading-none">
                  {Math.round(review.score)}
                </div>
                <div className="text-[10px] font-mono text-amber-200/60 mt-1">/ 100</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-emerald-300">Сильные стороны</div>
                <ul className="space-y-1 text-xs text-emerald-50/90 list-disc pl-4">
                  {review.wins.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>

              <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-rose-300">Точки слива</div>
                <ul className="space-y-1 text-xs text-rose-50/90 list-disc pl-4">
                  {review.leaks.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>
            </div>

            {review.correlations?.length > 0 && (
              <div className="rounded-xl border border-sky-400/25 bg-sky-500/5 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-sky-300">Связки (питание / сон → лицо / учёба)</div>
                <ul className="space-y-1 text-xs text-sky-50/90 list-disc pl-4">
                  {review.correlations.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>
            )}

            <div className="rounded-xl border border-amber-400/25 bg-white/[0.03] p-3.5 space-y-1.5">
              <div className="text-xs font-bold text-[#FEF08A]">3 приоритета на следующую неделю</div>
              <ol className="space-y-1 text-xs text-amber-50/90 list-decimal pl-4">
                {review.nextWeekPriorities.map((item, i) => <li key={i}>{item}</li>)}
              </ol>
            </div>

            {savedNotice && (
              <div className="inline-flex items-center gap-1.5 text-xs text-emerald-300 font-medium">
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>{savedNotice}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
          <button
            type="button"
            disabled={loading}
            onClick={() => void generate()}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/15 text-amber-100/80 hover:bg-white/[0.06] cursor-pointer disabled:opacity-50"
          >
            Обновить разбор
          </button>
          <div className="flex items-center gap-2">
            {review && onSaveNote && (
              <button
                type="button"
                onClick={() => void handleSaveToNotes()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-100 cursor-pointer"
              >
                <FilePlus2 size={14} aria-hidden="true" />
                <span>В Заметки</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="ng-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Готово
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
