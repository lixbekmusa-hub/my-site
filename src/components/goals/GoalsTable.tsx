import { useState } from 'react';
import { Check, Copy, Pencil, Trash2 } from 'lucide-react';
import {
  GOAL_CATEGORIES,
  PRIORITY_LABELS,
  type GoalCategory,
  type GoalItem,
  type GoalPriority,
} from '../../data/initialGoals';

interface GoalsTableProps {
  goals: readonly GoalItem[];
  smartBadges?: Record<string, { pct: number; label: string }>;
  sparkId: string | null;
  onToggleDone: (id: string) => void;
  onUpdate: (id: string, patch: Partial<GoalItem>) => void;
  onDuplicate: (goal: GoalItem) => void;
  onDelete: (id: string) => void;
}

function isDeadlineSoon(deadline: string, done: boolean): boolean {
  if (done || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return false;
  const target = new Date(`${deadline}T23:59:59`).getTime();
  const diffDays = (target - Date.now()) / 86_400_000;
  return diffDays >= -2 && diffDays <= 7;
}

function priorityClass(priority: GoalPriority): string {
  if (priority === 'S') return 'text-flame-700 dark:text-[#FEF08A] font-bold';
  if (priority === 'A') return 'text-amber-700 dark:text-amber-300 font-semibold';
  return 'text-warm-600 dark:text-amber-100/70';
}

export function GoalsTable({
  goals,
  smartBadges,
  sparkId,
  onToggleDone,
  onUpdate,
  onDuplicate,
  onDelete,
}: GoalsTableProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');

  const beginEdit = (goal: GoalItem) => {
    setEditingId(goal.id);
    setTitleDraft(goal.title);
    setDescDraft(goal.description);
  };

  const commitEdit = (id: string) => {
    const cleanTitle = titleDraft.trim();
    if (cleanTitle) {
      onUpdate(id, { title: cleanTitle.slice(0, 140), description: descDraft.trim().slice(0, 400) });
    }
    setEditingId(null);
  };

  if (goals.length === 0) {
    return (
      <div className="rounded-2xl border border-warm-200 dark:border-amber-500/20 bg-warm-100/50 dark:bg-[#18120B]/70 p-8 text-center text-sm text-warm-600 dark:text-amber-200/70">
        В этом фильтре целей пока нет. Создайте новую цель или импортируйте список.
      </div>
    );
  }

  return (
    <>
      {/* Desktop Table */}
      <div className="hidden lg:block overflow-x-auto rounded-2xl border border-warm-200 dark:border-amber-500/20 bg-[color:var(--ng-surface)] shadow-[4px_5px_0_var(--ng-border)]">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-warm-200 dark:border-amber-500/20 text-[11px] font-semibold text-warm-500 dark:text-amber-200/65">
              <th className="py-3 pl-4 pr-2 w-12">Статус</th>
              <th className="py-3 px-3">Цель и описание</th>
              <th className="py-3 px-3 w-36">Категория</th>
              <th className="py-3 px-3 w-36">Дедлайн</th>
              <th className="py-3 px-3 w-40">Приоритет</th>
              <th className="py-3 px-3 w-40">Прогресс</th>
              <th className="py-3 pl-2 pr-4 w-28 text-right">Действия</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-warm-200/70 dark:divide-white/[0.06] text-xs">
            {goals.map((goal) => {
              const soon = isDeadlineSoon(goal.deadline, goal.done);
              const isEditing = editingId === goal.id;
              return (
                <tr
                  key={goal.id}
                  className={`transition-colors hover:bg-warm-100/70 dark:hover:bg-amber-500/[0.04] ${
                    goal.done ? 'opacity-75' : ''
                  }`}
                >
                  <td className="py-3 pl-4 pr-2 align-top">
                    <div className="relative inline-flex">
                      <button
                        type="button"
                        onClick={() => onToggleDone(goal.id)}
                        aria-label={goal.done ? `Снять отметку «${goal.title}»` : `Завершить «${goal.title}»`}
                        aria-pressed={goal.done}
                        className={`w-6 h-6 rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                          goal.done
                            ? 'bg-amber-400 border-amber-500 text-[#1A130C]'
                            : 'border-warm-400 dark:border-amber-500/45 hover:border-amber-400'
                        }`}
                      >
                        {goal.done && <Check size={14} strokeWidth={3} aria-hidden="true" />}
                      </button>
                      {sparkId === goal.id && <span className="ng-goal-sparks" aria-hidden="true" />}
                    </div>
                  </td>
                  <td className="py-3 px-3 align-top min-w-[240px]">
                    {isEditing ? (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={titleDraft}
                          autoFocus
                          onChange={(e) => setTitleDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEdit(goal.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="ng-knowledge-input text-xs py-1.5"
                        />
                        <input
                          type="text"
                          value={descDraft}
                          placeholder="Краткое описание"
                          onChange={(e) => setDescDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEdit(goal.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="ng-knowledge-input text-xs py-1.5"
                        />
                        <div className="flex gap-1.5">
                          <button type="button" onClick={() => commitEdit(goal.id)} className="ng-knowledge-button ng-knowledge-primary !min-h-7 !text-[11px]">
                            Сохранить
                          </button>
                          <button type="button" onClick={() => setEditingId(null)} className="ng-knowledge-button !min-h-7 !text-[11px]">
                            Отмена
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => beginEdit(goal)}
                        className="text-left group w-full cursor-pointer"
                        title="Нажмите, чтобы отредактировать"
                      >
                        <div className={`text-sm font-semibold text-warm-900 dark:text-amber-50 group-hover:text-flame-700 dark:group-hover:text-amber-300 ${goal.done ? 'line-through' : ''}`}>
                          {goal.title}
                        </div>
                        {goal.description && (
                          <div className="mt-0.5 text-xs text-warm-600 dark:text-amber-200/65 leading-relaxed">
                            {goal.description}
                          </div>
                        )}
                        {smartBadges?.[goal.id] && (
                          <div className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            <span>АВТО</span>
                            <span>{smartBadges[goal.id].label}</span>
                            <span>({smartBadges[goal.id].pct}%)</span>
                          </div>
                        )}
                      </button>
                    )}
                  </td>
                  <td className="py-3 px-3 align-top">
                    <select
                      aria-label={`Категория для «${goal.title}»`}
                      value={goal.category}
                      onChange={(e) => onUpdate(goal.id, { category: e.target.value as GoalCategory })}
                      className="ng-knowledge-input !py-1.5 !px-2 text-xs"
                    >
                      {GOAL_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-3 align-top">
                    <input
                      type="date"
                      aria-label={`Дедлайн для «${goal.title}»`}
                      value={/^\d{4}-\d{2}-\d{2}$/.test(goal.deadline) ? goal.deadline : ''}
                      onChange={(e) => onUpdate(goal.id, { deadline: e.target.value || goal.deadline })}
                      className={`ng-knowledge-input !py-1.5 !px-2 font-mono text-[11px] ${soon ? 'ng-deadline-soon' : ''}`}
                    />
                    {soon && (
                      <div className="mt-1 text-[10px] font-semibold text-flame-700 dark:text-amber-300">
                        Скоро срок
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 align-top">
                    <select
                      aria-label={`Приоритет для «${goal.title}»`}
                      value={goal.priority}
                      onChange={(e) => onUpdate(goal.id, { priority: e.target.value as GoalPriority })}
                      className={`ng-knowledge-input !py-1.5 !px-2 text-xs ${priorityClass(goal.priority)}`}
                    >
                      {(['S', 'A', 'B'] as const).map((p) => (
                        <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-3 align-top">
                    <div className="space-y-1">
                      <div className="flex justify-between font-mono text-[11px] tabular-nums text-warm-700 dark:text-amber-200">
                        <span>{Math.round(goal.progress)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        aria-label={`Прогресс для «${goal.title}»`}
                        value={goal.progress}
                        onChange={(e) => {
                          const value = Number(e.target.value);
                          onUpdate(goal.id, {
                            progress: value,
                            done: value === 100,
                            completedAt: value === 100 ? Date.now() : undefined,
                          });
                        }}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  </td>
                  <td className="py-3 pl-2 pr-4 align-top">
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" onClick={() => beginEdit(goal)} aria-label="Редактировать" title="Редактировать" className="ng-knowledge-icon !w-8 !min-h-8">
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => onDuplicate(goal)} aria-label="Скопировать" title="Скопировать" className="ng-knowledge-icon !w-8 !min-h-8">
                        <Copy size={14} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => onDelete(goal.id)} aria-label="Удалить" title="Удалить" className="ng-knowledge-icon !w-8 !min-h-8 hover:!border-rose-400">
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="grid grid-cols-1 gap-3 lg:hidden">
        {goals.map((goal) => {
          const soon = isDeadlineSoon(goal.deadline, goal.done);
          const isEditing = editingId === goal.id;
          return (
            <div
              key={goal.id}
              className={`obsidian-panel rounded-2xl p-4 space-y-3 ${goal.done ? 'opacity-80' : ''}`}
            >
              <div className="flex items-start gap-3">
                <div className="relative shrink-0 mt-0.5">
                  <button
                    type="button"
                    onClick={() => onToggleDone(goal.id)}
                    aria-label={goal.done ? `Снять отметку «${goal.title}»` : `Завершить «${goal.title}»`}
                    aria-pressed={goal.done}
                    className={`w-7 h-7 rounded-md border flex items-center justify-center cursor-pointer ${
                      goal.done
                        ? 'bg-amber-400 border-amber-500 text-[#1A130C]'
                        : 'border-warm-400 dark:border-amber-500/45'
                    }`}
                  >
                    {goal.done && <Check size={15} strokeWidth={3} aria-hidden="true" />}
                  </button>
                  {sparkId === goal.id && <span className="ng-goal-sparks" aria-hidden="true" />}
                </div>
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <div className="space-y-2">
                      <input type="text" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} className="ng-knowledge-input text-sm" />
                      <input type="text" value={descDraft} placeholder="Описание" onChange={(e) => setDescDraft(e.target.value)} className="ng-knowledge-input text-xs" />
                      <div className="flex gap-2">
                        <button type="button" onClick={() => commitEdit(goal.id)} className="ng-knowledge-button ng-knowledge-primary">Сохранить</button>
                        <button type="button" onClick={() => setEditingId(null)} className="ng-knowledge-button">Отмена</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className={`font-display text-sm font-bold text-warm-900 dark:text-amber-50 ${goal.done ? 'line-through' : ''}`}>
                        {goal.title}
                      </div>
                      {goal.description && (
                        <p className="mt-1 text-xs text-warm-600 dark:text-amber-200/70">{goal.description}</p>
                      )}
                      {smartBadges?.[goal.id] && (
                        <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          <span>АВТО</span>
                          <span>{smartBadges[goal.id].label}</span>
                          <span>({smartBadges[goal.id].pct}%)</span>
                        </div>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-warm-600 dark:text-amber-200/70">
                        <span>{goal.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className={priorityClass(goal.priority)}>{goal.priority}-ранг</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-mono ${soon ? 'text-flame-700 dark:text-amber-300 font-semibold' : ''}`}>
                          {goal.deadline}{soon ? ' (скоро)' : ''}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={goal.progress}
                  aria-label={`Прогресс для «${goal.title}»`}
                  onChange={(e) => {
                    const value = Number(e.target.value);
                    onUpdate(goal.id, { progress: value, done: value === 100, completedAt: value === 100 ? Date.now() : undefined });
                  }}
                  className="flex-1 accent-amber-500 cursor-pointer"
                />
                <span className="font-mono text-xs font-semibold tabular-nums text-warm-800 dark:text-amber-200 w-10 text-right">
                  {Math.round(goal.progress)}%
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-warm-200/70 dark:border-white/[0.06]">
                <button type="button" onClick={() => beginEdit(goal)} className="ng-knowledge-button !min-h-8 text-xs">
                  <Pencil size={13} aria-hidden="true" />Изменить
                </button>
                <button type="button" onClick={() => onDuplicate(goal)} aria-label="Скопировать" className="ng-knowledge-icon !w-8 !min-h-8">
                  <Copy size={14} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => onDelete(goal.id)} aria-label="Удалить" className="ng-knowledge-icon !w-8 !min-h-8">
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
