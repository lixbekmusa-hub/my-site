import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bone,
  CheckSquare,
  Droplets,
  Eye,
  FilePlus2,
  Scan,
  ShieldAlert,
  Sparkles,
  Square,
  UserCheck,
} from 'lucide-react';
import { getNormalizedMetrics } from '../../services/geminiHealthService';
import type {
  BiometricMetricId,
  BiometricMetricItem,
  BiometricMetricStatus,
  FaceAuditRecord,
} from './healthStorage';

interface BiometricHudVerdictProps {
  audit: FaceAuditRecord;
  onSaveToNotes?: (audit: FaceAuditRecord) => Promise<void>;
  onToggleProtocolStep: (auditId: string, index: number) => void;
}

const METRIC_ICONS: Record<BiometricMetricId, typeof Droplets> = {
  debloat: Droplets,
  jawline: Bone,
  eyes: Eye,
  midface: Scan,
  posture: UserCheck,
  skin: Sparkles,
};

const SHORT_LABELS: Record<BiometricMetricId, string> = {
  debloat: 'DE-BLOAT',
  jawline: 'JAWLINE',
  eyes: 'EYES',
  midface: 'MIDFACE',
  posture: 'POSTURE',
  skin: 'SKIN',
};

const STATUS_STYLE: Record<
  BiometricMetricStatus,
  { color: string; border: string; badge: string; label: string; bg: string }
> = {
  good: {
    color: '#34D399',
    border: 'border-emerald-500/40',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40',
    label: 'GOOD',
    bg: 'rgba(16, 185, 129, 0.06)',
  },
  warning: {
    color: '#F59E0B',
    border: 'border-amber-500/40',
    badge: 'bg-amber-500/15 text-amber-200 border-amber-400/40',
    label: 'WARN',
    bg: 'rgba(245, 158, 11, 0.06)',
  },
  danger: {
    color: '#FB7185',
    border: 'border-rose-500/45',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-400/45',
    label: 'RISK',
    bg: 'rgba(244, 63, 94, 0.07)',
  },
};

function BiometricRadarSvg({
  metrics,
  selectedId,
  onSelect,
}: {
  metrics: BiometricMetricItem[];
  selectedId: BiometricMetricId | null;
  onSelect: (id: BiometricMetricId) => void;
}) {
  const size = 276;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 92;
  const count = metrics.length || 6;

  const pointAt = (index: number, ratio: number) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * radius * ratio,
      y: cy + Math.sin(angle) * radius * ratio,
    };
  };

  const ringLevels = [0.25, 0.5, 0.75, 1];
  const currentPoints = metrics
    .map((m, i) => {
      const p = pointAt(i, Math.max(0.08, Math.min(1, m.score / 10)));
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  const potentialPoints = metrics
    .map((m, i) => {
      const boost = m.id === 'debloat' || m.id === 'posture' ? 1.8 : m.id === 'jawline' ? 1.4 : 0.9;
      const target = Math.min(10, m.score + boost);
      const p = pointAt(i, Math.max(0.12, target / 10));
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-full max-w-[276px] mx-auto block select-none"
      role="img"
      aria-label="6-осевая биометрическая радар-диаграмма"
    >
      <defs>
        <radialGradient id="ng-bio-radar-glow" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#120E0A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ng-bio-poly-fill" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#34D399" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.26" />
        </linearGradient>
      </defs>

      <circle cx={cx} cy={cy} r={radius + 10} fill="url(#ng-bio-radar-glow)" />

      {/* Grid hexagons */}
      {ringLevels.map((lvl) => (
        <polygon
          key={lvl}
          points={metrics
            .map((_, i) => {
              const p = pointAt(i, lvl);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(' ')}
          fill="none"
          stroke="rgba(254, 240, 138, 0.14)"
          strokeWidth={lvl === 1 ? 1.25 : 0.85}
        />
      ))}

      {/* Axis lines */}
      {metrics.map((m, i) => {
        const edge = pointAt(i, 1);
        return (
          <line
            key={m.id}
            x1={cx}
            y1={cy}
            x2={edge.x}
            y2={edge.y}
            stroke="rgba(254, 240, 138, 0.14)"
            strokeWidth={0.9}
          />
        );
      })}

      {/* Potential ceiling polygon */}
      <polygon
        points={potentialPoints}
        fill="rgba(52, 211, 153, 0.06)"
        stroke="#34D399"
        strokeWidth={1.3}
        strokeDasharray="4 3"
        opacity={0.78}
      />

      {/* Current biometric polygon */}
      <polygon
        points={currentPoints}
        fill="url(#ng-bio-poly-fill)"
        stroke="#FEF08A"
        strokeWidth={2}
      />

      {/* Vertices + clickable labels */}
      {metrics.map((m, i) => {
        const p = pointAt(i, Math.max(0.08, Math.min(1, m.score / 10)));
        const lbl = pointAt(i, 1.26);
        const style = STATUS_STYLE[m.status];
        const active = selectedId === m.id;
        return (
          <g
            key={m.id}
            className="cursor-pointer"
            onClick={() => onSelect(m.id)}
          >
            <circle
              cx={p.x}
              cy={p.y}
              r={active ? 6 : 4}
              fill={style.color}
              stroke="#120E0A"
              strokeWidth={1.5}
            />
            <text
              x={lbl.x}
              y={lbl.y - 3}
              textAnchor="middle"
              dominantBaseline="central"
              fill={active ? '#FEF08A' : 'rgba(255, 251, 235, 0.8)'}
              fontSize="9.5"
              fontFamily="var(--font-mono)"
              fontWeight={700}
            >
              {SHORT_LABELS[m.id]}
            </text>
            <text
              x={lbl.x}
              y={lbl.y + 8}
              textAnchor="middle"
              dominantBaseline="central"
              fill={style.color}
              fontSize="9.5"
              fontFamily="var(--font-mono)"
              fontWeight={800}
            >
              {m.score.toFixed(1)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function BiometricHudVerdict({
  audit,
  onSaveToNotes,
  onToggleProtocolStep,
}: BiometricHudVerdictProps) {
  const metrics = getNormalizedMetrics(audit);
  const [selectedMetricId, setSelectedMetricId] = useState<BiometricMetricId | null>(null);

  const currentTier = audit.tier ?? (audit.overallScore >= 7.6 ? 'HTN' : audit.overallScore >= 6.7 ? 'MTN' : audit.overallScore >= 5.7 ? 'LTN' : 'Sub-5');
  const potentialScore = audit.potentialScore ?? Math.min(10, Math.round((audit.overallScore + 1.4) * 10) / 10);
  const potentialTier = audit.potentialTier ?? (potentialScore >= 8.5 ? 'Chadlite' : potentialScore >= 7.5 ? 'HTN+' : 'MTN+');
  const deltaPts = Math.max(0, Math.round((potentialScore - audit.overallScore) * 10) / 10);

  const protocolSteps =
    audit.ascendProtocol && audit.ascendProtocol.length > 0
      ? audit.ascendProtocol
      : audit.sevenDayPlan.map((task) => ({
          area: task.title,
          action: task.action,
          done: task.done,
        }));

  const doneCount = protocolSteps.filter((s) => s.done).length;

  return (
    <div className="rounded-2xl border border-amber-500/35 bg-[#120E0A] text-[#FFFBEB] p-4 sm:p-6 space-y-6 shadow-[0_0_40px_-16px_rgba(245,158,11,0.35)]">
      {/* Telemetry Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/20 pb-3.5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-amber-300/90">
            <span className="ng-daily-radar-dot" aria-hidden="true" />
            <span>BIOMETRIC MORPHOLOGY ENGINE · {audit.weekKey}</span>
          </div>
          <div className="font-mono text-[11px] text-amber-200/60">
            {audit.analyzedAt.slice(0, 10)} · модель {audit.model} · ракурс:{' '}
            {audit.angle === 'left' ? 'профиль слева' : audit.angle === 'right' ? 'профиль справа' : 'фас'}
          </div>
        </div>

        {onSaveToNotes && (
          <button
            type="button"
            onClick={() => void onSaveToNotes(audit)}
            className="ng-bio-btn px-3.5 py-2 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
          >
            <FilePlus2 size={14} aria-hidden="true" />
            Сохранить вердикт в Заметки
          </button>
        )}
      </div>

      {/* Hero: Current Tier -> Potential Tier Projection + Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-5 items-center">
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-500/30 bg-gradient-to-br from-[#1C140D] to-[#120E0A] p-4 sm:p-5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4 text-center">
              {/* Current */}
              <div className="space-y-1.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-amber-200/60">
                  Текущий статус
                </div>
                <div className="font-display text-3xl sm:text-4xl font-black tabular-nums text-[#FEF08A] leading-none">
                  {audit.overallScore.toFixed(1)}
                </div>
                <div className="inline-flex items-center justify-center px-2.5 py-0.5 rounded border border-amber-400/50 bg-amber-500/15 font-mono text-xs font-bold text-amber-200">
                  {currentTier}
                </div>
              </div>

              {/* Arrow Bridge */}
              <div className="flex flex-col items-center gap-1 px-1">
                <div className="font-mono text-[10px] font-bold text-emerald-300 tabular-nums whitespace-nowrap">
                  +{deltaPts.toFixed(1)} PTS
                </div>
                <ArrowRight className="w-5 h-5 text-emerald-400 ng-tier-pulse" aria-hidden="true" />
                <div className="font-mono text-[9px] uppercase text-amber-200/50">
                  Ascend
                </div>
              </div>

              {/* Potential */}
              <div className="space-y-1.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-emerald-300/80">
                  Потенциал
                </div>
                <div className="font-display text-3xl sm:text-4xl font-black tabular-nums text-emerald-300 leading-none">
                  {potentialScore.toFixed(1)}
                </div>
                <div className="inline-flex items-center justify-center px-2.5 py-0.5 rounded border border-emerald-400/60 bg-emerald-500/20 font-mono text-xs font-bold text-emerald-200 shadow-[0_0_16px_-4px_rgba(16,185,129,0.6)]">
                  {potentialTier}
                </div>
              </div>
            </div>
          </div>

          {/* Summary Verdict */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-amber-300">
              <Activity size={13} aria-hidden="true" />
              Анатомическое резюме
            </div>
            <p className="text-sm leading-relaxed text-[#FFFBEB]/92">
              {audit.summary}
            </p>
            {audit.photoLimitNote && (
              <div className="mt-2 pt-2 border-t border-white/10 flex items-start gap-2 text-xs font-mono text-amber-300/85">
                <ShieldAlert size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>{audit.photoLimitNote}</span>
              </div>
            )}
          </div>
        </div>

        {/* 6-Axis Biometric Radar */}
        <div className="rounded-xl border border-amber-500/25 bg-[#0D0A07] p-3 sm:p-4 space-y-2">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-amber-200/70">
            <span>Морфологический радар</span>
            <span className="inline-flex items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#FEF08A]" />
                Сейчас
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <span className="w-2.5 h-0.5 border-t border-dashed border-emerald-400" />
                Цель
              </span>
            </span>
          </div>
          <BiometricRadarSvg
            metrics={metrics}
            selectedId={selectedMetricId}
            onSelect={(id) => setSelectedMetricId((prev) => (prev === id ? null : id))}
          />
        </div>
      </div>

      {/* 6 Morphological Metric Cards */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-[#FEF08A]">
            Биометрические метрики ({metrics.length})
          </h3>
          <span className="font-mono text-[10px] text-amber-200/55">
            Шкала 0.0 — 10.0 · выше = лучше
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {metrics.map((metric) => {
            const style = STATUS_STYLE[metric.status];
            const Icon = METRIC_ICONS[metric.id];
            const selected = selectedMetricId === metric.id;
            const segments = 10;
            const filledSegments = Math.round(metric.score);

            return (
              <div
                key={metric.id}
                onClick={() => setSelectedMetricId((prev) => (prev === metric.id ? null : metric.id))}
                className={`rounded-xl border p-3.5 space-y-2.5 transition-all cursor-pointer ${
                  selected ? 'border-[#FEF08A] shadow-[0_0_20px_-6px_rgba(254,240,138,0.45)]' : style.border
                }`}
                style={{ backgroundColor: style.bg }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon size={16} style={{ color: style.color }} className="shrink-0" aria-hidden="true" />
                    <div className="text-xs font-bold text-white leading-tight truncate">
                      {metric.name}
                    </div>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-bold shrink-0 ${style.badge}`}>
                    {style.label}
                  </span>
                </div>

                <div className="flex items-end justify-between gap-3">
                  <div className="flex items-center gap-1 flex-1" aria-hidden="true">
                    {Array.from({ length: segments }).map((_, idx) => (
                      <span
                        key={idx}
                        className="h-2 flex-1 rounded-[2px] transition-colors"
                        style={{
                          backgroundColor: idx < filledSegments ? style.color : 'rgba(255, 255, 255, 0.1)',
                          opacity: idx < filledSegments ? 0.92 : 1,
                        }}
                      />
                    ))}
                  </div>
                  <div className="font-mono text-base font-black tabular-nums leading-none" style={{ color: style.color }}>
                    {metric.score.toFixed(1)}
                  </div>
                </div>

                <p className="text-[11.5px] leading-relaxed text-amber-100/85">
                  {metric.verdict}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Interactive Ascend Protocol */}
      {protocolSteps.length > 0 && (
        <div className="space-y-3 pt-3 border-t border-amber-500/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-emerald-300">
              Протокол апгрейда (Ascend Protocol)
            </h3>
            <span className="font-mono text-xs tabular-nums text-amber-200/75">
              {doneCount} / {protocolSteps.length} выполнено
            </span>
          </div>

          <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {protocolSteps.map((step, idx) => (
              <li key={`${audit.id}-step-${idx}`}>
                <button
                  type="button"
                  onClick={() => onToggleProtocolStep(audit.id, idx)}
                  className={`w-full h-full text-left flex items-start gap-2.5 rounded-xl border p-3 transition-colors cursor-pointer ${
                    step.done
                      ? 'border-emerald-500/40 bg-emerald-500/10 opacity-75'
                      : 'border-white/10 bg-white/[0.03] hover:border-amber-400/50'
                  }`}
                >
                  {step.done ? (
                    <CheckSquare size={17} className="text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Square size={17} className="text-amber-300/75 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="space-y-1 min-w-0">
                    <div className={`text-xs font-bold text-white ${step.done ? 'line-through' : ''}`}>
                      {step.area}
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-amber-100/80">
                      {step.action}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="text-[10.5px] font-mono text-amber-200/45 pt-2 border-t border-white/[0.07]">
        Оценка носит исключительно эстетический и бытовой характер (вода, сон, осанка, уход за кожей) и не является медицинским диагнозом.
      </div>
    </div>
  );
}
