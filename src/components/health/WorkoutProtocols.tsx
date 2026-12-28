import { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  Dumbbell,
  FilePlus2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Square,
  Sun,
  Timer,
} from 'lucide-react';
import {
  DAILY_PROTOCOLS,
  FACE_TECHNIQUES,
  WORKOUT_SPLITS,
  type WorkoutSplit,
} from '../../data/foodCatalog';
import { todayIsoDate } from '../profile/profileStorage';
import { ObsidianPanel } from '../ui/ObsidianUI';
import { getTodayLog, type HealthState } from './healthStorage';

interface WorkoutProtocolsProps {
  state: HealthState;
  onUpdateState: (updater: (prev: HealthState) => HealthState) => void;
  onLogHealthAction?: (label: string) => void;
  onSaveProtocolNote?: (markdown: string) => Promise<void>;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 660;
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
    window.setTimeout(() => void ctx.close(), 600);
  } catch {
    // Ignore autoplay / audio restrictions cleanly.
  }
}

export function WorkoutProtocols({
  state,
  onUpdateState,
  onLogHealthAction,
  onSaveProtocolNote,
}: WorkoutProtocolsProps) {
  const dateKey = todayIsoDate();
  const today = getTodayLog(state, dateKey);

  const [splitId, setSplitId] = useState<WorkoutSplit['id']>('fullbody');
  const [restSeconds, setRestSeconds] = useState<number>(0);
  const [restRunning, setRestRunning] = useState(false);
  const [restPreset, setRestPreset] = useState<number>(90);
  const [noteStatus, setNoteStatus] = useState('');
  const [sleepDraft, setSleepDraft] = useState(String(today.sleepHours || 7.5));
  const timerRef = useRef<number>(0);

  useEffect(() => {
    if (!restRunning) return;
    timerRef.current = window.setInterval(() => {
      setRestSeconds((prev) => {
        if (prev <= 1) {
          setRestRunning(false);
          playBeep();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timerRef.current);
  }, [restRunning]);

  const startRest = (seconds: number) => {
    setRestPreset(seconds);
    setRestSeconds(seconds);
    setRestRunning(true);
  };

  const mutateToday = (updater: (cur: ReturnType<typeof getTodayLog>) => ReturnType<typeof getTodayLog>) => {
    onUpdateState((prev) => {
      const cur = getTodayLog(prev, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: updater(cur),
        },
      };
    });
  };

  const toggleProtocolStep = (period: 'morning' | 'evening', stepId: string, stepTitle: string) => {
    mutateToday((cur) => {
      const list = period === 'morning' ? cur.morningStepsDone : cur.eveningStepsDone;
      const adding = !list.includes(stepId);
      const next = adding ? [...list, stepId] : list.filter((id) => id !== stepId);
      if (adding) onLogHealthAction?.(`Протокол: ${stepTitle}`);
      return period === 'morning'
        ? { ...cur, morningStepsDone: next }
        : { ...cur, eveningStepsDone: next };
    });
  };

  const toggleWorkoutDone = () => {
    mutateToday((cur) => {
      const next = !cur.workoutDone;
      if (next) onLogHealthAction?.('Тренировка выполнена');
      return { ...cur, workoutDone: next };
    });
  };

  const saveSleep = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number.parseFloat(sleepDraft.replace(',', '.'));
    if (!Number.isFinite(val) || val < 1 || val > 16) return;
    mutateToday((cur) => ({ ...cur, sleepHours: Math.round(val * 10) / 10 }));
    onLogHealthAction?.(`Сон: ${val} ч`);
  };

  const updateExerciseWeight = (exerciseId: string, weight: number) => {
    onUpdateState((prev) => ({
      ...prev,
      exerciseWeights: {
        ...prev.exerciseWeights,
        [exerciseId]: Math.max(0, Math.min(400, weight)),
      },
    }));
  };

  const activeSplit = WORKOUT_SPLITS.find((s) => s.id === splitId) ?? WORKOUT_SPLITS[0];

  const saveSplitToNotes = async () => {
    if (!onSaveProtocolNote) return;
    setNoteStatus('');
    const lines = [
      `# Протокол тренировок: ${activeSplit.label}`,
      '',
      activeSplit.subtitle,
      '',
      '## Упражнения',
      ...activeSplit.exercises.map((ex) => {
        const w = state.exerciseWeights[ex.id] ?? ex.defaultWeightKg;
        return `- **${ex.name}** — ${ex.sets}, рабочий вес: ${w} кг, отдых: ${ex.restSec} сек (${ex.focus})`;
      }),
      '',
      '## Ежедневные протоколы',
      ...DAILY_PROTOCOLS.map((p) => `### ${p.title}\n${p.steps.map((s) => `- [ ] ${s.title}`).join('\n')}`),
      '',
      'Теги: #health #training #protocol',
    ];
    try {
      await onSaveProtocolNote(lines.join('\n'));
      setNoteStatus('Схема сохранена в Заметки → Здоровье/Протоколы.');
    } catch {
      setNoteStatus('Не удалось сохранить заметку.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Morning & Evening Protocols */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {DAILY_PROTOCOLS.map((protocol) => {
          const doneList = protocol.id === 'morning' ? today.morningStepsDone : today.eveningStepsDone;
          const Icon = protocol.id === 'morning' ? Sun : Moon;
          const pct = Math.round((doneList.length / protocol.steps.length) * 100);
          return (
            <ObsidianPanel key={protocol.id} padding="md" className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <h2 className="font-display text-base sm:text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
                    <Icon size={18} className={protocol.id === 'morning' ? 'text-amber-400' : 'text-emerald-400'} aria-hidden="true" />
                    {protocol.title}
                  </h2>
                  <p className="text-xs text-warm-600 dark:text-amber-200/70">
                    {protocol.subtitle}
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                  {protocol.totalMinutes} мин · {pct}%
                </span>
              </div>

              <div className="h-1.5 rounded-full bg-warm-200 dark:bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>

              <ul className="space-y-2">
                {protocol.steps.map((step) => {
                  const checked = doneList.includes(step.id);
                  return (
                    <li
                      key={step.id}
                      className={`rounded-xl border p-3 transition-colors ${
                        checked
                          ? 'border-emerald-500/40 bg-emerald-500/10'
                          : 'border-warm-200 dark:border-white/10 bg-warm-100/40 dark:bg-[#14110C]/60'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => toggleProtocolStep(protocol.id, step.id, step.title)}
                          className="mt-0.5 cursor-pointer shrink-0"
                          aria-label={checked ? `Снять отметку «${step.title}»` : `Выполнено «${step.title}»`}
                        >
                          {checked ? (
                            <CheckSquare size={18} className="text-emerald-500" aria-hidden="true" />
                          ) : (
                            <Square size={18} className="text-warm-500 dark:text-amber-200/60" aria-hidden="true" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className={`text-sm font-semibold ${checked ? 'line-through opacity-75' : 'text-warm-900 dark:text-amber-50'}`}>
                            {step.title}
                          </div>
                          <div className="text-xs text-warm-600 dark:text-amber-200/70">
                            {step.detail}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => startRest(step.durationSec)}
                          className="font-mono text-[11px] px-2 py-1 rounded-lg border border-warm-300 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 cursor-pointer shrink-0"
                          title="Запустить таймер шага"
                        >
                          {formatClock(step.durationSec)}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </ObsidianPanel>
          );
        })}
      </div>

      {/* Rest Timer + Sleep Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <ObsidianPanel padding="md" className="lg:col-span-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-emerald-500/30">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <Timer className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              Таймер отдыха и протокола
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              По завершении звучит мягкий сигнал.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="font-mono text-3xl font-extrabold text-emerald-600 dark:text-emerald-300 tabular-nums min-w-[5.5rem]">
              {formatClock(restSeconds || restPreset)}
            </div>
            <div className="flex items-center gap-1.5">
              {[60, 90, 120].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => startRest(sec)}
                  className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-warm-300 dark:border-emerald-500/30 text-warm-800 dark:text-emerald-200 cursor-pointer"
                >
                  {sec}с
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  if (restSeconds === 0) setRestSeconds(restPreset);
                  setRestRunning((v) => !v);
                }}
                aria-label={restRunning ? 'Пауза' : 'Старт'}
                className="ng-bio-btn p-2 cursor-pointer"
              >
                {restRunning ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRestRunning(false);
                  setRestSeconds(0);
                }}
                aria-label="Сбросить таймер"
                className="ng-knowledge-button p-2"
              >
                <RotateCcw size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        </ObsidianPanel>

        <ObsidianPanel padding="md" className="lg:col-span-4 space-y-2.5">
          <div className="font-display text-sm font-bold text-warm-900 dark:text-white inline-flex items-center gap-1.5">
            <Moon size={16} className="text-emerald-400" aria-hidden="true" />
            Сон за прошлую ночь
          </div>
          <form onSubmit={saveSleep} className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={16}
              step={0.5}
              value={sleepDraft}
              onChange={(e) => setSleepDraft(e.target.value)}
              className="ng-knowledge-input !w-24 text-sm font-mono"
              aria-label="Часов сна"
            />
            <span className="text-xs text-warm-600 dark:text-amber-200/70">ч.</span>
            <button type="submit" className="ng-bio-btn px-3 py-2 text-xs font-semibold cursor-pointer ml-auto">
              Записать
            </button>
          </form>
          {today.sleepHours > 0 && (
            <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
              Записано сегодня: {today.sleepHours} ч
            </div>
          )}
        </ObsidianPanel>
      </div>

      {/* Strength Splits */}
      <ObsidianPanel padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <Dumbbell className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              Силовые сплиты и рабочие веса
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              {activeSplit.subtitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleWorkoutDone}
              className={`px-3.5 py-2 text-xs font-semibold rounded-xl border cursor-pointer transition-colors ${
                today.workoutDone
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-800 dark:text-emerald-200'
                  : 'border-warm-300 dark:border-white/15 text-warm-700 dark:text-amber-100'
              }`}
            >
              {today.workoutDone ? 'Тренировка закрыта сегодня' : 'Отметить тренировку'}
            </button>
            {onSaveProtocolNote && (
              <button
                type="button"
                onClick={() => void saveSplitToNotes()}
                className="ng-knowledge-button px-3 py-2 text-xs"
              >
                <FilePlus2 size={14} aria-hidden="true" />
                В Заметки
              </button>
            )}
          </div>
        </div>
        {noteStatus && (
          <p className="text-xs text-emerald-700 dark:text-emerald-300" role="status">
            {noteStatus}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {WORKOUT_SPLITS.map((split) => (
            <button
              key={split.id}
              type="button"
              onClick={() => setSplitId(split.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer ${
                split.id === splitId
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-800 dark:text-emerald-200'
                  : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-200/75'
              }`}
            >
              {split.label}
            </button>
          ))}
        </div>

        <div className="divide-y divide-warm-200/70 dark:divide-white/[0.06]">
          {activeSplit.exercises.map((ex) => {
            const weight = state.exerciseWeights[ex.id] ?? ex.defaultWeightKg;
            return (
              <div
                key={ex.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-display text-sm font-bold text-warm-900 dark:text-amber-50">
                    {ex.name}
                  </div>
                  <div className="text-warm-600 dark:text-amber-200/70">
                    {ex.sets} · акцент: {ex.focus}
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <label className="inline-flex items-center gap-1.5">
                    <span className="text-warm-500 dark:text-amber-200/65">Вес:</span>
                    <input
                      type="number"
                      min={0}
                      max={400}
                      step={2.5}
                      value={weight}
                      onChange={(e) => updateExerciseWeight(ex.id, Number(e.target.value) || 0)}
                      className="ng-knowledge-input !w-20 !py-1 !px-2 text-xs font-mono"
                      aria-label={`Рабочий вес для ${ex.name}`}
                    />
                    <span className="text-warm-500">кг</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => startRest(ex.restSec)}
                    className="ng-bio-btn px-2.5 py-1.5 text-[11px] font-mono cursor-pointer"
                  >
                    Отдых {ex.restSec}с
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </ObsidianPanel>

      {/* Mewing & Chin Tuck Guides */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {FACE_TECHNIQUES.map((tech) => (
          <ObsidianPanel key={tech.id} padding="md" className="space-y-2.5 border-emerald-500/20">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-warm-900 dark:text-white">
                {tech.title}
              </h3>
              <button
                type="button"
                onClick={() => startRest(tech.holdSec)}
                className="font-mono text-[11px] px-2.5 py-1 rounded-lg border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 cursor-pointer shrink-0"
              >
                Таймер {tech.holdSec}с
              </button>
            </div>
            <p className="text-xs text-warm-800 dark:text-amber-100/90 leading-relaxed">
              {tech.cue}
            </p>
            <p className="text-xs text-rose-700 dark:text-rose-300/90 leading-relaxed">
              <strong>Избегай:</strong> {tech.avoid}
            </p>
          </ObsidianPanel>
        ))}
      </div>
    </div>
  );
}
