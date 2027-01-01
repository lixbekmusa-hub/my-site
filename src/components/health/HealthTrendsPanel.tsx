import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BarChart3, GitCompareArrows, Minus } from 'lucide-react';
import type { HealthState } from './healthStorage';
import { computePeriodComparison } from '../../services/healthAnalytics';
import { ObsidianPanel } from '../ui/ObsidianUI';

interface HealthTrendsPanelProps {
  state: HealthState;
  compact?: boolean;
}

function DeltaBadge({
  current,
  previous,
  unit = '',
  invert = false,
}: {
  current: number | null;
  previous: number | null;
  unit?: string;
  invert?: boolean;
}) {
  if (current === null || previous === null) {
    return <span className="font-mono text-[10px] opacity-50">—</span>;
  }
  const diff = Math.round((current - previous) * 10) / 10;
  if (diff === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-warm-500 dark:text-amber-200/60">
        <Minus size={10} aria-hidden="true" /> 0{unit}
      </span>
    );
  }
  const good = invert ? diff < 0 : diff > 0;
  const Icon = diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-bold ${
        good ? 'text-emerald-600 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'
      }`}
    >
      <Icon size={11} aria-hidden="true" />
      {diff > 0 ? '+' : ''}
      {diff}
      {unit}
    </span>
  );
}

export function HealthTrendsPanel({ state, compact = false }: HealthTrendsPanelProps) {
  const [windowDays, setWindowDays] = useState<7 | 14>(7);
  const [showCompare, setShowCompare] = useState(!compact);

  const auditsOrdered = useMemo(
    () => [...state.audits].sort((a, b) => a.analyzedAt.localeCompare(b.analyzedAt)).slice(-10),
    [state.audits],
  );
  const weightsOrdered = useMemo(
    () => [...state.weightHistory].sort((a, b) => a.date.localeCompare(b.date)).slice(-14),
    [state.weightHistory],
  );
  const compare = useMemo(
    () => computePeriodComparison(state, windowDays),
    [state, windowDays],
  );

  // Build SVG polyline for face overall score (1..10) & jawline
  const chartW = 360;
  const chartH = 110;
  const padX = 18;
  const padY = 14;

  const auditPoints = auditsOrdered.map((a, idx) => {
    const x = auditsOrdered.length === 1
      ? chartW / 2
      : padX + (idx / (auditsOrdered.length - 1)) * (chartW - padX * 2);
    const yOverall = chartH - padY - ((Math.max(0, Math.min(10, a.overallScore)) / 10) * (chartH - padY * 2));
    const yJaw = chartH - padY - ((Math.max(0, Math.min(10, a.jawlineScore)) / 10) * (chartH - padY * 2));
    return { x, yOverall, yJaw, date: a.analyzedAt.slice(5, 10), score: a.overallScore, jaw: a.jawlineScore };
  });

  const weightMin = weightsOrdered.length ? Math.min(...weightsOrdered.map((w) => w.weightKg)) - 0.5 : 0;
  const weightMax = weightsOrdered.length ? Math.max(...weightsOrdered.map((w) => w.weightKg)) + 0.5 : 1;
  const weightSpan = Math.max(1, weightMax - weightMin);
  const weightPoints = weightsOrdered.map((w, idx) => {
    const x = weightsOrdered.length === 1
      ? chartW / 2
      : padX + (idx / (weightsOrdered.length - 1)) * (chartW - padX * 2);
    const y = chartH - padY - (((w.weightKg - weightMin) / weightSpan) * (chartH - padY * 2));
    return { x, y, date: w.date.slice(5, 10), kg: w.weightKg };
  });

  const lineOverall = auditPoints.map((p) => `${p.x},${p.yOverall}`).join(' ');
  const lineJaw = auditPoints.map((p) => `${p.x},${p.yJaw}`).join(' ');
  const lineWeight = weightPoints.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <ObsidianPanel padding="md" className="space-y-4 border-emerald-500/25">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2">
          <BarChart3 size={17} className="text-emerald-400" aria-hidden="true" />
          <h3 className="font-display text-sm sm:text-base font-bold text-warm-900 dark:text-white">
            Тренды и сравнение периодов (A/B)
          </h3>
        </div>
        <div className="flex items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setWindowDays(7)}
            className={`px-2.5 py-1 rounded-lg border font-mono cursor-pointer ${
              windowDays === 7
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 font-bold'
                : 'border-[color:var(--ng-border)] opacity-70'
            }`}
          >
            7 vs 7д
          </button>
          <button
            type="button"
            onClick={() => setWindowDays(14)}
            className={`px-2.5 py-1 rounded-lg border font-mono cursor-pointer ${
              windowDays === 14
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 font-bold'
                : 'border-[color:var(--ng-border)] opacity-70'
            }`}
          >
            14 vs 14д
          </button>
          {compact && (
            <button
              type="button"
              onClick={() => setShowCompare((v) => !v)}
              className="px-2.5 py-1 rounded-lg border border-[color:var(--ng-border)] cursor-pointer inline-flex items-center gap-1"
            >
              <GitCompareArrows size={12} aria-hidden="true" />
              {showCompare ? 'Скрыть A/B' : 'Показать A/B'}
            </button>
          )}
        </div>
      </div>

      {/* SVG Charts Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/40 dark:bg-black/25 p-3">
          <div className="flex items-center justify-between text-[11px] font-mono mb-1">
            <span className="font-semibold text-warm-800 dark:text-amber-100">Динамика лица (0–10)</span>
            <span className="opacity-70">Общий · Челюсть</span>
          </div>
          {auditPoints.length === 0 ? (
            <p className="text-xs opacity-65 py-6 text-center">Добавьте хотя бы 1 AI-аудит лица для графика.</p>
          ) : (
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-28 overflow-visible" role="img" aria-label="График оценки лица">
              {[2, 5, 8].map((tick) => {
                const y = chartH - padY - ((tick / 10) * (chartH - padY * 2));
                return (
                  <g key={tick}>
                    <line x1={padX} x2={chartW - padX} y1={y} y2={y} stroke="currentColor" strokeOpacity={0.12} strokeDasharray="3 3" />
                    <text x={2} y={y + 3} fontSize="8" fill="currentColor" opacity={0.45}>{tick}</text>
                  </g>
                );
              })}
              {auditPoints.length > 1 && (
                <>
                  <polyline fill="none" stroke="#34d399" strokeWidth={2.2} points={lineOverall} strokeLinejoin="round" strokeLinecap="round" />
                  <polyline fill="none" stroke="#f59e0b" strokeWidth={1.6} strokeDasharray="4 3" points={lineJaw} strokeLinejoin="round" strokeLinecap="round" />
                </>
              )}
              {auditPoints.map((p, idx) => (
                <g key={`${p.date}-${idx}`}>
                  <circle cx={p.x} cy={p.yOverall} r={3.5} fill="#10b981" />
                  <text x={p.x} y={chartH - 2} textAnchor="middle" fontSize="8" fill="currentColor" opacity={0.55}>
                    {p.date}
                  </text>
                </g>
              ))}
            </svg>
          )}
        </div>

        <div className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/40 dark:bg-black/25 p-3">
          <div className="flex items-center justify-between text-[11px] font-mono mb-1">
            <span className="font-semibold text-warm-800 dark:text-amber-100">Динамика веса (кг)</span>
            <span className="opacity-70">{weightsOrdered.length} замеров</span>
          </div>
          {weightPoints.length === 0 ? (
            <p className="text-xs opacity-65 py-6 text-center">Записывайте вес в чек-ине или «Теле и Метриках».</p>
          ) : (
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-28 overflow-visible" role="img" aria-label="График веса">
              {weightPoints.length > 1 && (
                <polyline fill="none" stroke="#38bdf8" strokeWidth={2.2} points={lineWeight} strokeLinejoin="round" strokeLinecap="round" />
              )}
              {weightPoints.map((p, idx) => (
                <g key={`${p.date}-${idx}`}>
                  <circle cx={p.x} cy={p.y} r={3.2} fill="#0ea5e9" />
                  {(idx === 0 || idx === weightPoints.length - 1 || weightPoints.length <= 5) && (
                    <text x={p.x} y={p.y - 6} textAnchor="middle" fontSize="8" fill="currentColor" opacity={0.75}>
                      {p.kg}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          )}
        </div>
      </div>

      {/* A/B Period Comparison Table */}
      {showCompare && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          {[
            { label: 'Ср. ккал', cur: compare.current.avgKcal, prev: compare.previous.avgKcal, unit: '', invert: false },
            { label: 'Белок', cur: compare.current.avgProtein, prev: compare.previous.avgProtein, unit: 'г', invert: false },
            { label: 'Натрий', cur: compare.current.avgSodiumMg, prev: compare.previous.avgSodiumMg, unit: 'мг', invert: true },
            { label: 'Вода', cur: Math.round(compare.current.avgWaterMl / 100) / 10, prev: Math.round(compare.previous.avgWaterMl / 100) / 10, unit: 'л', invert: false },
            { label: 'Сон', cur: compare.current.avgSleepHours, prev: compare.previous.avgSleepHours, unit: 'ч', invert: false },
            { label: 'Тренировки', cur: compare.current.workouts, prev: compare.previous.workouts, unit: '', invert: false },
          ].map((m) => (
            <div
              key={m.label}
              className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/40 dark:bg-white/[0.03] px-3 py-2 space-y-0.5 tabular-nums"
            >
              <div className="text-[10px] font-mono opacity-65">{m.label}</div>
              <div className="font-display font-extrabold text-sm text-warm-900 dark:text-white">
                {m.cur}{m.unit}
              </div>
              <DeltaBadge
                current={compare.current.activeDays > 0 || m.label === 'Тренировки' ? m.cur : null}
                previous={compare.previous.activeDays > 0 || m.label === 'Тренировки' ? m.prev : null}
                unit={m.unit}
                invert={m.invert}
              />
            </div>
          ))}
        </div>
      )}
    </ObsidianPanel>
  );
}
