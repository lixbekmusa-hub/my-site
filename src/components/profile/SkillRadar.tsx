import { useState } from 'react';
import type { BodySkillAxis } from '../health/healthStorage';
import type { SkillAxis } from './profileStorage';

interface SkillRadarProps {
  axes: readonly SkillAxis[];
  bodyAxes?: readonly BodySkillAxis[];
}

type RadarMode = 'dual' | 'mind' | 'body';

const SIZE = 328;
const CENTER = SIZE / 2;
const RADIUS = 98;
const LEVELS = [0.25, 0.5, 0.75, 1];

function pointAt(index: number, total: number, scale: number, radius = RADIUS): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index / total) * Math.PI * 2;
  return {
    x: CENTER + Math.cos(angle) * radius * scale,
    y: CENTER + Math.sin(angle) * radius * scale,
  };
}

function polygonPoints(values: readonly number[], radius = RADIUS): string {
  return values
    .map((val, i) => {
      const p = pointAt(i, values.length, Math.max(0.06, Math.min(1, val)), radius);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');
}

interface ActiveDatum {
  kind: 'mind' | 'body';
  label: string;
  hint: string;
  stat: string;
}

export function SkillRadar({ axes, bodyAxes }: SkillRadarProps) {
  const hasBody = Boolean(bodyAxes && bodyAxes.length === axes.length);
  const [mode, setMode] = useState<RadarMode>(hasBody ? 'dual' : 'mind');
  const [hovered, setHovered] = useState<ActiveDatum | null>(null);
  const count = axes.length;

  const showMind = mode === 'dual' || mode === 'mind';
  const showBody = hasBody && (mode === 'dual' || mode === 'body');

  const mindRadius = mode === 'dual' ? RADIUS * 0.86 : RADIUS;
  const bodyRadius = mode === 'dual' ? RADIUS * 1.06 : RADIUS;

  const mindPolygon = polygonPoints(axes.map((a) => a.value / 100), mindRadius);
  const bodyPolygon = hasBody
    ? polygonPoints(bodyAxes!.map((b) => b.value / 100), bodyRadius)
    : '';

  return (
    <div className="space-y-3.5">
      {hasBody && (
        <div className="flex items-center justify-center gap-1.5" role="group" aria-label="Слой радара навыков">
          {([
            { id: 'dual', label: 'Разум + Тело' },
            { id: 'mind', label: 'Разум' },
            { id: 'body', label: 'Тело' },
          ] as const).map((btn) => (
            <button
              key={btn.id}
              type="button"
              aria-pressed={mode === btn.id}
              onClick={() => setMode(btn.id)}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer transition-colors ${
                mode === btn.id
                  ? btn.id === 'body'
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-700 dark:text-emerald-200'
                    : btn.id === 'dual'
                      ? 'border-amber-400 bg-amber-500/20 text-flame-700 dark:text-amber-100'
                      : 'border-amber-400 bg-amber-500/20 text-flame-700 dark:text-amber-200'
                  : 'border-warm-300 dark:border-white/10 text-warm-600 dark:text-amber-200/70'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      )}

      <div className="relative mx-auto w-full max-w-[350px]">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label="Двойной радар навыков Разум и Тело"
        >
          <defs>
            <radialGradient id="ng-radar-fill" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFE45C" stopOpacity="0.48" />
              <stop offset="70%" stopColor="#F59E0B" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#FF7A00" stopOpacity="0.14" />
            </radialGradient>
            <radialGradient id="ng-bio-radar-fill" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#34D399" stopOpacity="0.26" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0.09" />
            </radialGradient>
          </defs>

          {/* Grid rings */}
          {LEVELS.map((level) => (
            <polygon
              key={level}
              points={polygonPoints(Array.from({ length: count }, () => level), bodyRadius)}
              fill="none"
              stroke="currentColor"
              strokeWidth={level === 1 ? 1.2 : 0.8}
              className="text-warm-300 dark:text-amber-500/20"
            />
          ))}

          {/* Spokes */}
          {axes.map((axis, i) => {
            const outer = pointAt(i, count, 1, bodyRadius);
            return (
              <line
                key={axis.id}
                x1={CENTER}
                y1={CENTER}
                x2={outer.x}
                y2={outer.y}
                stroke="currentColor"
                strokeWidth="0.9"
                className="text-warm-300 dark:text-amber-500/20"
              />
            );
          })}

          {/* Outer Emerald Body Polygon */}
          {showBody && (
            <polygon
              points={bodyPolygon}
              fill="url(#ng-bio-radar-fill)"
              stroke="#10B981"
              strokeWidth="2.1"
              strokeDasharray={mode === 'dual' ? '5 3' : undefined}
              strokeLinejoin="round"
              style={{
                filter: 'drop-shadow(0 0 8px rgba(16, 185, 129, 0.35))',
                transition: 'all 320ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            />
          )}

          {/* Inner Amber Mind Polygon */}
          {showMind && (
            <polygon
              points={mindPolygon}
              fill="url(#ng-radar-fill)"
              stroke="#F59E0B"
              strokeWidth="2.2"
              strokeLinejoin="round"
              style={{
                filter: 'drop-shadow(0 0 8px rgba(245, 158, 11, 0.35))',
                transition: 'all 320ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            />
          )}

          {/* Vertices & labels */}
          {axes.map((axis, i) => {
            const bAxis = bodyAxes?.[i];
            const labelPoint = pointAt(i, count, 1.24, bodyRadius);
            const anchor =
              Math.abs(labelPoint.x - CENTER) < 18
                ? 'middle'
                : labelPoint.x > CENTER
                  ? 'start'
                  : 'end';
            const displayLabel = mode === 'body' && bAxis ? bAxis.shortLabel : axis.shortLabel;
            const mindPt = pointAt(i, count, Math.max(0.06, axis.value / 100), mindRadius);
            const bodyPt = bAxis
              ? pointAt(i, count, Math.max(0.06, bAxis.value / 100), bodyRadius)
              : mindPt;

            return (
              <g key={axis.id}>
                {showBody && bAxis && (
                  <g
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      setHovered({ kind: 'body', label: bAxis.label, hint: bAxis.hint, stat: `${bAxis.detail} · ${bAxis.value}%` })
                    }
                    onMouseLeave={() => setHovered(null)}
                    onClick={() =>
                      setHovered({ kind: 'body', label: bAxis.label, hint: bAxis.hint, stat: `${bAxis.detail} · ${bAxis.value}%` })
                    }
                    tabIndex={0}
                    role="button"
                    aria-label={`${bAxis.label}: ${bAxis.value}%`}
                    onFocus={() =>
                      setHovered({ kind: 'body', label: bAxis.label, hint: bAxis.hint, stat: `${bAxis.detail} · ${bAxis.value}%` })
                    }
                    onBlur={() => setHovered(null)}
                  >
                    <circle cx={bodyPt.x} cy={bodyPt.y} r={11} fill="transparent" />
                    <circle cx={bodyPt.x} cy={bodyPt.y} r={4.5} fill="#34D399" stroke="#0B1612" strokeWidth="1.5" />
                  </g>
                )}

                {showMind && (
                  <g
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      setHovered({ kind: 'mind', label: axis.label, hint: axis.hint, stat: `${axis.completed} / ${axis.total} · ${axis.value}%` })
                    }
                    onMouseLeave={() => setHovered(null)}
                    onClick={() =>
                      setHovered({ kind: 'mind', label: axis.label, hint: axis.hint, stat: `${axis.completed} / ${axis.total} · ${axis.value}%` })
                    }
                    tabIndex={0}
                    role="button"
                    aria-label={`${axis.label}: ${axis.value}%`}
                    onFocus={() =>
                      setHovered({ kind: 'mind', label: axis.label, hint: axis.hint, stat: `${axis.completed} / ${axis.total} · ${axis.value}%` })
                    }
                    onBlur={() => setHovered(null)}
                  >
                    <circle cx={mindPt.x} cy={mindPt.y} r={11} fill="transparent" />
                    <circle cx={mindPt.x} cy={mindPt.y} r={4.5} fill="#FFC400" stroke="#1A130C" strokeWidth="1.5" />
                  </g>
                )}

                <text
                  x={labelPoint.x}
                  y={labelPoint.y + (labelPoint.y < CENTER ? -2 : 6)}
                  textAnchor={anchor}
                  className={`text-[10.5px] font-semibold ${
                    mode === 'body'
                      ? 'fill-emerald-700 dark:fill-emerald-200'
                      : 'fill-warm-700 dark:fill-amber-100/85'
                  }`}
                >
                  {displayLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Live legend & detail strip */}
      <div className="min-h-[3.5rem] px-3.5 py-2.5 rounded-xl border border-warm-200 dark:border-amber-500/20 bg-warm-100/70 dark:bg-[#18120B]/80 flex flex-wrap items-center justify-between gap-2 text-xs">
        {hovered ? (
          <>
            <div className="min-w-0">
              <div className={`font-semibold ${hovered.kind === 'body' ? 'text-emerald-700 dark:text-emerald-300' : 'text-warm-900 dark:text-amber-100'}`}>
                {hovered.label}
              </div>
              <div className="text-warm-600 dark:text-amber-200/70">{hovered.hint}</div>
            </div>
            <div className={`font-mono font-semibold tabular-nums shrink-0 ${hovered.kind === 'body' ? 'text-emerald-700 dark:text-emerald-300' : 'text-flame-700 dark:text-amber-300'}`}>
              {hovered.stat}
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-warm-600 dark:text-amber-200/75">
            {showMind && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" aria-hidden="true" />
                Разум (учёба)
              </span>
            )}
            {showBody && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" aria-hidden="true" />
                Тело (BioGuard)
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
