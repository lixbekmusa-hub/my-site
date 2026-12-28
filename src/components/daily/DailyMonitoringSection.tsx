import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Gem,
  ScrollText,
} from 'lucide-react';
import { loadGoalsState, saveGoalsState, type GoalItem } from '../../data/initialGoals';
import { listNotesLibrary, subscribeNotes } from '../../features/notes/notesStore';
import type { NoteRecord } from '../../features/notes/notesTypes';
import {
  formatRuDateLabel,
  getDailyMetrics,
  shiftDateKey,
  subscribeDailyLog,
} from '../../services/dailyTrackerService';
import type { HealthState } from '../health/healthStorage';
import { useMotionDisabled } from '../PortalMotion';
import { todayIsoDate, type ProfileData } from '../profile/profileStorage';
import { ObsidianPanel } from '../ui/ObsidianUI';
import { DetailedLogView } from './DetailedLogView';
import { ExecutiveView } from './ExecutiveView';

type DailyMode = 'executive' | 'detailed';

interface DailyMonitoringSectionProps {
  profile: ProfileData;
  healthState: HealthState;
  onAddWater: (ml: number) => void;
  onRecordWeight: (weightKg: number) => void;
  onSaveQuickNote: (text: string) => Promise<void>;
  onLogSolvedTask: (title: string) => void;
  onGoalCompleted: (title: string) => void;
  onOpenSection: (section: 'study' | 'health' | 'notes' | 'goals') => void;
  onOpenNote: (noteId: string) => void;
}

function formatLiveClock(date: Date, withMs: boolean): string {
  const base = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
  if (!withMs) return base;
  return `${base}.${String(date.getMilliseconds()).padStart(3, '0')}`;
}

export function DailyMonitoringSection({
  profile,
  healthState,
  onAddWater,
  onRecordWeight,
  onSaveQuickNote,
  onLogSolvedTask,
  onGoalCompleted,
  onOpenSection,
  onOpenNote,
}: DailyMonitoringSectionProps) {
  const motionDisabled = useMotionDisabled();
  const [mode, setMode] = useState<DailyMode>('executive');
  const [selectedDate, setSelectedDate] = useState<string>(todayIsoDate());
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState<Date>(() => new Date());
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [goalsState, setGoalsState] = useState(loadGoalsState);

  const todayKey = todayIsoDate();
  const isToday = selectedDate === todayKey;

  useEffect(() => {
    const interval = motionDisabled ? 1000 : 73;
    const id = window.setInterval(() => setNow(new Date()), interval);
    return () => window.clearInterval(id);
  }, [motionDisabled]);

  useEffect(() => {
    let active = true;
    const refreshNotes = () => {
      void listNotesLibrary().then(
        (lib) => {
          if (active) setNotes(lib.notes);
        },
        () => {
          // Keep last list if IndexedDB is temporarily unavailable.
        },
      );
    };
    refreshNotes();
    const unsubNotes = subscribeNotes(refreshNotes);
    const unsubDaily = subscribeDailyLog(() => setTick((t) => t + 1));
    return () => {
      active = false;
      unsubNotes();
      unsubDaily();
    };
  }, []);

  const summary = useMemo(
    () =>
      getDailyMetrics({
        dateKey: selectedDate,
        profile,
        healthState,
        goals: goalsState.goals,
        notes,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedDate, profile, healthState, goalsState.goals, notes, tick],
  );

  const toggleGoal = (goalId: string) => {
    setGoalsState((prev) => {
      const nextGoals: GoalItem[] = prev.goals.map((goal) => {
        if (goal.id !== goalId) return goal;
        const nextDone = !goal.done;
        if (nextDone) onGoalCompleted(goal.title);
        return {
          ...goal,
          done: nextDone,
          progress: nextDone ? 100 : goal.progress === 100 ? 75 : goal.progress,
          completedAt: nextDone ? Date.now() : undefined,
        };
      });
      const next = { ...prev, goals: nextGoals };
      saveGoalsState(next);
      return next;
    });
  };

  return (
    <div className="space-y-7">
      {/* Cyber HUD Header */}
      <ObsidianPanel padding="lg" className="space-y-5 border-amber-500/30">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-2 font-mono text-xs text-flame-700 dark:text-[#FEF08A] font-semibold">
              <span className="ng-daily-radar-dot" aria-hidden="true" />
              <Activity size={14} aria-hidden="true" />
              <span>DAILY HUD · LIVE</span>
              <span className="text-warm-500 dark:text-amber-300/80 tabular-nums">
                {formatLiveClock(now, !motionDisabled)}
              </span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-warm-900 dark:text-white">
              Мониторинг дня
            </h1>
            <p className="text-sm text-warm-600 dark:text-amber-200/75">
              Оперативная сводка по учёбе, практике, заметкам, целям и здоровью за выбранные сутки.
            </p>
          </div>

          {/* Date Switcher */}
          <div className="inline-flex items-center gap-1.5 p-1.5 rounded-2xl border border-warm-300 dark:border-amber-500/25 bg-warm-100/70 dark:bg-[#14110C]/80 self-start lg:self-center">
            <button
              type="button"
              aria-label="Предыдущий день"
              onClick={() => setSelectedDate((prev) => shiftDateKey(prev, -1))}
              className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-amber-500/15 text-warm-800 dark:text-amber-100 cursor-pointer"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <div className="px-3 text-center min-w-[8.5rem]">
              <div className="font-display text-xs font-bold text-warm-900 dark:text-white capitalize">
                {formatRuDateLabel(selectedDate)}
              </div>
              <div className="font-mono text-[10px] text-warm-500 dark:text-amber-200/65 tabular-nums">
                {selectedDate}
              </div>
            </div>
            <button
              type="button"
              aria-label="Следующий день"
              disabled={isToday}
              onClick={() => setSelectedDate((prev) => shiftDateKey(prev, 1))}
              className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-amber-500/15 text-warm-800 dark:text-amber-100 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Mode Switcher */}
        <div
          role="tablist"
          aria-label="Режим отображения Мониторинга дня"
          className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl border border-amber-500/25 bg-warm-100/70 dark:bg-[#14110C]/80 w-fit max-w-full"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'executive'}
            onClick={() => setMode('executive')}
            className={`px-4 py-2 text-xs font-semibold rounded-xl transition-all cursor-pointer inline-flex items-center gap-2 whitespace-nowrap ${
              mode === 'executive'
                ? 'bg-flame-600 text-white shadow-[0_0_20px_-4px_rgba(245,158,11,0.65)] dark:bg-amber-500/20 dark:text-[#FEF08A] dark:ring-1 dark:ring-amber-400/55'
                : 'text-warm-700 dark:text-amber-100/75 hover:bg-warm-200/60 dark:hover:bg-white/[0.06]'
            }`}
          >
            <Gem size={14} aria-hidden="true" />
            <span>Ценное (Executive Briefing)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'detailed'}
            onClick={() => setMode('detailed')}
            className={`px-4 py-2 text-xs font-semibold rounded-xl transition-all cursor-pointer inline-flex items-center gap-2 whitespace-nowrap ${
              mode === 'detailed'
                ? 'bg-flame-600 text-white shadow-[0_0_20px_-4px_rgba(245,158,11,0.65)] dark:bg-amber-500/20 dark:text-[#FEF08A] dark:ring-1 dark:ring-amber-400/55'
                : 'text-warm-700 dark:text-amber-100/75 hover:bg-warm-200/60 dark:hover:bg-white/[0.06]'
            }`}
          >
            <ScrollText size={14} aria-hidden="true" />
            <span>Подробное (Full Cyber-Log)</span>
          </button>
        </div>
      </ObsidianPanel>

      {mode === 'executive' ? (
        <ExecutiveView
          summary={summary}
          currentWeightKg={healthState.passport.currentWeightKg}
          onToggleGoal={toggleGoal}
          onAddWater={onAddWater}
          onSaveQuickNote={onSaveQuickNote}
          onRecordWeight={onRecordWeight}
          onLogSolvedTask={onLogSolvedTask}
          onOpenSection={onOpenSection}
        />
      ) : (
        <DetailedLogView summary={summary} onOpenNote={onOpenNote} />
      )}
    </div>
  );
}
