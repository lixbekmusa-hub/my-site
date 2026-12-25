import type { HTMLAttributes, ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { DifficultyLevel } from '../../types';

interface ObsidianPanelProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  interactive?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PAD_MAP: Record<NonNullable<ObsidianPanelProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-7',
};

export function ObsidianPanel({
  children,
  interactive = false,
  padding = 'md',
  className = '',
  onMouseMove,
  ...rest
}: ObsidianPanelProps) {
  const handleMove: HTMLAttributes<HTMLDivElement>['onMouseMove'] = (e) => {
    if (interactive) {
      const rect = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
    }
    onMouseMove?.(e);
  };

  return (
    <div
      onMouseMove={handleMove}
      className={`obsidian-panel rounded-2xl ${interactive ? 'obsidian-card-interactive' : ''} ${PAD_MAP[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

interface SecurityAlertBannerProps {
  title?: string;
  children: ReactNode;
  tone?: 'amber' | 'cyan' | 'emerald';
}

export function SecurityAlertBanner({
  title,
  children,
  tone = 'amber',
}: SecurityAlertBannerProps) {
  const palette =
    tone === 'cyan'
      ? 'bg-cyan-500/[0.06] border-cyan-500/25 text-cyan-950 dark:text-cyan-100'
      : tone === 'emerald'
        ? 'bg-emerald-500/[0.06] border-emerald-500/25 text-emerald-950 dark:text-emerald-100'
        : 'bg-amber-500/[0.06] border-amber-500/25 text-amber-950 dark:text-amber-100';

  const iconColor =
    tone === 'cyan'
      ? 'text-cyan-600 dark:text-cyan-400'
      : tone === 'emerald'
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-amber-600 dark:text-amber-400';

  return (
    <div
      className={`rounded-2xl border backdrop-blur-md px-4 py-3.5 sm:px-5 sm:py-4 flex items-start gap-3.5 text-sm ${palette}`}
    >
      <ShieldAlert className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} aria-hidden="true" />
      <div className="space-y-0.5 min-w-0">
        {title && <div className="font-display text-xs font-semibold">{title}</div>}
        <div className="text-xs sm:text-[13px] leading-relaxed opacity-90">{children}</div>
      </div>
    </div>
  );
}

interface DifficultyTextProps {
  level: DifficultyLevel;
}

export function DifficultyText({ level }: DifficultyTextProps) {
  const cls =
    level === 'С нуля'
      ? 'text-emerald-700 dark:text-emerald-400'
      : level === 'Средний'
        ? 'text-cyan-700 dark:text-cyan-400'
        : 'text-violet-700 dark:text-violet-400';
  return <span className={`font-medium ${cls}`}>{level}</span>;
}

interface CircularProgressRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
}

export function CircularProgressRing({
  percent,
  size = 76,
  strokeWidth = 6,
  label,
}: CircularProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label ?? `Прогресс ${clamped}%`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id="ng-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#06B6D4" />
            <stop offset="100%" stopColor="#10B981" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-slate-200 dark:text-white/[0.08]"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#ng-ring-grad)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: 'stroke-dashoffset 450ms cubic-bezier(0.16, 1, 0.3, 1)',
            filter: clamped > 0 ? 'drop-shadow(0 0 6px rgba(6, 182, 212, 0.45))' : undefined,
          }}
        />
      </svg>
      <span className="absolute font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
        {clamped}%
      </span>
    </div>
  );
}

interface SegmentedTabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface SegmentedTabsProps<T extends string> {
  items: Array<SegmentedTabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
}

export function SegmentedTabs<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel,
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex flex-wrap items-center gap-1 p-1.5 rounded-2xl obsidian-panel w-fit max-w-full"
    >
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            role="tab"
            aria-selected={isActive}
            type="button"
            onClick={() => onChange(item.id)}
            className={`relative px-3.5 py-2 text-xs font-semibold rounded-xl transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
              isActive
                ? 'bg-cyan-600 text-white shadow-[0_0_20px_-4px_rgba(6,182,212,0.55)] dark:bg-cyan-400/15 dark:text-cyan-200 dark:ring-1 dark:ring-cyan-400/40'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/[0.05]'
            }`}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && item.count > 0 && (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  isActive
                    ? 'text-cyan-100 dark:text-cyan-300'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
