import { useEffect, useRef, useState } from 'react';
import { Check, Droplets, Dumbbell, Moon, Scale, Sparkles, Sun, X } from 'lucide-react';
import { DAILY_PROTOCOLS } from '../../data/foodCatalog';
import { todayIsoDate } from '../profile/profileStorage';
import { getTodayLog, type HealthState } from '../health/healthStorage';

interface DailyCheckinModalProps {
  open: boolean;
  onClose: () => void;
  healthState: HealthState;
  onUpdateHealthState: (updater: (prev: HealthState) => HealthState) => void;
  onRecordWeight: (weightKg: number) => void;
  onAddWater: (ml: number) => void;
  onCheckinSaved?: (mode: 'morning' | 'evening') => void;
}

export function DailyCheckinModal({
  open,
  onClose,
  healthState,
  onUpdateHealthState,
  onRecordWeight,
  onAddWater,
  onCheckinSaved,
}: DailyCheckinModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dateKey = todayIsoDate();
  const today = getTodayLog(healthState, dateKey);

  const [mode, setMode] = useState<'morning' | 'evening'>(() =>
    new Date().getHours() < 15 ? 'morning' : 'evening',
  );
  const [sleepDraft, setSleepDraft] = useState(() =>
    today.sleepHours > 0 ? String(today.sleepHours) : '7.5',
  );
  const [weightDraft, setWeightDraft] = useState(() =>
    String(healthState.passport.currentWeightKg || ''),
  );
  const [saltyNight, setSaltyNight] = useState<boolean>(today.saltyNight);
  const [workoutDone, setWorkoutDone] = useState<boolean>(today.workoutDone);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      const current = getTodayLog(healthState, todayIsoDate());
      setMode(new Date().getHours() < 15 ? 'morning' : 'evening');
      setSleepDraft(current.sleepHours > 0 ? String(current.sleepHours) : '7.5');
      setWeightDraft(String(healthState.passport.currentWeightKg || ''));
      setSaltyNight(current.saltyNight);
      setWorkoutDone(current.workoutDone);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, healthState]);

  const protocol = DAILY_PROTOCOLS.find((p) => p.id === mode);
  const doneList = mode === 'morning' ? today.morningStepsDone : today.eveningStepsDone;

  const toggleStep = (stepId: string) => {
    onUpdateHealthState((prev) => {
      const cur = getTodayLog(prev, dateKey);
      const list = mode === 'morning' ? cur.morningStepsDone : cur.eveningStepsDone;
      const nextList = list.includes(stepId)
        ? list.filter((id) => id !== stepId)
        : [...list, stepId];
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]:
            mode === 'morning'
              ? { ...cur, morningStepsDone: nextList }
              : { ...cur, eveningStepsDone: nextList },
        },
      };
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSleep = Number(sleepDraft.replace(',', '.'));
    const validSleep = Number.isFinite(parsedSleep) ? Math.max(0, Math.min(18, parsedSleep)) : today.sleepHours;

    onUpdateHealthState((prev) => {
      const cur = getTodayLog(prev, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: {
            ...cur,
            sleepHours: Math.round(validSleep * 10) / 10,
            saltyNight,
            workoutDone,
          },
        },
      };
    });

    const parsedWeight = Number(weightDraft.replace(',', '.'));
    if (
      Number.isFinite(parsedWeight) &&
      parsedWeight >= 30 &&
      parsedWeight <= 250 &&
      Math.abs(parsedWeight - healthState.passport.currentWeightKg) >= 0.05
    ) {
      onRecordWeight(Math.round(parsedWeight * 10) / 10);
    }

    onCheckinSaved?.(mode);
    onClose();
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
      aria-label="Чек-ин за 45 секунд"
      className="m-auto w-[min(94vw,34rem)] rounded-2xl border border-amber-500/35 bg-[#120E09] text-amber-50 shadow-2xl p-0 backdrop:bg-black/70 backdrop:backdrop-blur-xs"
    >
      <form onSubmit={handleSave} className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-300 font-semibold">
              <Sparkles size={13} aria-hidden="true" />
              <span>БЫСТРЫЙ РИТУАЛ · 45 СЕК</span>
            </div>
            <h2 className="font-display text-lg font-bold text-white mt-0.5">
              Чек-ин дня ({dateKey})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть чек-ин"
            className="w-8 h-8 rounded-lg flex items-center justify-center border border-white/10 hover:border-amber-400/45 text-amber-100/75 cursor-pointer"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Mode toggle */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white/[0.04] border border-white/10">
          <button
            type="button"
            onClick={() => setMode('morning')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
              mode === 'morning'
                ? 'bg-amber-500/25 text-[#FEF08A] ring-1 ring-amber-400/50'
                : 'text-amber-100/65 hover:text-amber-50'
            }`}
          >
            <Sun size={14} aria-hidden="true" />
            <span>Утро ({today.morningStepsDone.length}/4)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('evening')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
              mode === 'evening'
                ? 'bg-indigo-500/25 text-indigo-100 ring-1 ring-indigo-400/50'
                : 'text-amber-100/65 hover:text-amber-50'
            }`}
          >
            <Moon size={14} aria-hidden="true" />
            <span>Вечер ({today.eveningStepsDone.length}/4)</span>
          </button>
        </div>

        {/* Core vitals */}
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-xs">
            <span className="inline-flex items-center gap-1.5 text-amber-200/80">
              <Moon size={13} aria-hidden="true" />
              Сон (часы)
            </span>
            <input
              type="number"
              min={0}
              max={18}
              step={0.5}
              value={sleepDraft}
              onChange={(e) => setSleepDraft(e.target.value)}
              className="ng-knowledge-input !bg-black/40 !border-amber-500/25 !text-white font-mono text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs">
            <span className="inline-flex items-center gap-1.5 text-amber-200/80">
              <Scale size={13} aria-hidden="true" />
              Вес (кг)
            </span>
            <input
              type="number"
              min={30}
              max={250}
              step={0.1}
              value={weightDraft}
              onChange={(e) => setWeightDraft(e.target.value)}
              className="ng-knowledge-input !bg-black/40 !border-amber-500/25 !text-white font-mono text-sm"
            />
          </label>
        </div>

        {/* Water quick actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2.5">
          <div className="inline-flex items-center gap-2 text-xs text-sky-100">
            <Droplets size={15} className="text-sky-300" aria-hidden="true" />
            <span className="font-mono font-semibold tabular-nums">
              {today.waterMl} / {healthState.passport.waterTargetMl} мл
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onAddWater(250)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-100 cursor-pointer"
            >
              +250 мл
            </button>
            <button
              type="button"
              onClick={() => onAddWater(500)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-100 cursor-pointer"
            >
              +500 мл
            </button>
          </div>
        </div>

        {/* Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setWorkoutDone((v) => !v)}
            aria-pressed={workoutDone}
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer transition-colors ${
              workoutDone
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
                : 'border-white/10 bg-white/[0.03] text-amber-100/75'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Dumbbell size={14} aria-hidden="true" />
              Тренировка выполнена
            </span>
            <span className="font-mono text-[10px]">{workoutDone ? 'ДА' : 'НЕТ'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSaltyNight((v) => !v)}
            aria-pressed={saltyNight}
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer transition-colors ${
              saltyNight
                ? 'border-rose-400/50 bg-rose-500/20 text-rose-100'
                : 'border-white/10 bg-white/[0.03] text-amber-100/75'
            }`}
          >
            <span>Солёное / отёчный вечер</span>
            <span className="font-mono text-[10px]">{saltyNight ? 'ДА' : 'НЕТ'}</span>
          </button>
        </div>

        {/* Protocol steps */}
        {protocol && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-mono text-amber-200/70">
              {mode === 'morning' ? 'Шаги утреннего протокола' : 'Шаги вечернего протокола'}
            </div>
            <div className="space-y-1.5">
              {protocol.steps.map((step) => {
                const checked = doneList.includes(step.id);
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => toggleStep(step.id)}
                    className={`w-full flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-50'
                        : 'border-white/10 bg-white/[0.02] text-amber-100/80 hover:border-amber-400/35'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border ${
                        checked
                          ? 'bg-emerald-400 border-emerald-300 text-[#0B140E]'
                          : 'border-white/25'
                      }`}
                    >
                      {checked && <Check size={11} strokeWidth={3} aria-hidden="true" />}
                    </span>
                    <span className={checked ? 'line-through opacity-85' : ''}>{step.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/15 text-amber-100/80 hover:bg-white/[0.06] cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="submit"
            className="ng-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
          >
            Сохранить чек-ин
          </button>
        </div>
      </form>
    </dialog>
  );
}
