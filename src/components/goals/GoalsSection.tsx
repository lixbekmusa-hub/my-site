import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, CheckCircle2, Clock, PauseCircle, Plus, X } from 'lucide-react';
import {
  AUTO_METRIC_LABELS,
  GOAL_CATEGORIES,
  PRIORITY_LABELS,
  SCOPE_LABELS,
  computeSmartGoalProgress,
  loadGoalsState,
  saveGoalsState,
  type GoalAutoMetric,
  type GoalCategory,
  type GoalItem,
  type GoalMilestone,
  type GoalPriority,
  type GoalScope,
  type MilestoneStatus,
} from '../../data/initialGoals';
import { summarizePeriod } from '../../services/healthAnalytics';
import { computeWaterStreak, type HealthState } from '../health/healthStorage';
import { todayIsoDate } from '../profile/profileStorage';
import { ObsidianPanel, SegmentedTabs } from '../ui/ObsidianUI';
import { GoalsTable } from './GoalsTable';
import { ImportExportModal } from './ImportExportModal';

type FilterId = 'all' | 'month' | 'year' | 'sprint' | 'done';

const FILTER_LABELS: Array<{ id: FilterId; label: string }> = [
  { id: 'all', label: 'Все цели' },
  { id: 'month', label: 'Этот месяц' },
  { id: 'year', label: 'Цели на год' },
  { id: 'sprint', label: 'Спринты' },
  { id: 'done', label: 'Завершённые' },
];

const MILESTONE_STATUS_META: Record<MilestoneStatus, { label: string; icon: typeof Clock }> = {
  done: { label: 'Завершено', icon: CheckCircle2 },
  in_progress: { label: 'В процессе', icon: Clock },
  paused: { label: 'Отложено', icon: PauseCircle },
};

export function GoalsSection({
  healthState,
  studyDoneCount = 0,
  onGoalCompleted,
}: {
  healthState?: HealthState;
  studyDoneCount?: number;
  onGoalCompleted?: (title: string) => void;
}) {
  const [state, setState] = useState(loadGoalsState);
  const [filter, setFilter] = useState<FilterId>('all');
  const [selectedYear, setSelectedYear] = useState<number>(2027);
  const [ioOpen, setIoOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [sparkId, setSparkId] = useState<string | null>(null);
  const sparkTimerRef = useRef<number>(0);

  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCategory, setNewCategory] = useState<GoalCategory>('Сети');
  const [newPriority, setNewPriority] = useState<GoalPriority>('A');
  const [newScope, setNewScope] = useState<GoalScope>('month');
  const [newAutoMetric, setNewAutoMetric] = useState<GoalAutoMetric | ''>('');
  const [newAutoTarget, setNewAutoTarget] = useState<string>('');
  const [newDeadline, setNewDeadline] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  useEffect(() => {
    saveGoalsState(state);
  }, [state]);

  useEffect(() => () => window.clearTimeout(sparkTimerRef.current), []);

  const availableYears = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years = new Set<number>([currentYear, 2027, currentYear + 1, currentYear + 2]);
    for (const goal of state.goals) {
      const match = /^(\d{4})/.exec(goal.deadline);
      if (match) {
        const y = Number(match[1]);
        if (y >= 2020 && y <= 2100) years.add(y);
      }
    }
    return [...years].sort((a, b) => a - b);
  }, [state.goals]);

  const matchesYear = (goal: GoalItem, year: number) =>
    goal.deadline.startsWith(`${year}-`) || goal.deadline === String(year);

  const filteredGoals = useMemo(() => {
    return state.goals.filter((goal) => {
      if (filter === 'done') return goal.done;
      if (filter === 'month') return goal.scope === 'month' && !goal.done;
      if (filter === 'year') return matchesYear(goal, selectedYear) && !goal.done;
      if (filter === 'sprint') return goal.scope === 'sprint' && !goal.done;
      return true;
    });
  }, [state.goals, filter, selectedYear]);

  const tabItems = useMemo(
    () =>
      FILTER_LABELS.map((item) => ({
        ...item,
        label: item.id === 'year' ? `Цели на ${selectedYear}` : item.label,
        count:
          item.id === 'all'
            ? state.goals.length
            : item.id === 'done'
              ? state.goals.filter((g) => g.done).length
              : item.id === 'year'
                ? state.goals.filter((g) => matchesYear(g, selectedYear) && !g.done).length
                : state.goals.filter((g) => g.scope === item.id && !g.done).length,
      })),
    [state.goals, selectedYear],
  );

  const smartBadges = useMemo(() => {
    const badges: Record<string, { pct: number; label: string }> = {};
    const period7 = healthState ? summarizePeriod(healthState, todayIsoDate(), 7, '7д') : null;
    const oldestWeight = healthState?.weightHistory?.length
      ? healthState.weightHistory[healthState.weightHistory.length - 1].weightKg
      : undefined;
    const ctx = {
      currentWeightKg: healthState?.passport.currentWeightKg,
      startWeightKg: oldestWeight,
      waterStreakDays: healthState ? computeWaterStreak(healthState) : 0,
      cleanDays7d: period7?.cleanDays ?? 0,
      workouts7d: period7?.workouts ?? 0,
      lessonsDoneCount: studyDoneCount,
      latestFaceScore: healthState?.audits?.[0]?.overallScore ?? null,
    };
    for (const goal of state.goals) {
      const res = computeSmartGoalProgress(goal, ctx);
      if (res) badges[goal.id] = res;
    }
    return badges;
  }, [healthState, studyDoneCount, state.goals]);

  const completedCount = state.goals.filter((g) => g.done).length;
  const averageProgress = state.goals.length
    ? Math.round(
        state.goals.reduce((sum, g) => sum + (smartBadges[g.id] ? smartBadges[g.id].pct : g.progress), 0) /
          state.goals.length,
      )
    : 0;

  const fireSparks = (id: string) => {
    window.clearTimeout(sparkTimerRef.current);
    setSparkId(id);
    sparkTimerRef.current = window.setTimeout(() => setSparkId(null), 550);
  };

  const toggleGoalDone = (id: string) => {
    const target = state.goals.find((goal) => goal.id === id);
    if (!target) return;
    const nextDone = !target.done;
    setState((prev) => ({
      ...prev,
      goals: prev.goals.map((goal) => {
        if (goal.id !== id) return goal;
        return {
          ...goal,
          done: nextDone,
          progress: nextDone ? 100 : goal.progress === 100 ? 75 : goal.progress,
          completedAt: nextDone ? Date.now() : undefined,
        };
      }),
    }));
    if (nextDone) {
      fireSparks(id);
      onGoalCompleted?.(target.title);
    }
  };

  const updateGoal = (id: string, patch: Partial<GoalItem>) => {
    const target = state.goals.find((goal) => goal.id === id);
    const updatedTarget = target ? { ...target, ...patch } : null;
    const becameDone = Boolean(target && updatedTarget && updatedTarget.done && !target.done);
    setState((prev) => ({
      ...prev,
      goals: prev.goals.map((goal) => (goal.id === id ? { ...goal, ...patch } : goal)),
    }));
    if (becameDone && updatedTarget) {
      fireSparks(id);
      onGoalCompleted?.(updatedTarget.title);
    }
  };

  const duplicateGoal = (goal: GoalItem) => {
    setState((prev) => ({
      ...prev,
      goals: [
        {
          ...goal,
          id: crypto.randomUUID(),
          title: `${goal.title} (копия)`.slice(0, 140),
          done: false,
          progress: goal.done ? 0 : goal.progress,
          createdAt: Date.now(),
          completedAt: undefined,
        },
        ...prev.goals,
      ],
    }));
  };

  const deleteGoal = (id: string) => {
    setState((prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== id),
    }));
  };

  const createGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const parsedTarget = Number(newAutoTarget.replace(',', '.'));
    const hasSmart = Boolean(newAutoMetric && Number.isFinite(parsedTarget) && parsedTarget > 0);
    const item: GoalItem = {
      id: crypto.randomUUID(),
      title: title.slice(0, 140),
      description: newDesc.trim().slice(0, 400),
      category: newCategory,
      deadline: newDeadline,
      priority: newPriority,
      progress: 0,
      done: false,
      scope: newScope,
      createdAt: Date.now(),
      ...(hasSmart ? { autoMetric: newAutoMetric as GoalAutoMetric, autoTarget: parsedTarget } : {}),
    };
    setState((prev) => ({ ...prev, goals: [item, ...prev.goals] }));
    setNewTitle('');
    setNewDesc('');
    setNewAutoMetric('');
    setNewAutoTarget('');
    setNewOpen(false);
  };

  const cycleMilestoneStatus = (ms: GoalMilestone) => {
    const order: MilestoneStatus[] = ['paused', 'in_progress', 'done'];
    const nextStatus = order[(order.indexOf(ms.status) + 1) % order.length];
    const nextDone = nextStatus === 'done' ? ms.subtasksTotal : nextStatus === 'paused' ? 0 : Math.max(1, ms.subtasksDone);
    setState((prev) => ({
      ...prev,
      milestones: prev.milestones.map((item) =>
        item.id === ms.id ? { ...item, status: nextStatus, subtasksDone: nextDone } : item,
      ),
    }));
  };

  const bumpMilestoneSubtask = (ms: GoalMilestone) => {
    setState((prev) => ({
      ...prev,
      milestones: prev.milestones.map((item) => {
        if (item.id !== ms.id) return item;
        const nextDone = item.subtasksDone >= item.subtasksTotal ? 0 : item.subtasksDone + 1;
        return {
          ...item,
          subtasksDone: nextDone,
          status: nextDone === item.subtasksTotal ? 'done' : nextDone === 0 ? 'paused' : 'in_progress',
        };
      }),
    }));
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-extrabold text-warm-900 dark:text-white">
            График и Цели
          </h1>
          <p className="text-sm text-warm-600 dark:text-amber-200/75 tabular-nums">
            Выполнено: {completedCount} из {state.goals.length} · средний прогресс: {averageProgress}%
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIoOpen(true)}
            className="ng-knowledge-button px-3.5 py-2 whitespace-nowrap"
          >
            <ArrowDownUp size={15} aria-hidden="true" />
            <span>Импорт / Экспорт</span>
          </button>
          <button
            type="button"
            onClick={() => setNewOpen((v) => !v)}
            className="ng-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {newOpen ? <X size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
            <span>{newOpen ? 'Скрыть форму' : 'Новая цель'}</span>
          </button>
        </div>
      </header>

      {/* Inline New Goal Form */}
      {newOpen && (
        <ObsidianPanel padding="md">
          <form onSubmit={createGoal} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <label className="grid gap-1 text-xs sm:col-span-2">
              <span className="text-warm-700 dark:text-amber-200/80">Название цели</span>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Например: Настроить WireGuard VPN на VPS"
                className="ng-knowledge-input text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-700 dark:text-amber-200/80">Категория</span>
              <select value={newCategory} onChange={(e) => setNewCategory(e.target.value as GoalCategory)} className="ng-knowledge-input text-sm">
                {GOAL_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-700 dark:text-amber-200/80">Горизонт</span>
              <select value={newScope} onChange={(e) => setNewScope(e.target.value as GoalScope)} className="ng-knowledge-input text-sm">
                {(['month', 'year', 'sprint'] as const).map((s) => <option key={s} value={s}>{SCOPE_LABELS[s]}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-700 dark:text-amber-200/80">Приоритет</span>
              <select value={newPriority} onChange={(e) => setNewPriority(e.target.value as GoalPriority)} className="ng-knowledge-input text-sm">
                {(['S', 'A', 'B'] as const).map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-700 dark:text-amber-200/80">Дедлайн</span>
              <input type="date" value={newDeadline} onChange={(e) => setNewDeadline(e.target.value)} className="ng-knowledge-input text-sm font-mono" />
            </label>
            <label className="grid gap-1 text-xs sm:col-span-2 lg:col-span-2">
              <span className="text-warm-700 dark:text-amber-200/80">Описание (необязательно)</span>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Критерий успеха или заметки по этапам"
                className="ng-knowledge-input text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs sm:col-span-1 lg:col-span-2">
              <span className="text-warm-700 dark:text-amber-200/80">Авто-связь с данными</span>
              <select
                value={newAutoMetric}
                onChange={(e) => setNewAutoMetric(e.target.value as GoalAutoMetric | '')}
                className="ng-knowledge-input text-sm"
              >
                <option value="">Вручную</option>
                {(Object.keys(AUTO_METRIC_LABELS) as GoalAutoMetric[]).map((m) => (
                  <option key={m} value={m}>{AUTO_METRIC_LABELS[m]}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-700 dark:text-amber-200/80">Целевое число</span>
              <input
                type="number"
                step="any"
                min={0}
                disabled={!newAutoMetric}
                value={newAutoTarget}
                onChange={(e) => setNewAutoTarget(e.target.value)}
                placeholder="Напр. 74"
                className="ng-knowledge-input text-sm font-mono disabled:opacity-45"
              />
            </label>
            <button type="submit" className="ng-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold cursor-pointer h-[2.45rem]">
              <Plus size={15} aria-hidden="true" />
              <span>Добавить</span>
            </button>
          </form>
        </ObsidianPanel>
      )}

      {/* Horizontal Milestone Roadmap */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold text-warm-900 dark:text-amber-100">
              Дорожная карта этапов
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
              Нажмите на статус для смены состояния или на счётчик подзадач для продвижения этапа.
            </p>
          </div>
        </div>

        <div className="ng-roadmap-track overflow-x-auto pb-2">
          <div className="relative grid grid-cols-1 md:grid-cols-4 gap-4 min-w-0 md:min-w-[680px]">
            <div className="ng-roadmap-line hidden md:block" aria-hidden="true">
              <span className="ng-roadmap-pulse" />
            </div>
            {state.milestones.map((ms, idx) => {
              const meta = MILESTONE_STATUS_META[ms.status];
              const Icon = meta.icon;
              const pct = ms.subtasksTotal > 0 ? Math.round((ms.subtasksDone / ms.subtasksTotal) * 100) : 0;
              return (
                <ObsidianPanel
                  key={ms.id}
                  padding="sm"
                  className={`relative z-10 flex flex-col justify-between gap-3 ${
                    ms.status === 'done'
                      ? 'border-emerald-500/45'
                      : ms.status === 'in_progress'
                        ? 'border-amber-500/45'
                        : ''
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-flame-700 dark:text-amber-300 font-semibold tabular-nums">
                        0{idx + 1} · {ms.deadline}
                      </span>
                    </div>
                    <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-50">
                      {ms.title}
                    </h3>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => cycleMilestoneStatus(ms)}
                        className="inline-flex items-center gap-1 font-medium text-warm-700 dark:text-amber-200 hover:text-flame-700 dark:hover:text-amber-300 cursor-pointer"
                      >
                        <Icon size={13} aria-hidden="true" />
                        <span>{meta.label}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => bumpMilestoneSubtask(ms)}
                        className="font-mono text-[11px] font-semibold text-flame-700 dark:text-amber-300 hover:underline tabular-nums cursor-pointer"
                        title="Отметить ещё одну подзадачу"
                      >
                        {ms.subtasksDone} / {ms.subtasksTotal} ({pct}%)
                      </button>
                    </div>
                    <div className="h-2 rounded-full bg-warm-200 dark:bg-white/[0.08] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          ms.status === 'done'
                            ? 'bg-emerald-500'
                            : 'bg-gradient-to-r from-flame-500 to-flame-300 dark:from-amber-600 dark:to-[#FEF08A]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </ObsidianPanel>
              );
            })}
          </div>
        </div>
      </section>

      {/* Filter Tabs + Year Picker + Interactive Target Matrix */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs
            items={tabItems}
            activeId={filter}
            onChange={setFilter}
            ariaLabel="Фильтр целей"
          />
          <label className="inline-flex items-center gap-2 text-xs text-warm-600 dark:text-amber-200/80">
            <span className="whitespace-nowrap">Год:</span>
            <select
              aria-label="Выбрать год для фильтра целей"
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(Number(e.target.value));
                setFilter('year');
              }}
              className="ng-knowledge-input !w-auto !py-1.5 !px-2.5 font-mono text-xs tabular-nums"
            >
              {availableYears.map((year) => (
                <option key={year} value={year}>{year}</option>
              ))}
            </select>
          </label>
        </div>
        <GoalsTable
          goals={filteredGoals}
          smartBadges={smartBadges}
          sparkId={sparkId}
          onToggleDone={toggleGoalDone}
          onUpdate={updateGoal}
          onDuplicate={duplicateGoal}
          onDelete={deleteGoal}
        />
      </section>

      <ImportExportModal
        open={ioOpen}
        onClose={() => setIoOpen(false)}
        goals={state.goals}
        milestones={state.milestones}
        onImportGoals={(items) => {
          setState((prev) => ({
            ...prev,
            goals: [...items, ...prev.goals],
          }));
        }}
      />
    </div>
  );
}
