import { useMemo, useState } from 'react';
import { FilePlus2, Plus, Ruler, Scale, TrendingDown } from 'lucide-react';
import { todayIsoDate } from '../profile/profileStorage';
import { ObsidianPanel } from '../ui/ObsidianUI';
import {
  buildWeightTrend,
  computeBmi,
  computeDailyTargets,
  type ActivityLevel,
  type HealthState,
  type PhysiqueGoal,
  type Somatotype,
  type TapeMeasurementEntry,
} from './healthStorage';

interface BodyMetricsProps {
  state: HealthState;
  onUpdateState: (updater: (prev: HealthState) => HealthState) => void;
  onSaveMeasurementNote?: (markdown: string) => Promise<void>;
}

const SOMATOTYPE_LABELS: Record<Somatotype, string> = {
  ectomorph: 'Эктоморф',
  mesomorph: 'Мезоморф',
  endomorph: 'Эндоморф',
};

const GOAL_LABELS: Record<PhysiqueGoal, string> = {
  cut: 'Дефицит (рельеф / сушка)',
  maintain: 'Поддержание формы',
  bulk: 'Профицит (чистый набор)',
};

const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  low: 'Низкая (сидячая работа)',
  moderate: 'Средняя (3 трен./нед)',
  high: 'Высокая (5+ трен./нед)',
};

function bmiLabel(bmi: number): string {
  if (bmi < 18.5) return 'Недостаток массы';
  if (bmi < 25) return 'Норма';
  if (bmi < 30) return 'Повышенный ИМТ';
  return 'Избыток массы';
}

export function BodyMetrics({ state, onUpdateState, onSaveMeasurementNote }: BodyMetricsProps) {
  const [range, setRange] = useState<30 | 180>(30);
  const [newWeight, setNewWeight] = useState(String(state.passport.currentWeightKg));
  const [weightDate, setWeightDate] = useState(todayIsoDate());
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [noteStatus, setNoteStatus] = useState('');

  const latestTape = state.measurements[0];
  const [neckDraft, setNeckDraft] = useState(String(latestTape?.neckCm ?? 38));
  const [chestDraft, setChestDraft] = useState(String(latestTape?.chestCm ?? 98));
  const [bicepsDraft, setBicepsDraft] = useState(String(latestTape?.bicepsCm ?? 35));
  const [waistDraft, setWaistDraft] = useState(String(latestTape?.waistCm ?? 78));
  const [hipsDraft, setHipsDraft] = useState(String(latestTape?.hipsCm ?? 96));

  const bmi = useMemo(
    () => computeBmi(state.passport.currentWeightKg, state.passport.heightCm),
    [state.passport.currentWeightKg, state.passport.heightCm],
  );
  const targets = useMemo(() => computeDailyTargets(state.passport), [state.passport]);
  const trend = useMemo(
    () => buildWeightTrend(state.weightHistory, range),
    [state.weightHistory, range],
  );

  const updatePassport = <K extends keyof HealthState['passport']>(
    key: K,
    value: HealthState['passport'][K],
  ) => {
    onUpdateState((prev) => ({
      ...prev,
      passport: { ...prev.passport, [key]: value },
    }));
  };

  const addWeightEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number.parseFloat(newWeight.replace(',', '.'));
    if (!Number.isFinite(val) || val < 30 || val > 250) return;
    const weightKg = Math.round(val * 10) / 10;
    onUpdateState((prev) => {
      const filtered = prev.weightHistory.filter((item) => item.date !== weightDate);
      return {
        ...prev,
        passport: { ...prev.passport, currentWeightKg: weightKg },
        weightHistory: [
          ...filtered,
          { id: crypto.randomUUID(), date: weightDate, weightKg },
        ].sort((a, b) => b.date.localeCompare(a.date)),
      };
    });
  };

  const addTapeMeasurement = (e: React.FormEvent) => {
    e.preventDefault();
    const parse = (raw: string, fallback: number) => {
      const v = Number.parseFloat(raw.replace(',', '.'));
      return Number.isFinite(v) && v > 0 ? Math.round(v * 10) / 10 : fallback;
    };
    const entry: TapeMeasurementEntry = {
      id: crypto.randomUUID(),
      date: todayIsoDate(),
      neckCm: parse(neckDraft, 38),
      chestCm: parse(chestDraft, 98),
      bicepsCm: parse(bicepsDraft, 35),
      waistCm: parse(waistDraft, 78),
      hipsCm: parse(hipsDraft, 96),
    };
    onUpdateState((prev) => ({
      ...prev,
      measurements: [entry, ...prev.measurements],
    }));
  };

  const saveToNotes = async () => {
    if (!onSaveMeasurementNote) return;
    setNoteStatus('');
    const lines = [
      `# Замеры тела · ${todayIsoDate()}`,
      '',
      `- Вес: **${state.passport.currentWeightKg} кг** (цель: ${state.passport.targetWeightKg} кг)`,
      `- Рост: **${state.passport.heightCm} см** · ИМТ: **${bmi}** (${bmiLabel(bmi)})`,
      `- % жира: **${state.passport.bodyFatPercent}%** · BMR: **${targets.bmr} ккал** · Цель: **${targets.targetKcal} ккал**`,
    ];
    if (latestTape) {
      lines.push(
        '',
        '## Обмеры',
        `- Шея: ${latestTape.neckCm} см`,
        `- Грудь: ${latestTape.chestCm} см`,
        `- Бицепс: ${latestTape.bicepsCm} см`,
        `- Талия: ${latestTape.waistCm} см`,
        `- Бёдра: ${latestTape.hipsCm} см`,
      );
    }
    lines.push('', 'Теги: #health #measurements #body');
    try {
      await onSaveMeasurementNote(lines.join('\n'));
      setNoteStatus('Сохранено в Заметки → Здоровье/Замеры');
    } catch {
      setNoteStatus('Не удалось сохранить заметку.');
    }
  };

  const prevTape = state.measurements[1];
  const deltaText = (current: number, previous?: number) => {
    if (previous === undefined) return 'первый замер';
    const diff = Math.round((current - previous) * 10) / 10;
    if (diff === 0) return 'без изменений';
    return `${diff > 0 ? '+' : ''}${diff} см`;
  };

  // Chart geometry
  const W = 640;
  const H = 220;
  const padX = 44;
  const padY = 26;
  const plotW = W - padX * 2;
  const plotH = H - padY * 2;
  const weightsAll = [
    ...trend.map((p) => p.weightKg),
    state.passport.targetWeightKg,
  ];
  const minW = Math.floor(Math.min(...weightsAll) - 1);
  const maxW = Math.ceil(Math.max(...weightsAll) + 1);
  const spanW = Math.max(2, maxW - minW);

  const xFor = (idx: number) =>
    trend.length <= 1 ? padX + plotW / 2 : padX + (idx / (trend.length - 1)) * plotW;
  const yFor = (val: number) => padY + plotH - ((val - minW) / spanW) * plotH;

  const linePath = trend.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.weightKg).toFixed(1)}`).join(' ');
  const avgPath = trend.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.avg).toFixed(1)}`).join(' ');
  const targetY = yFor(state.passport.targetWeightKg);
  const hoveredPoint = hoveredIdx !== null ? trend[hoveredIdx] : null;

  return (
    <div className="space-y-6">
      {/* Body Passport & Metabolism */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <ObsidianPanel padding="md" className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
                <Scale className="w-5 h-5 text-emerald-500" aria-hidden="true" />
                Паспорт телосложения
              </h2>
              <p className="text-xs text-warm-600 dark:text-amber-200/70">
                Параметры сразу пересчитывают БЖУ, BMR и суточную норму калорий.
              </p>
            </div>
            {onSaveMeasurementNote && (
              <button
                type="button"
                onClick={() => void saveToNotes()}
                className="ng-bio-btn px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <FilePlus2 size={14} aria-hidden="true" />
                В Заметки
              </button>
            )}
          </div>
          {noteStatus && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300" role="status">
              {noteStatus}
            </p>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/75">Рост (см)</span>
              <input
                type="number"
                min={120}
                max={230}
                value={state.passport.heightCm}
                onChange={(e) => updatePassport('heightCm', Number(e.target.value) || 178)}
                className="ng-knowledge-input text-sm font-mono"
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/75">Вес (кг)</span>
              <input
                type="number"
                min={35}
                max={220}
                step={0.1}
                value={state.passport.currentWeightKg}
                onChange={(e) => updatePassport('currentWeightKg', Number(e.target.value) || 75)}
                className="ng-knowledge-input text-sm font-mono"
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/75">Целевой вес</span>
              <input
                type="number"
                min={35}
                max={220}
                step={0.1}
                value={state.passport.targetWeightKg}
                onChange={(e) => updatePassport('targetWeightKg', Number(e.target.value) || 74)}
                className="ng-knowledge-input text-sm font-mono"
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/75">% жира</span>
              <input
                type="number"
                min={4}
                max={50}
                step={0.5}
                value={state.passport.bodyFatPercent}
                onChange={(e) => updatePassport('bodyFatPercent', Number(e.target.value) || 15)}
                className="ng-knowledge-input text-sm font-mono"
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/75">Возраст</span>
              <input
                type="number"
                min={14}
                max={95}
                value={state.passport.age}
                onChange={(e) => updatePassport('age', Number(e.target.value) || 24)}
                className="ng-knowledge-input text-sm font-mono"
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/75">Телосложение</span>
              <select
                value={state.passport.somatotype}
                onChange={(e) => updatePassport('somatotype', e.target.value as Somatotype)}
                className="ng-knowledge-input text-xs"
              >
                {(['ectomorph', 'mesomorph', 'endomorph'] as const).map((key) => (
                  <option key={key} value={key}>{SOMATOTYPE_LABELS[key]}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/75">Активность</span>
              <select
                value={state.passport.activity}
                onChange={(e) => updatePassport('activity', e.target.value as ActivityLevel)}
                className="ng-knowledge-input text-xs"
              >
                {(['low', 'moderate', 'high'] as const).map((key) => (
                  <option key={key} value={key}>{ACTIVITY_LABELS[key]}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/75">Режим</span>
              <select
                value={state.passport.goal}
                onChange={(e) => updatePassport('goal', e.target.value as PhysiqueGoal)}
                className="ng-knowledge-input text-xs"
              >
                {(['cut', 'maintain', 'bulk'] as const).map((key) => (
                  <option key={key} value={key}>{GOAL_LABELS[key]}</option>
                ))}
              </select>
            </label>
          </div>
        </ObsidianPanel>

        <ObsidianPanel padding="md" className="lg:col-span-5 grid grid-cols-2 gap-3.5 content-between border-emerald-500/25">
          <div className="rounded-xl bg-warm-100/70 dark:bg-[#14110C]/80 border border-warm-200 dark:border-amber-500/20 p-3.5 space-y-1">
            <div className="text-[11px] text-warm-600 dark:text-amber-200/70">ИМТ (BMI)</div>
            <div className="font-display text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {bmi}
            </div>
            <div className="text-[11px] text-warm-600 dark:text-amber-200/70">{bmiLabel(bmi)}</div>
          </div>
          <div className="rounded-xl bg-warm-100/70 dark:bg-[#14110C]/80 border border-warm-200 dark:border-amber-500/20 p-3.5 space-y-1">
            <div className="text-[11px] text-warm-600 dark:text-amber-200/70">BMR (базовый обмен)</div>
            <div className="font-display text-2xl font-extrabold text-flame-700 dark:text-amber-300 tabular-nums">
              {targets.bmr}
            </div>
            <div className="text-[11px] text-warm-600 dark:text-amber-200/70">ккал в покое</div>
          </div>
          <div className="col-span-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                Суточная норма под цель
              </div>
              <div className="text-[11px] text-warm-700 dark:text-emerald-100/75 mt-0.5 tabular-nums">
                Б {targets.proteinG} г · Ж {targets.fatG} г · У {targets.carbsG} г (поддержка {targets.tdee} ккал)
              </div>
            </div>
            <div className="font-display text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
              {targets.targetKcal}
            </div>
          </div>
        </ObsidianPanel>
      </div>

      {/* Weight Progression SVG Chart */}
      <ObsidianPanel padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <TrendingDown className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              Динамика веса и тренд (Moving Average)
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Добавляй утренний вес натощак — линия среднего убирает шум от задержки воды.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRange(30)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer ${
                range === 30
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-800 dark:text-emerald-200'
                  : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-200/75'
              }`}
            >
              30 дней
            </button>
            <button
              type="button"
              onClick={() => setRange(180)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer ${
                range === 180
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-800 dark:text-emerald-200'
                  : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-200/75'
              }`}
            >
              6 месяцев
            </button>
          </div>
        </div>

        <form onSubmit={addWeightEntry} className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs">
            <span className="text-warm-600 dark:text-amber-200/75">Дата</span>
            <input
              type="date"
              value={weightDate}
              onChange={(e) => setWeightDate(e.target.value)}
              className="ng-knowledge-input !w-auto text-xs font-mono"
            />
          </label>
          <label className="grid gap-1 text-xs">
            <span className="text-warm-600 dark:text-amber-200/75">Вес (кг)</span>
            <input
              type="number"
              step={0.1}
              min={30}
              max={250}
              value={newWeight}
              onChange={(e) => setNewWeight(e.target.value)}
              className="ng-knowledge-input !w-28 text-sm font-mono"
            />
          </label>
          <button
            type="submit"
            className="ng-bio-btn px-4 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
          >
            <Plus size={14} aria-hidden="true" />
            Записать вес
          </button>
          {hoveredPoint && (
            <div className="text-xs font-mono text-emerald-700 dark:text-emerald-300 tabular-nums ml-auto">
              {hoveredPoint.date}: {hoveredPoint.weightKg} кг · тренд {hoveredPoint.avg} кг
            </div>
          )}
        </form>

        {trend.length === 0 ? (
          <div className="rounded-xl border border-dashed border-warm-300 dark:border-emerald-500/25 p-8 text-center text-sm text-warm-600 dark:text-amber-200/70">
            Замеров веса за выбранный период пока нет. Запишите первую точку выше, чтобы построить график.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[440px] h-auto block" role="img" aria-label="График динамики веса">
              {/* Target deficit line */}
              <line
                x1={padX}
                y1={targetY}
                x2={W - padX}
                y2={targetY}
                stroke="#F59E0B"
                strokeWidth="1.2"
                strokeDasharray="6 4"
                opacity="0.7"
              />
              <text x={W - padX} y={targetY - 6} textAnchor="end" className="fill-amber-500 text-[10px] font-mono">
                Цель {state.passport.targetWeightKg} кг
              </text>

              {/* Y axis labels */}
              {[minW, Math.round((minW + maxW) / 2), maxW].map((tick) => (
                <g key={tick}>
                  <line x1={padX} y1={yFor(tick)} x2={W - padX} y2={yFor(tick)} stroke="currentColor" strokeWidth="0.6" className="text-warm-300/60 dark:text-white/10" />
                  <text x={padX - 8} y={yFor(tick) + 3} textAnchor="end" className="fill-warm-500 dark:fill-amber-200/60 text-[10px] font-mono">
                    {tick}
                  </text>
                </g>
              ))}

              {/* Raw weight line */}
              {trend.length > 1 && (
                <path d={linePath} fill="none" stroke="#10B981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              )}
              {/* Moving average trendline */}
              {trend.length > 2 && (
                <path d={avgPath} fill="none" stroke="#FEF08A" strokeWidth="2" strokeDasharray="5 3" opacity="0.9" />
              )}
              {/* Data points */}
              {trend.map((pt, i) => (
                <g
                  key={pt.date}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setHoveredIdx(i)}
                >
                  <circle cx={xFor(i)} cy={yFor(pt.weightKg)} r={10} fill="transparent" />
                  <circle
                    cx={xFor(i)}
                    cy={yFor(pt.weightKg)}
                    r={hoveredIdx === i ? 6 : 4}
                    fill={hoveredIdx === i ? '#FEF08A' : '#34D399'}
                    stroke="#120E0A"
                    strokeWidth="1.5"
                  />
                  {(i === 0 || i === trend.length - 1) && (
                    <text x={xFor(i)} y={H - 8} textAnchor={i === 0 ? 'start' : 'end'} className="fill-warm-500 dark:fill-amber-200/60 text-[10px] font-mono">
                      {pt.date.slice(5)}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          </div>
        )}
      </ObsidianPanel>

      {/* Tape Measurements */}
      <ObsidianPanel padding="md" className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
            <Ruler className="w-5 h-5 text-emerald-500" aria-hidden="true" />
            Обмеры тела (см)
          </h2>
          <p className="text-xs text-warm-600 dark:text-amber-200/70">
            Фиксирует реальную дельту между последним и предыдущим замерами.
          </p>
        </div>

        <form onSubmit={addTapeMeasurement} className="grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
          {[
            { label: 'Шея', value: neckDraft, set: setNeckDraft },
            { label: 'Грудь', value: chestDraft, set: setChestDraft },
            { label: 'Бицепс', value: bicepsDraft, set: setBicepsDraft },
            { label: 'Талия', value: waistDraft, set: setWaistDraft },
            { label: 'Бёдра', value: hipsDraft, set: setHipsDraft },
          ].map((field) => (
            <label key={field.label} className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/75">{field.label}</span>
              <input
                type="number"
                step={0.5}
                value={field.value}
                onChange={(e) => field.set(e.target.value)}
                className="ng-knowledge-input text-sm font-mono"
              />
            </label>
          ))}
          <button
            type="submit"
            className="ng-bio-btn px-3 py-2 text-xs font-semibold cursor-pointer h-[2.45rem]"
          >
            Сохранить
          </button>
        </form>

        {latestTape ? (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2">
            {[
              { label: 'Шея', value: latestTape.neckCm, prev: prevTape?.neckCm },
              { label: 'Грудь', value: latestTape.chestCm, prev: prevTape?.chestCm },
              { label: 'Бицепс', value: latestTape.bicepsCm, prev: prevTape?.bicepsCm },
              { label: 'Талия', value: latestTape.waistCm, prev: prevTape?.waistCm },
              { label: 'Бёдра', value: latestTape.hipsCm, prev: prevTape?.hipsCm },
            ].map((row) => (
              <div
                key={row.label}
                className="rounded-xl border border-warm-200 dark:border-emerald-500/20 bg-warm-100/60 dark:bg-[#14110C]/75 p-3 space-y-0.5"
              >
                <div className="text-[11px] text-warm-600 dark:text-amber-200/70">{row.label}</div>
                <div className="font-display text-lg font-bold text-warm-900 dark:text-amber-50 tabular-nums">
                  {row.value} см
                </div>
                <div className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {deltaText(row.value, row.prev)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-warm-500 dark:text-amber-200/60">
            Обмеров пока нет — введите значения и нажмите «Сохранить».
          </p>
        )}
      </ObsidianPanel>
    </div>
  );
}
