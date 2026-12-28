import { useState } from 'react';
import type { SkillAxis } from './profileStorage';

interface SkillRadarProps {
  axes: readonly SkillAxis[];
}

const SIZE = 320;
const CENTER = SIZE / 2;
const RADIUS = 104;
const LEVELS = [0.25, 0.5, 0.75, 1];

function pointAt(index: number, total: number, scale: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index / total) * Math.PI * 2;
  return {
    x: CENTER + Math.cos(angle) * RADIUS * scale,
    y: CENTER + Math.sin(angle) * RADIUS * scale,
  };
}

function polygonPoints(values: readonly number[]): string {
  return values
    .map((val, i) => {
      const p = pointAt(i, values.length, Math.max(0.06, Math.min(1, val)));
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');
}

export function SkillRadar({ axes }: SkillRadarProps) {
  const [hovered, setHovered] = useState<SkillAxis | null>(null);
  const count = axes.length;
  const dataPolygon = polygonPoints(axes.map((a) => a.value / 100));

  return (
    <div className="space-y-4">
      <div className="relative mx-auto w-full max-w-[340px]">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label="Радар боевых навыков по шести направлениям"
        >
          <defs>
            <radialGradient id="ng-radar-fill" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFE45C" stopOpacity="0.48" />
              <stop offset="70%" stopColor="#F59E0B" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#FF7A00" stopOpacity="0.14" />
            </radialGradient>
          </defs>

          {/* Concentric hexagon grid rings */}
          {LEVELS.map((level) => (
            <polygon
              key={level}
              points={polygonPoints(Array.from({ length: count }, () => level))}
              fill="none"
              stroke="currentColor"
              strokeWidth={level === 1 ? 1.2 : 0.8}
              className="text-warm-300 dark:text-amber-500/20"
            />
          ))}

          {/* Spokes */}
          {axes.map((axis, i) => {
            const outer = pointAt(i, count, 1);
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

          {/* Value polygon */}
          <polygon
            points={dataPolygon}
            fill="url(#ng-radar-fill)"
            stroke="#F59E0B"
            strokeWidth="2.2"
            strokeLinejoin="round"
            style={{
              filter: 'drop-shadow(0 0 8px rgba(245, 158, 11, 0.35))',
              transition: 'all 320ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          />

          {/* Interactive axis vertices & labels */}
          {axes.map((axis, i) => {
            const valuePoint = pointAt(i, count, Math.max(0.06, axis.value / 100));
            const labelPoint = pointAt(i, count, 1.25);
            const active = hovered?.id === axis.id;
            const anchor =
              Math.abs(labelPoint.x - CENTER) < 18
                ? 'middle'
                : labelPoint.x > CENTER
                  ? 'start'
                  : 'end';

            return (
              <g
                key={axis.id}
                className="cursor-pointer"
                onMouseEnter={() => setHovered(axis)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => setHovered((prev) => (prev?.id === axis.id ? null : axis))}
                tabIndex={0}
                role="button"
                aria-label={`${axis.label}: ${axis.completed} из ${axis.total} (${axis.value}%)`}
                onFocus={() => setHovered(axis)}
                onBlur={() => setHovered(null)}
              >
                <circle cx={valuePoint.x} cy={valuePoint.y} r={active ? 16 : 12} fill="transparent" />
                <circle
                  cx={valuePoint.x}
                  cy={valuePoint.y}
                  r={active ? 6.5 : 4.8}
                  fill={active ? '#FEF08A' : '#FFC400'}
                  stroke="#1A130C"
                  strokeWidth="1.5"
                />
                <text
                  x={labelPoint.x}
                  y={labelPoint.y + (labelPoint.y < CENTER ? -2 : 6)}
                  textAnchor={anchor}
                  className={`text-[11px] font-semibold transition-colors ${
                    active
                      ? 'fill-flame-700 dark:fill-amber-200'
                      : 'fill-warm-700 dark:fill-amber-100/80'
                  }`}
                >
                  {axis.shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Live axis detail strip */}
      <div className="min-h-[3.25rem] px-3.5 py-2.5 rounded-xl border border-warm-200 dark:border-amber-500/20 bg-warm-100/70 dark:bg-[#18120B]/80 flex flex-wrap items-center justify-between gap-2 text-xs">
        {hovered ? (
          <>
            <div className="min-w-0">
              <div className="font-semibold text-warm-900 dark:text-amber-100">
                {hovered.label}
              </div>
              <div className="text-warm-600 dark:text-amber-200/70">{hovered.hint}</div>
            </div>
            <div className="font-mono font-semibold text-flame-700 dark:text-amber-300 tabular-nums shrink-0">
              {hovered.completed} / {hovered.total} · {hovered.value}%
            </div>
          </>
        ) : (
          <p className="text-warm-600 dark:text-amber-200/70">
            Наведите или нажмите на вершину, чтобы увидеть закрытые уроки и вопросы по оси.
          </p>
        )}
      </div>
    </div>
  );
}
