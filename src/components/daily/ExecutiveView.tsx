import { useRef, useState } from 'react';
import {
  Brain,
  Check,
  Droplets,
  NotebookPen,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import type { DailySummary } from '../../types/daily';
import { CircularProgressRing, ObsidianPanel } from '../ui/ObsidianUI';
import { QuickActionDock } from './QuickActionDock';

interface ExecutiveViewProps {
  summary: DailySummary;
  currentWeightKg: number;
  onToggleGoal: (goalId: string) => void;
  onAddWater: (ml: number) => void;
  onSaveQuickNote: (text: string) => Promise<void>;
  onRecordWeight: (weightKg: number) => void;
  onLogSolvedTask: (title: string) => void;
  onOpenSection: (section: 'study' | 'health' | 'notes' | 'goals') => void;
}

export function ExecutiveView({
  summary,
  currentWeightKg,
  onToggleGoal,
  onAddWater,
  onSaveQuickNote,
  onRecordWeight,
  onLogSolvedTask,
  onOpenSection,
}: ExecutiveViewProps) {
  const [sparkGoalId, setSparkGoalId] = useState<string | null>(null);
  const timerRef = useRef<number>(0);

  const triggerToggleGoal = (id: string, currentlyDone: boolean) => {
    if (!currentlyDone) {
      window.clearTimeout(timerRef.current);
      setSparkGoalId(id);
      timerRef.current = window.setTimeout(() => setSparkGoalId(null), 550);
    }
    onToggleGoal(id);
  };

  const waterPct = Math.min(100, Math.round((summary.waterMl / Math.max(1, summary.waterTargetMl)) * 100));
  const kcalPct = Math.min(100, Math.round((summary.kcal / Math.max(1, summary.targetKcal)) * 100));
  const morningOk = summary.morningStepsDone >= 4;
  const eveningOk = summary.eveningStepsDone >= 4;

  return (
    <div className="space-y-6">
      {/* Daily Rank & Verdict Hero */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <ObsidianPanel
          padding="lg"
          className="lg:col-span-7 flex flex-col sm:flex-row sm:items-center gap-6 relative overflow-hidden border-amber-500/35"
        >
          <div className="relative shrink-0 self-start sm:self-center">
            <div
              className="ng-daily-rank-orb"
              style={{ borderColor: summary.rank.accent, boxShadow: `0 0 32px -6px ${summary.rank.accent}88` }}
            >
              <span
                className="font-display text-5xl font-black leading-none"
                style={{ color: summary.rank.accent }}
              >
                {summary.rank.letter}
              </span>
              <span className="font-mono text-[10px] font-bold text-amber-100/80 mt-1 tabular-nums">
                {summary.rank.score}% КПД
              </span>
            </div>
          </div>

          <div className="space-y-2 min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-flame-700 dark:text-[#FEF08A]">
              <Sparkles size={14} aria-hidden="true" />
              <span>+{summary.xpToday} EXP за день</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-warm-900 dark:text-white leading-tight">
              {summary.rank.title}
            </h2>
            <p className="text-sm text-warm-600 dark:text-amber-200/80 leading-relaxed">
              {summary.rank.subtitle}
            </p>
            <div className="pt-1">
              <div className="ng-exp-bar" role="progressbar" aria-valuenow={summary.rank.score} aria-valuemin={0} aria-valuemax={100} aria-label="Эффективность дня">
                <div className="ng-exp-bar-fill" style={{ width: `${Math.max(summary.rank.score > 0 ? 4 : 0, summary.rank.score)}%` }} />
              </div>
            </div>
          </div>
        </ObsidianPanel>

        {/* Top-3 Focus Goals */}
        <ObsidianPanel padding="md" className="lg:col-span-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <Target size={17} className="text-amber-400" aria-hidden="true" />
              Фокус дня (Top-3)
            </h3>
            <button
              type="button"
              onClick={() => onOpenSection('goals')}
              className="text-xs font-semibold text-flame-700 dark:text-amber-300 hover:underline cursor-pointer"
            >
              Все цели
            </button>
          </div>

          {summary.focusGoals.length === 0 ? (
            <p className="text-xs text-warm-500 dark:text-amber-200/65">
              Активных целей пока нет. Добавьте первую цель в разделе «График и Цели».
            </p>
          ) : (
            <ul className="space-y-2">
              {summary.focusGoals.map((goal) => (
                <li
                  key={goal.id}
                  className={`relative rounded-xl border px-3 py-2.5 flex items-center gap-3 transition-all ${
                    goal.done
                      ? 'border-amber-500/30 bg-amber-500/5'
                      : 'border-warm-200 dark:border-white/10 bg-warm-100/50 dark:bg-[#14110C]/60'
                  }`}
                >
                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => triggerToggleGoal(goal.id, goal.done)}
                      aria-label={goal.done ? `Снять выполнение «${goal.title}»` : `Выполнить «${goal.title}»`}
                      aria-pressed={goal.done}
                      className={`w-6 h-6 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                        goal.done
                          ? 'bg-gradient-to-br from-[#FEF08A] to-amber-500 border-amber-300 text-[#120E0A]'
                          : 'border-warm-400 dark:border-amber-400/50 hover:border-amber-400'
                      }`}
                    >
                      {goal.done && <Check size={14} strokeWidth={3} aria-hidden="true" />}
                    </button>
                    {sparkGoalId === goal.id && <span className="ng-goal-sparks" aria-hidden="true" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={`text-xs font-semibold truncate ${goal.done ? 'line-through text-warm-500 dark:text-amber-200/60' : 'text-warm-900 dark:text-amber-50'}`}>
                      {goal.title}
                    </div>
                    <div className="font-mono text-[10px] text-warm-500 dark:text-amber-200/60 tabular-nums">
                      {goal.priority}-Ранг · {goal.category} · {goal.deadline}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </ObsidianPanel>
      </div>

      {/* 4 Gold Glass Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <ObsidianPanel
          padding="md"
          interactive
          className={`space-y-2.5 cursor-pointer ${summary.lessonsDoneToday > 0 ? 'border-amber-500/30 bg-amber-500/[0.04]' : ''}`}
          onClick={() => onOpenSection('study')}
        >
          <div className="flex items-center justify-between text-xs text-warm-600 dark:text-amber-200/75">
            <span className="font-semibold">Разум</span>
            <Brain size={17} className="text-amber-400" aria-hidden="true" />
          </div>
          <div className="font-display text-3xl font-extrabold text-warm-900 dark:text-[#FEF08A] tabular-nums">
            {summary.lessonsDoneToday}
            <span className="text-sm font-medium text-warm-500 dark:text-amber-200/70 ml-1.5">ур.</span>
          </div>
          <div className="text-xs text-warm-600 dark:text-amber-200/75 tabular-nums">
            Практика/терминал: {summary.practiceEventsToday} соб. · Вопросов: {summary.interviewToday}
          </div>
        </ObsidianPanel>

        <ObsidianPanel
          padding="md"
          interactive
          className={`space-y-2 cursor-pointer ${waterPct >= 100 ? 'border-emerald-500/40 bg-emerald-500/[0.05]' : ''}`}
          onClick={() => onOpenSection('health')}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-semibold text-warm-600 dark:text-emerald-200/80 inline-flex items-center gap-1">
                <Droplets size={14} className="text-emerald-400" aria-hidden="true" />
                Био-баланс
              </div>
              <div className="font-display text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {summary.waterMl}
                <span className="text-xs font-mono text-warm-500 dark:text-emerald-200/65 ml-1">/ {summary.waterTargetMl}</span>
              </div>
              <div className="text-[11px] font-mono text-warm-600 dark:text-amber-200/75 tabular-nums">
                {summary.kcal} / {summary.targetKcal} ккал · Б {summary.protein}г
              </div>
            </div>
            <CircularProgressRing percent={kcalPct} size={62} strokeWidth={5} label="Баланс калорий" />
          </div>
        </ObsidianPanel>

        <ObsidianPanel
          padding="md"
          interactive
          className={`space-y-2.5 cursor-pointer ${morningOk ? 'border-amber-500/30 bg-amber-500/[0.04]' : ''}`}
          onClick={() => onOpenSection('health')}
        >
          <div className="flex items-center justify-between text-xs text-warm-600 dark:text-amber-200/75">
            <span className="font-semibold">Дисциплина</span>
            <Zap size={17} className="text-amber-400" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 text-xs font-mono">
            <div className="flex items-center justify-between gap-2">
              <span className="text-warm-700 dark:text-amber-100/80">Утро</span>
              <span className={morningOk ? 'text-emerald-600 dark:text-emerald-300 font-bold' : 'text-amber-600 dark:text-amber-300'}>
                {morningOk ? '[ВЫПОЛНЕН]' : `[${summary.morningStepsDone}/4]`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-warm-700 dark:text-amber-100/80">Вечер</span>
              <span className={eveningOk ? 'text-emerald-600 dark:text-emerald-300 font-bold' : 'text-warm-500 dark:text-amber-200/65'}>
                {eveningOk ? '[ВЫПОЛНЕН]' : `[${summary.eveningStepsDone}/4]`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-warm-700 dark:text-amber-100/80">Спорт</span>
              <span className={summary.workoutDone ? 'text-emerald-600 dark:text-emerald-300 font-bold' : 'text-warm-500 dark:text-amber-200/65'}>
                {summary.workoutDone ? '[ЗАКРЫТО]' : '[ОЖИДАЕТ]'}
              </span>
            </div>
          </div>
        </ObsidianPanel>

        <ObsidianPanel
          padding="md"
          interactive
          className={`space-y-2.5 cursor-pointer ${summary.notesUpdatedToday.length > 0 ? 'border-amber-500/30 bg-amber-500/[0.04]' : ''}`}
          onClick={() => onOpenSection('notes')}
        >
          <div className="flex items-center justify-between text-xs text-warm-600 dark:text-amber-200/75">
            <span className="font-semibold">Мысли</span>
            <NotebookPen size={17} className="text-amber-400" aria-hidden="true" />
          </div>
          <div className="font-display text-3xl font-extrabold text-warm-900 dark:text-[#FEF08A] tabular-nums">
            {summary.notesUpdatedToday.length}
            <span className="text-sm font-medium text-warm-500 dark:text-amber-200/70 ml-1.5">зам.</span>
          </div>
          <div className="text-xs text-warm-600 dark:text-amber-200/75 tabular-nums">
            Написано слов: {summary.totalWordsToday}
          </div>
        </ObsidianPanel>
      </div>

      {/* Quick Action Dock (only on Today) */}
      {summary.isToday && (
        <QuickActionDock
          currentWeightKg={currentWeightKg}
          onAddWater={onAddWater}
          onSaveQuickNote={onSaveQuickNote}
          onRecordWeight={onRecordWeight}
          onLogSolvedTask={onLogSolvedTask}
        />
      )}
    </div>
  );
}
