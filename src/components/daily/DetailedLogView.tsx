import { useMemo, useState } from 'react';
import {
  BookOpen,
  Droplets,
  NotebookPen,
  Salad,
  Settings,
  Target,
  Terminal,
  MessagesSquare,
} from 'lucide-react';
import type { ActivityCategory, DailySummary } from '../../types/daily';
import { ObsidianPanel } from '../ui/ObsidianUI';

interface DetailedLogViewProps {
  summary: DailySummary;
  onOpenNote?: (noteId: string) => void;
}

const CATEGORY_META: Record<
  ActivityCategory,
  { label: string; color: string; icon: typeof BookOpen }
> = {
  study: { label: 'Учёба', color: '#F59E0B', icon: BookOpen },
  practice: { label: 'Практика', color: '#38BDF8', icon: Terminal },
  command: { label: 'CLI', color: '#A78BFA', icon: Terminal },
  health: { label: 'Здоровье', color: '#10B981', icon: Salad },
  hydration: { label: 'Гидратация', color: '#34D399', icon: Droplets },
  notes: { label: 'Заметки', color: '#FEF08A', icon: NotebookPen },
  goals: { label: 'Цели', color: '#FBBF24', icon: Target },
  interview: { label: 'Собеседование', color: '#FB923C', icon: MessagesSquare },
  setup: { label: 'Установка', color: '#D6D3D1', icon: Settings },
};

const FILTER_OPTIONS: Array<{ id: 'all' | 'study' | 'practice' | 'health' | 'notes' | 'goals'; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'study', label: 'Учёба' },
  { id: 'practice', label: 'Практика / CLI' },
  { id: 'health', label: 'Здоровье / Вода' },
  { id: 'notes', label: 'Заметки' },
  { id: 'goals', label: 'Цели' },
];

export function DetailedLogView({ summary, onOpenNote }: DetailedLogViewProps) {
  const [filter, setFilter] = useState<'all' | 'study' | 'practice' | 'health' | 'notes' | 'goals'>('all');

  const visibleEvents = useMemo(() => {
    if (filter === 'all') return summary.events;
    if (filter === 'study') return summary.events.filter((e) => e.category === 'study' || e.category === 'interview' || e.category === 'setup');
    if (filter === 'practice') return summary.events.filter((e) => e.category === 'practice' || e.category === 'command');
    if (filter === 'health') return summary.events.filter((e) => e.category === 'health' || e.category === 'hydration');
    return summary.events.filter((e) => e.category === filter);
  }, [summary.events, filter]);

  return (
    <div className="space-y-6">
      {/* Live Timeline Stream */}
      <ObsidianPanel padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white">
              Живой таймлайн суток
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Записей за {summary.dateKey}: {summary.events.length} · суммарный опыт: +{summary.xpToday} EXP
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer transition-colors ${
                  filter === opt.id
                    ? 'border-amber-400 bg-amber-500/20 text-flame-700 dark:text-[#FEF08A]'
                    : 'border-warm-300 dark:border-white/10 text-warm-600 dark:text-amber-200/70'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {visibleEvents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-warm-300 dark:border-amber-500/25 p-8 text-center text-sm text-warm-600 dark:text-amber-200/70">
            В журнале за этот день пока пусто. Завершите урок, выпейте воды или сохраните заметку — события появятся здесь автоматически.
          </div>
        ) : (
          <ol className="relative space-y-2.5 pl-4 border-l border-amber-500/30">
            {visibleEvents.map((event, idx) => {
              const meta = CATEGORY_META[event.category] ?? CATEGORY_META.study;
              const Icon = meta.icon;
              return (
                <li
                  key={event.id}
                  className="ng-daily-stagger relative rounded-xl border border-amber-500/25 bg-amber-500/[0.04] px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  style={{ animationDelay: `${Math.min(idx, 10) * 45}ms` }}
                >
                  <span
                    className="absolute -left-[22px] top-4 w-2.5 h-2.5 rounded-full ring-2 ring-[#120E0A]"
                    style={{ background: meta.color, boxShadow: `0 0 8px ${meta.color}` }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span className="font-bold text-warm-900 dark:text-white tabular-nums">
                        {event.timeLabel}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 font-semibold"
                        style={{ color: meta.color }}
                      >
                        <Icon size={12} aria-hidden="true" />
                        [{meta.label}]
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-warm-900 dark:text-amber-50">
                      {event.title}
                    </div>
                    {event.details && (
                      <div className="text-xs text-warm-600 dark:text-amber-200/75">
                        {event.details}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {event.noteId && onOpenNote && (
                      <button
                        type="button"
                        onClick={() => onOpenNote(event.noteId!)}
                        className="text-xs font-semibold text-flame-700 dark:text-amber-300 hover:underline cursor-pointer"
                      >
                        Открыть
                      </button>
                    )}
                    {event.xpGained > 0 && (
                      <span className="font-mono text-xs font-bold text-flame-700 dark:text-[#FEF08A] tabular-nums">
                        +{event.xpGained} EXP
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </ObsidianPanel>

      {/* 3 Detailed Breakdown Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Nutrition & Body Log */}
        <ObsidianPanel padding="md" className="space-y-3 border-emerald-500/25">
          <h3 className="font-display text-base font-bold text-warm-900 dark:text-white">
            Пищевой и телесный лог
          </h3>
          <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
            <div className="rounded-lg bg-emerald-500/10 px-2.5 py-2 text-emerald-800 dark:text-emerald-200">
              Вода: {(summary.waterMl / 1000).toFixed(2)} л
            </div>
            <div className="rounded-lg bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:text-amber-200">
              Ккал: {summary.kcal}
            </div>
            <div className="rounded-lg bg-warm-200/70 dark:bg-white/[0.06] px-2.5 py-2 col-span-2 text-warm-800 dark:text-amber-100">
              Б {summary.protein} г · Ж {summary.fat} г · У {summary.carbs} г
            </div>
            {summary.weightKg !== null && (
              <div className="rounded-lg bg-emerald-500/10 px-2.5 py-2 col-span-2 text-emerald-800 dark:text-emerald-300">
                Зафиксированный вес: {summary.weightKg} кг
              </div>
            )}
          </div>
          {summary.foods.length === 0 ? (
            <p className="text-xs text-warm-500 dark:text-amber-200/60">
              Приёмы пищи за этот день не записывались.
            </p>
          ) : (
            <ul className="max-h-44 overflow-y-auto divide-y divide-warm-200/70 dark:divide-white/[0.06] text-xs">
              {summary.foods.map((food) => (
                <li key={food.id} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="truncate text-warm-900 dark:text-amber-50">
                    <strong className="font-mono text-[10px] mr-1.5 text-emerald-500">{food.tier}</strong>
                    {food.name}
                  </span>
                  <span className="font-mono text-[11px] text-warm-600 dark:text-amber-200/75 tabular-nums shrink-0">
                    {food.protein}г Б
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ObsidianPanel>

        {/* Notes Created/Edited Today */}
        <ObsidianPanel padding="md" className="space-y-3">
          <h3 className="font-display text-base font-bold text-warm-900 dark:text-white">
            Заметки за день ({summary.notesUpdatedToday.length})
          </h3>
          {summary.notesUpdatedToday.length === 0 ? (
            <p className="text-xs text-warm-500 dark:text-amber-200/60">
              Заметок, созданных или обновлённых за эту дату, нет.
            </p>
          ) : (
            <ul className="space-y-2 max-h-56 overflow-y-auto">
              {summary.notesUpdatedToday.map((note) => (
                <li key={note.id} className="rounded-xl border border-warm-200 dark:border-white/10 p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenNote?.(note.id)}
                      className="text-xs font-semibold text-flame-700 dark:text-amber-200 hover:underline truncate cursor-pointer text-left"
                    >
                      {note.title}
                    </button>
                    <span className="font-mono text-[10px] text-warm-500 dark:text-amber-200/60 shrink-0 tabular-nums">
                      {note.wordCount} сл.
                    </span>
                  </div>
                  {note.preview && (
                    <p className="text-[11px] text-warm-600 dark:text-amber-200/70 line-clamp-2">
                      {note.preview}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </ObsidianPanel>

        {/* Study & CLI Command Journal */}
        <ObsidianPanel padding="md" className="space-y-3">
          <h3 className="font-display text-base font-bold text-warm-900 dark:text-white">
            Учебный и командный лог
          </h3>
          <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
            <div className="rounded-lg bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:text-amber-200">
              Уроки: {summary.lessonsDoneToday}
            </div>
            <div className="rounded-lg bg-warm-200/70 dark:bg-white/[0.06] px-2.5 py-2 text-warm-800 dark:text-amber-100">
              Собес: {summary.interviewToday}
            </div>
          </div>
          {summary.commandsLoggedToday.length === 0 ? (
            <p className="text-xs text-warm-500 dark:text-amber-200/60">
              Выполненные CLI-команды и сессии симулятора за эту дату пока не зафиксированы.
            </p>
          ) : (
            <ul className="space-y-1.5 max-h-44 overflow-y-auto font-mono text-[11px]">
              {summary.commandsLoggedToday.map((cmd) => (
                <li key={cmd.id} className="rounded-lg bg-[#0E0C0A] text-amber-200 px-2.5 py-1.5 border border-amber-500/20">
                  <span className="text-amber-400/70 mr-1.5">{cmd.timeLabel}</span>
                  <span>{cmd.title}</span>
                </li>
              ))}
            </ul>
          )}
        </ObsidianPanel>
      </div>
    </div>
  );
}
