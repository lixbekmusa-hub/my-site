import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bone,
  CheckSquare,
  Clock,
  Compass,
  Droplets,
  Eye,
  FilePlus2,
  GitBranch,
  Layers,
  Loader2,
  RefreshCw,
  Ruler,
  Scan,
  ShieldAlert,
  Sparkles,
  Square,
  UserCheck,
  Waves,
} from 'lucide-react';
import { formatRouteBadge } from '../../services/aiRouterClient';
import { deriveTier, getNormalizedMetrics } from '../../services/geminiHealthService';
import { enforceStrictPotential } from '../../services/strictCalibration';
import { AscendBlueprintView } from './AscendBlueprintView';
import type {
  AscendProtocolStep,
  BiometricMetricId,
  BiometricMetricItem,
  BiometricMetricStatus,
  FaceAuditRecord,
} from './healthStorage';

interface BiometricHudVerdictProps {
  audit: FaceAuditRecord;
  previousAudit?: FaceAuditRecord;
  photoUrl?: string;
  landmarks?: ReadonlyArray<readonly [number, number, number]>;
  onSaveToNotes?: (audit: FaceAuditRecord) => Promise<void>;
  onToggleProtocolStep: (auditId: string, index: number) => void;
  onRetryPhase2?: (audit: FaceAuditRecord) => void;
  retryingPhase2?: boolean;
}

const METRIC_ICONS: Record<BiometricMetricId, typeof Droplets> = {
  debloat: Droplets,
  jawline: Bone,
  jawline_ramus: Bone,
  eyes: Eye,
  orbital_vector: Eye,
  midface: Scan,
  posture: UserCheck,
  neck_cervical: UserCheck,
  skin: Sparkles,
  dermal_matrix: Sparkles,
};

const SHORT_LABELS: Record<BiometricMetricId, string> = {
  debloat: 'DE-BLOAT',
  jawline: 'JAWLINE',
  jawline_ramus: 'JAW / GO',
  eyes: 'EYES',
  orbital_vector: 'ORBITAL',
  midface: 'MIDFACE',
  posture: 'POSTURE',
  neck_cervical: 'C1–C7',
  skin: 'SKIN',
  dermal_matrix: 'DERMAL',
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
  const size = 280;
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
      const boost =
        m.id === 'debloat'
          ? m.score < 4.0 ? 0.9 : 0.65
          : m.id === 'posture' || m.id === 'neck_cervical'
            ? 0.6
            : m.id === 'skin' || m.id === 'dermal_matrix'
              ? 0.55
              : m.id === 'jawline' || m.id === 'jawline_ramus'
                ? 0.3
                : 0.25;
      const target = Math.min(10, m.score + boost);
      const p = pointAt(i, Math.max(0.12, target / 10));
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-full max-w-[280px] mx-auto block select-none"
      role="img"
      aria-label={`${count}-осевая краниофациальная радар-диаграмма`}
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

      <polygon
        points={potentialPoints}
        fill="rgba(52, 211, 153, 0.06)"
        stroke="#34D399"
        strokeWidth={1.3}
        strokeDasharray="4 3"
        opacity={0.8}
      />

      <polygon
        points={currentPoints}
        fill="url(#ng-bio-poly-fill)"
        stroke="#FEF08A"
        strokeWidth={2}
      />

      {metrics.map((m, i) => {
        const p = pointAt(i, Math.max(0.08, Math.min(1, m.score / 10)));
        const lbl = pointAt(i, 1.27);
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
              fill={active ? '#FEF08A' : 'rgba(255, 251, 235, 0.84)'}
              fontSize="9.2"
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
  previousAudit,
  photoUrl,
  landmarks,
  onSaveToNotes,
  onToggleProtocolStep,
  onRetryPhase2,
  retryingPhase2 = false,
}: BiometricHudVerdictProps) {
  const metrics = getNormalizedMetrics(audit);
  const [selectedMetricId, setSelectedMetricId] = useState<BiometricMetricId | null>(null);

  const currentTier = deriveTier(audit.overallScore);
  const debloatScore = metrics.find((m) => m.id === 'debloat')?.score;
  const potentialScore = enforceStrictPotential(audit.overallScore, audit.potentialScore, debloatScore);
  const potentialTier = deriveTier(potentialScore);
  const deltaPts = Math.max(0, Math.round((potentialScore - audit.overallScore) * 10) / 10);
  const warningText = audit.focalLengthWarning || audit.photoLimitNote;

  const protocolSteps: AscendProtocolStep[] =
    audit.ascendProtocol && audit.ascendProtocol.length > 0
      ? audit.ascendProtocol
      : audit.sevenDayPlan.map((task) => ({
          area: task.title,
          action: task.action,
          done: task.done,
        }));

  const doneCount = protocolSteps.filter((s) => s.done).length;
  const phase2Missing =
    audit.phase2Status === 'failed' ||
    (!audit.deepAnalysis && !audit.systemDiagnostics?.length && protocolSteps.length === 0);

  return (
    <div className="rounded-2xl border border-amber-500/35 bg-[#120E0A] text-[#FFFBEB] p-4 sm:p-6 space-y-6 shadow-[0_0_40px_-16px_rgba(245,158,11,0.35)]">
      {/* Telemetry Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/20 pb-3.5">
        <div className="space-y-1">
          <div className="inline-flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-amber-300/90">
            <span className="ng-daily-radar-dot" aria-hidden="true" />
            <span>CRANIOFACIAL ENGINE · {audit.weekKey}</span>
            {audit.confidence !== undefined && (
              <span className="px-1.5 py-0.5 rounded border border-emerald-400/40 bg-emerald-500/15 text-[10px] font-bold text-emerald-300">
                CONF {audit.confidence}%
              </span>
            )}
          </div>
          <div className="font-mono text-[11px] text-amber-200/65 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>{audit.analyzedAt.slice(0, 10)} · модель {audit.model}</span>
            {audit.routeMeta && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-amber-400/25 bg-black/30 text-[10px] text-amber-200/90">
                {formatRouteBadge(audit.routeMeta)}
              </span>
            )}
            <span>·</span>
            <span className="text-emerald-300/90">
              источник: {audit.sourceLabel || 'загруженный сет'} ·{' '}
              {audit.anglesUsed && audit.anglesUsed.length > 0
                ? `${audit.anglesUsed.length} ${audit.anglesUsed.length === 1 ? 'ракурс' : 'ракурса'} (${audit.anglesUsed.map((a) => (a === 'left' ? 'лево' : a === 'right' ? 'право' : 'фас')).join(', ')})`
                : audit.angle === 'left'
                  ? 'профиль слева'
                  : audit.angle === 'right'
                    ? 'профиль справа'
                    : 'фас'}
            </span>
          </div>
        </div>

        {onSaveToNotes && (
          <button
            type="button"
            onClick={() => void onSaveToNotes(audit)}
            className="ng-bio-btn px-3.5 py-2 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
          >
            <FilePlus2 size={14} aria-hidden="true" />
            Сохранить аудит в Заметки
          </button>
        )}
      </div>

      {/* Focal length / framing artifact alert */}
      {warningText && (
        <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-100">
          <AlertTriangle size={16} className="text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-mono uppercase text-[10px] tracking-wider text-amber-300 font-bold">
              Помехи кадра / фокусное расстояние
            </div>
            <p className="leading-relaxed text-amber-100/90">{warningText}</p>
          </div>
        </div>
      )}

      {/* Hero: Current Tier -> Potential Tier Projection + Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-5 items-center">
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-500/30 bg-gradient-to-br from-[#1C140D] to-[#120E0A] p-4 sm:p-5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4 text-center">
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

              <div className="flex flex-col items-center gap-1 px-1">
                <div className="font-mono text-[10px] font-bold text-emerald-300 tabular-nums whitespace-nowrap">
                  +{deltaPts.toFixed(1)} PTS
                </div>
                <ArrowRight className="w-5 h-5 text-emerald-400 ng-tier-pulse" aria-hidden="true" />
                <div className="font-mono text-[9px] uppercase text-amber-200/50">
                  Ascend
                </div>
              </div>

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

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-1.5">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-amber-300">
              <Activity size={13} aria-hidden="true" />
              Вердикт (Фаза 1)
            </div>
            <p className="text-sm leading-relaxed text-[#FFFBEB]/92">{audit.summary}</p>
          </div>
        </div>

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

      {/* Craniofacial Landmarks Grid */}
      {audit.morphologyBreakdown && (
        <div className="space-y-3 pt-2 border-t border-amber-500/20">
          <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-[#FEF08A] inline-flex items-center gap-2">
            <Compass size={15} className="text-amber-400" aria-hidden="true" />
            Антропометрические маркеры (Tr · G · Sn · Me · Zy · Go · En · Ex)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Вертикальные трети', code: 'Tr–G–Sn–Me', value: audit.morphologyBreakdown.facialThirds, Icon: Ruler },
              { label: 'Наклон кантуса', code: 'En–Ex Vector', value: audit.morphologyBreakdown.canthalTilt, Icon: Eye },
              { label: 'Гониальный угол', code: 'Go / Ramus', value: audit.morphologyBreakdown.gonialAngleEst, Icon: Bone },
              { label: 'Индекс FWHr', code: 'Zy–Zy / Go–Go', value: audit.morphologyBreakdown.fwhrRatio, Icon: Scan },
            ].map(({ label, code, value, Icon }) => (
              <div key={code} className="rounded-xl border border-amber-500/25 bg-[#18120C] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[9.5px] uppercase tracking-wider text-amber-300/80">{code}</span>
                  <Icon size={13} className="text-emerald-400 shrink-0" aria-hidden="true" />
                </div>
                <div className="text-[11px] font-bold text-white">{label}</div>
                <p className="text-[11.5px] leading-snug text-amber-100/85">{value}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6 Numeric Biometric Metric Cards */}
      <div className="space-y-3 pt-2 border-t border-amber-500/20">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-[#FEF08A]">
            Биометрические шкалы ({metrics.length})
          </h3>
          <span className="font-mono text-[10px] text-amber-200/55">
            Шкала 0.0 — 10.0 · выше = лучше
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {metrics.map((metric, metricIdx) => {
            const style = STATUS_STYLE[metric.status];
            const Icon = METRIC_ICONS[metric.id];
            const selected = selectedMetricId === metric.id;
            const segments = 10;
            const filledSegments = Math.round(metric.score);
            const spanLastOnDesktop = metrics.length === 5 && metricIdx === 4 ? 'xl:col-span-2' : '';

            return (
              <div
                key={metric.id}
                onClick={() => setSelectedMetricId((prev) => (prev === metric.id ? null : metric.id))}
                className={`rounded-xl border p-3.5 space-y-2.5 transition-all cursor-pointer ${spanLastOnDesktop} ${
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

                <p className="text-[11.5px] leading-relaxed text-amber-50/90">
                  {metric.findings ?? metric.verdict}
                </p>

                {metric.physiologicalCause && (
                  <div className="pt-2 border-t border-white/10 text-[11px] leading-snug text-amber-200/75">
                    <span className="font-mono uppercase text-[9.5px] tracking-wider text-amber-300 mr-1.5">
                      Причина:
                    </span>
                    {metric.physiologicalCause}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Phase 2 Checkpoint Recovery Banner */}
      {phase2Missing && (
        <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 text-xs">
            <div className="font-mono uppercase tracking-wider text-amber-300 font-bold inline-flex items-center gap-1.5">
              {retryingPhase2 ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <AlertTriangle size={14} aria-hidden="true" />
              )}
              <span>
                {retryingPhase2
                  ? 'Выполняется Фаза 2: генерация протоколов исправления…'
                  : 'Чекпоинт Фазы 1 сохранён · Фаза 2 не завершена'}
              </span>
            </div>
            <p className="text-amber-100/85 leading-relaxed">
              {retryingPhase2
                ? 'Поток SSE активен — баллы и радар уже сохранены, формируется физиологический разбор.'
                : audit.phase2Error ?? 'Протокол исправления ещё не загружен. Нажмите кнопку, чтобы догрузить только Фазу 2 без потери данных.'}
            </p>
          </div>
          {onRetryPhase2 && !retryingPhase2 && (
            <button
              type="button"
              onClick={() => onRetryPhase2(audit)}
              className="ng-bio-btn px-4 py-2 text-xs font-bold shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <RefreshCw size={14} aria-hidden="true" />
              Догрузить протокол исправления
            </button>
          )}
        </div>
      )}

      {/* Deep Physiological Analysis (Phase 2) */}
      {audit.deepAnalysis && (
        <div className="space-y-3 pt-2 border-t border-amber-500/20">
          <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-emerald-300 inline-flex items-center gap-2">
            <Layers size={15} className="text-emerald-400" aria-hidden="true" />
            Глубокий физиологический разбор (Фаза 2)
          </h3>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {[
              { title: 'Кость vs Мягкие ткани', text: audit.deepAnalysis.boneVsFat, Icon: Bone, accent: 'text-[#FEF08A]' },
              { title: 'Этиология задержки жидкости', text: audit.deepAnalysis.fluidRetentionEtiology, Icon: Waves, accent: 'text-amber-300' },
              { title: 'Влияние осанки (FHP)', text: audit.deepAnalysis.postureImpact, Icon: UserCheck, accent: 'text-emerald-300' },
            ].map(({ title, text, Icon, accent }) => (
              <div key={title} className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 space-y-1.5">
                <div className={`inline-flex items-center gap-1.5 text-xs font-bold ${accent}`}>
                  <Icon size={14} aria-hidden="true" />
                  <span>{title}</span>
                </div>
                <p className="text-[12px] leading-relaxed text-amber-50/88">{text}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4-System Diagnostics (Cause -> Mechanism -> Fix) */}
      {audit.systemDiagnostics && audit.systemDiagnostics.length > 0 && (
        <div className="space-y-3 pt-2 border-t border-amber-500/20">
          <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-[#FEF08A] inline-flex items-center gap-2">
            <GitBranch size={15} className="text-amber-400" aria-hidden="true" />
            Диагностика по 4 системам (Причина → Механизм → Фикс)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {audit.systemDiagnostics.map((diag, idx) => (
              <div key={`${diag.system}-${idx}`} className="rounded-xl border border-amber-500/25 bg-[#18120C] p-3.5 space-y-2 text-[11.5px]">
                <div className="font-display text-xs font-extrabold text-emerald-300 uppercase tracking-wider">
                  {diag.system}
                </div>
                <div className="space-y-1.5 text-amber-50/88">
                  <div><span className="font-mono text-[10px] uppercase text-amber-300 mr-1.5">Причина:</span>{diag.cause}</div>
                  <div><span className="font-mono text-[10px] uppercase text-amber-300 mr-1.5">Механизм:</span>{diag.mechanism}</div>
                  <div className="pt-1 border-t border-white/10"><span className="font-mono text-[10px] uppercase text-emerald-300 mr-1.5">Фикс:</span>{diag.fix}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Ascend Blueprint (3D deficiency map, potential slider, delta tracker & grooming) */}
      <AscendBlueprintView
        audit={audit}
        previousAudit={previousAudit}
        photoUrl={photoUrl}
        landmarks={landmarks}
      />

      {/* Interactive Ascend Prescription */}
      {protocolSteps.length > 0 && (
        <div className="space-y-3 pt-3 border-t border-amber-500/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-emerald-300">
              Протоколы коррекции (Ascend Prescription)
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
                  className={`w-full h-full text-left flex items-start gap-2.5 rounded-xl border p-3.5 transition-colors cursor-pointer ${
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
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-xs font-bold text-white ${step.done ? 'line-through' : ''}`}>
                        {step.area}
                      </span>
                      {step.timeframe && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-400/40 bg-amber-500/10 font-mono text-[9.5px] font-bold text-amber-200">
                          <Clock size={10} aria-hidden="true" />
                          {step.timeframe}
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-amber-100/85">
                      {step.action}
                    </p>
                    {step.impact && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-400/40 bg-emerald-500/15 font-mono text-[10px] font-bold text-emerald-300">
                        <ShieldAlert size={11} aria-hidden="true" />
                        <span>Эффект: {step.impact}</span>
                      </div>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="text-[10.5px] font-mono text-amber-200/45 pt-2 border-t border-white/[0.07]">
        Оценка носит исключительно эстетический и бытовой характер (вода, питание, сон, осанка, лимфодренаж) и не является медицинским диагнозом.
      </div>
    </div>
  );
}
