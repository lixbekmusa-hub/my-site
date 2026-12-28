import { useState } from 'react';
import { Check, Droplets, NotebookPen, Scale, Zap } from 'lucide-react';
import { ObsidianPanel } from '../ui/ObsidianUI';

interface QuickActionDockProps {
  currentWeightKg: number;
  onAddWater: (ml: number) => void;
  onSaveQuickNote: (text: string) => Promise<void>;
  onRecordWeight: (weightKg: number) => void;
  onLogSolvedTask: (title: string) => void;
}

type DockMode = 'none' | 'note' | 'weight' | 'task';

export function QuickActionDock({
  currentWeightKg,
  onAddWater,
  onSaveQuickNote,
  onRecordWeight,
  onLogSolvedTask,
}: QuickActionDockProps) {
  const [mode, setMode] = useState<DockMode>('none');
  const [noteText, setNoteText] = useState('');
  const [weightText, setWeightText] = useState(String(currentWeightKg));
  const [taskText, setTaskText] = useState('');
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);

  const flash = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(''), 2600);
  };

  const submitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = noteText.trim();
    if (!clean || saving) return;
    setSaving(true);
    try {
      await onSaveQuickNote(clean);
      setNoteText('');
      setMode('none');
      flash('Мысль сохранена в Заметки (+25 EXP)');
    } catch {
      flash('Не удалось сохранить заметку');
    } finally {
      setSaving(false);
    }
  };

  const submitWeight = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number.parseFloat(weightText.replace(',', '.'));
    if (!Number.isFinite(val) || val < 30 || val > 250) return;
    const rounded = Math.round(val * 10) / 10;
    onRecordWeight(rounded);
    setMode('none');
    flash(`Вес ${rounded} кг записан (+15 EXP)`);
  };

  const submitTask = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = taskText.trim() || 'Решённая практическая задача';
    onLogSolvedTask(clean);
    setTaskText('');
    setMode('none');
    flash('Задача зафиксирована в журнале (+40 EXP)');
  };

  return (
    <ObsidianPanel padding="sm" className="space-y-3 border-amber-500/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-display text-xs font-bold text-warm-800 dark:text-amber-200 tracking-wide">
          Быстрый чекин в 1 клик
        </div>
        {feedback && (
          <span role="status" className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
            <Check size={13} aria-hidden="true" />
            {feedback}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            onAddWater(250);
            flash('+250 мл воды добавлено (+10 EXP)');
          }}
          className="ng-bio-btn px-3.5 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
        >
          <Droplets size={14} aria-hidden="true" />
          +250 мл воды
        </button>

        <button
          type="button"
          onClick={() => setMode((m) => (m === 'note' ? 'none' : 'note'))}
          aria-pressed={mode === 'note'}
          className={`px-3.5 py-2 text-xs font-semibold rounded-xl border cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
            mode === 'note'
              ? 'border-amber-400 bg-amber-500/20 text-flame-700 dark:text-[#FEF08A]'
              : 'border-warm-300 dark:border-amber-500/25 text-warm-800 dark:text-amber-100 hover:border-amber-400/60'
          }`}
        >
          <NotebookPen size={14} aria-hidden="true" />
          Быстрая мысль в Заметки
        </button>

        <button
          type="button"
          onClick={() => {
            setWeightText(String(currentWeightKg));
            setMode((m) => (m === 'weight' ? 'none' : 'weight'));
          }}
          aria-pressed={mode === 'weight'}
          className={`px-3.5 py-2 text-xs font-semibold rounded-xl border cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
            mode === 'weight'
              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200'
              : 'border-warm-300 dark:border-amber-500/25 text-warm-800 dark:text-amber-100 hover:border-emerald-400/60'
          }`}
        >
          <Scale size={14} aria-hidden="true" />
          Замерить вес
        </button>

        <button
          type="button"
          onClick={() => setMode((m) => (m === 'task' ? 'none' : 'task'))}
          aria-pressed={mode === 'task'}
          className={`px-3.5 py-2 text-xs font-semibold rounded-xl border cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
            mode === 'task'
              ? 'border-amber-400 bg-amber-500/20 text-flame-700 dark:text-[#FEF08A]'
              : 'border-warm-300 dark:border-amber-500/25 text-warm-800 dark:text-amber-100 hover:border-amber-400/60'
          }`}
        >
          <Zap size={14} aria-hidden="true" />
          +1 решённая задача
        </button>
      </div>

      {mode === 'note' && (
        <form onSubmit={(e) => void submitNote(e)} className="flex flex-col sm:flex-row gap-2 pt-1">
          <input
            type="text"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Короткая мысль, инсайт или идея (сохранится в базу знаний)…"
            className="ng-knowledge-input text-xs flex-1"
            autoFocus
          />
          <button
            type="submit"
            disabled={saving || !noteText.trim()}
            className="ng-primary px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            {saving ? 'Сохранение…' : 'Сохранить'}
          </button>
        </form>
      )}

      {mode === 'weight' && (
        <form onSubmit={submitWeight} className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="number"
            step={0.1}
            min={30}
            max={250}
            value={weightText}
            onChange={(e) => setWeightText(e.target.value)}
            className="ng-knowledge-input !w-28 text-sm font-mono"
            aria-label="Вес в килограммах"
            autoFocus
          />
          <span className="text-xs text-warm-600 dark:text-amber-200/70">кг</span>
          <button type="submit" className="ng-bio-btn px-4 py-2 text-xs font-semibold cursor-pointer">
            Записать
          </button>
        </form>
      )}

      {mode === 'task' && (
        <form onSubmit={submitTask} className="flex flex-col sm:flex-row gap-2 pt-1">
          <input
            type="text"
            value={taskText}
            onChange={(e) => setTaskText(e.target.value)}
            placeholder="Например: Настроил ACL на маршрутизаторе или разобрал NAT"
            className="ng-knowledge-input text-xs flex-1"
            autoFocus
          />
          <button type="submit" className="ng-primary px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap">
            Добавить +40 EXP
          </button>
        </form>
      )}
    </ObsidianPanel>
  );
}
