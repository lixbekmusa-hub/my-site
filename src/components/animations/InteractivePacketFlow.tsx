import { useMotionDisabled } from '../PortalMotion';
import { useEffect, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  Shield,
  ShieldAlert,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { CompactLesson } from '../../data/compactLessonTypes';

interface InteractivePacketFlowProps {
  section: CompactLesson['section'];
  steps: CompactLesson['steps'];
}

interface NodeDef {
  id: string;
  label: string;
  sub: string;
  x: number;
  y: number;
  kind: 'pc' | 'switch' | 'router' | 'firewall' | 'server';
}

const TOPO_BY_SECTION: Record<CompactLesson['section'], NodeDef[]> = {
  networks: [
    { id: 'n1', label: 'Host PC', sub: '192.168.10.10', x: 100, y: 112, kind: 'pc' },
    { id: 'n2', label: 'Switch', sub: 'VLAN 10 · L2', x: 280, y: 112, kind: 'switch' },
    { id: 'n3', label: 'Router', sub: '192.168.10.1', x: 460, y: 112, kind: 'router' },
    { id: 'n4', label: 'Server', sub: '10.20.30.50', x: 640, y: 112, kind: 'server' },
  ],
  cybersec: [
    { id: 'n1', label: 'Client', sub: 'Внешний узел', x: 100, y: 112, kind: 'pc' },
    { id: 'n2', label: 'Firewall', sub: 'ACL / IDS', x: 280, y: 112, kind: 'firewall' },
    { id: 'n3', label: 'Gateway', sub: 'NAT · Proxy', x: 460, y: 112, kind: 'router' },
    { id: 'n4', label: 'App Host', sub: '10.0.2.15:443', x: 640, y: 112, kind: 'server' },
  ],
  linux: [
    { id: 'n1', label: 'Shell', sub: 'User Space', x: 100, y: 112, kind: 'pc' },
    { id: 'n2', label: 'Kernel', sub: 'Syscall API', x: 280, y: 112, kind: 'firewall' },
    { id: 'n3', label: 'Service', sub: 'systemd / net', x: 460, y: 112, kind: 'router' },
    { id: 'n4', label: 'Storage', sub: 'FS / Logs', x: 640, y: 112, kind: 'server' },
  ],
  code: [
    { id: 'n1', label: 'Script', sub: 'Python / Go', x: 100, y: 112, kind: 'pc' },
    { id: 'n2', label: 'Transport', sub: 'SSH / HTTP', x: 280, y: 112, kind: 'switch' },
    { id: 'n3', label: 'Device', sub: 'API / CLI', x: 460, y: 112, kind: 'router' },
    { id: 'n4', label: 'Parser', sub: 'JSON / DB', x: 640, y: 112, kind: 'server' },
  ],
  devops: [
    { id: 'n1', label: 'Git Repo', sub: 'Commit / PR', x: 100, y: 112, kind: 'pc' },
    { id: 'n2', label: 'CI Runner', sub: 'Build & Test', x: 280, y: 112, kind: 'firewall' },
    { id: 'n3', label: 'Registry', sub: 'Image SHA', x: 460, y: 112, kind: 'router' },
    { id: 'n4', label: 'Cluster', sub: 'K8s / Edge', x: 640, y: 112, kind: 'server' },
  ],
};

const SPEEDS = [
  { label: '0.5x', ms: 4600 },
  { label: '1x', ms: 2800 },
  { label: '2x', ms: 1450 },
];

const LAYER_META: Record<
  CompactLesson['section'],
  { l2: string; l3: string; l4: string; tableTitle: string }
> = {
  networks: {
    l2: 'L2 · Ethernet MAC',
    l3: 'L3 · IPv4 / CIDR',
    l4: 'L4 · TCP/UDP Port',
    tableTitle: 'Выбор маршрута / правила',
  },
  cybersec: {
    l2: 'Источник · Trust',
    l3: 'Фильтр · Firewall',
    l4: 'Служба · Port/TLS',
    tableTitle: 'Правило защиты / журнал',
  },
  linux: {
    l2: 'Контекст · UID/GID',
    l3: 'Вызов · Kernel IPC',
    l4: 'Ресурс · FD / Socket',
    tableTitle: 'Последовательность обработки в ОС',
  },
  code: {
    l2: 'Вход · Args/Config',
    l3: 'Сессия · SSH/REST',
    l4: 'Выход · Struct/JSON',
    tableTitle: 'Этап выполнения пайплайна',
  },
  devops: {
    l2: 'Триггер · Branch',
    l3: 'Артефакт · Image',
    l4: 'Среда · Rollout',
    tableTitle: 'Состояние CI/CD и деплоя',
  },
};

export function InteractivePacketFlow({ section, steps }: InteractivePacketFlowProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const stopped = useMotionDisabled();
  const [playing, setPlaying] = useState(!stopped);

  useEffect(() => {
    if (stopped) setPlaying(false);
  }, [stopped]);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [mode, setMode] = useState<'defense' | 'alert'>('defense');

  const safeSteps = steps.length > 0 ? steps : [{ label: 'Старт', text: 'Обзор процесса.' }];
  const nodes = TOPO_BY_SECTION[section];
  const meta = LAYER_META[section];
  const clampedIdx = Math.min(stepIdx, safeSteps.length - 1);
  const activeStep = safeSteps[clampedIdx];
  const progressRatio =
    safeSteps.length <= 1 ? 1 : clampedIdx / (safeSteps.length - 1);

  const packetX = nodes[0].x + (nodes[nodes.length - 1].x - nodes[0].x) * progressRatio;
  const isBlockedInAlert = mode === 'alert' && clampedIdx === 1;
  const effectivePacketX = isBlockedInAlert ? nodes[1].x : packetX;

  useEffect(() => {
    setStepIdx(0);
  }, [steps]);

  useEffect(() => {
    if (!playing || safeSteps.length <= 1) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % safeSteps.length);
    }, SPEEDS[speedIdx].ms);
    return () => window.clearInterval(id);
  }, [playing, speedIdx, safeSteps.length]);

  const accentStroke = mode === 'alert' ? 'var(--ng-flame-mid)' : 'var(--ng-accent)';
  const accentFill = mode === 'alert' ? 'color-mix(in srgb,var(--ng-flame-mid) 18%,transparent)' : 'color-mix(in srgb,var(--ng-accent) 18%,transparent)';

  return (
    <div className="rounded-2xl border border-warm-200 dark:border-white/[0.08] bg-warm-50/90 dark:bg-[color:var(--ng-console)]/90 overflow-hidden shadow-[0_14px_40px_-14px_color-mix(in_srgb,var(--ng-ink)_50%,transparent)]">
      {/* Top glass control bar */}
      <div className="px-4 py-3 border-b border-warm-200 dark:border-white/[0.07] bg-white/80 dark:bg-warm-900/60 backdrop-blur-md flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-flame-600 text-white hover:bg-flame-500 dark:bg-flame-500 dark:text-warm-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Пауза' : 'Старт'}</span>
          </button>

          <button
            type="button"
            aria-label="Шаг назад"
            onClick={() => {
              setPlaying(false);
              setStepIdx((prev) => (prev - 1 + safeSteps.length) % safeSteps.length);
            }}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-warm-200 dark:border-white/[0.1] text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            aria-label="Шаг вперёд"
            onClick={() => {
              setPlaying(false);
              setStepIdx((prev) => (prev + 1) % safeSteps.length);
            }}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-warm-200 dark:border-white/[0.1] text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            aria-label="Сбросить"
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-warm-200 dark:border-white/[0.1] text-warm-500 dark:text-warm-400 hover:text-warm-900 dark:hover:text-warm-100 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Speed selector */}
          <div className="inline-flex items-center p-0.5 rounded-lg border border-warm-200 dark:border-white/[0.08] bg-warm-100 dark:bg-warm-950/80">
            {SPEEDS.map((sp, i) => (
              <button
                key={sp.label}
                type="button"
                onClick={() => setSpeedIdx(i)}
                className={`px-2 py-1 text-[11px] font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                  speedIdx === i
                    ? 'bg-white dark:bg-flame-500/20 text-flame-700 dark:text-flame-300'
                    : 'text-warm-500 dark:text-warm-400 hover:text-warm-800 dark:hover:text-warm-200'
                }`}
              >
                {sp.label}
              </button>
            ))}
          </div>

          {/* Defense / Attack inspection toggle */}
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'defense' ? 'alert' : 'defense'))}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'defense'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-flame-500/40 bg-flame-500/15 text-flame-700 dark:text-flame-300'
            }`}
          >
            {mode === 'defense' ? (
              <Shield className="w-3.5 h-3.5" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5" />
            )}
            <span>{mode === 'defense' ? 'Штатный поток' : 'Проверка блокировки'}</span>
          </button>
        </div>
      </div>

      {/* Interactive SVG Topology Stage */}
      <div className="p-4 sm:p-5 obsidian-grid">
        <svg
          viewBox="0 0 740 205"
          className="w-full h-auto block select-none"
          role="img"
          aria-label="Интерактивная схема прохождения шагов"
        >
          <defs>
            <linearGradient id="ng-wire-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={accentStroke} stopOpacity="0.25" />
              <stop offset="50%" stopColor={accentStroke} stopOpacity="0.85" />
              <stop offset="100%" stopColor="var(--ng-success)" stopOpacity="0.7" />
            </linearGradient>
            <filter id="ng-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Base wire */}
          <line
            x1={nodes[0].x}
            y1={112}
            x2={nodes[nodes.length - 1].x}
            y2={112}
            stroke="color-mix(in srgb,var(--ng-console-muted) 28%,transparent)"
            strokeWidth={3}
          />

          {/* Active animated wire */}
          <line
            x1={nodes[0].x}
            y1={112}
            x2={effectivePacketX}
            y2={112}
            stroke="url(#ng-wire-grad)"
            strokeWidth={3}
            className="animate-ng-dash"
            style={{ transition: 'x2 520ms cubic-bezier(0.16, 1, 0.3, 1)' }}
          />

          {/* Nodes */}
          {nodes.map((node, i) => {
            const isCurrent =
              i === Math.min(nodes.length - 1, Math.round(progressRatio * (nodes.length - 1)));
            const isReached =
              i <= Math.round(progressRatio * (nodes.length - 1)) && !(mode === 'alert' && i > 1);
            const ringColor =
              mode === 'alert' && i === 1
                ? 'var(--ng-flame-mid)'
                : isCurrent
                  ? 'var(--ng-accent)'
                  : isReached
                    ? 'var(--ng-success)'
                    : 'var(--ng-line)';

            return (
              <g
                key={node.id}
                onClick={() => {
                  setPlaying(false);
                  const targetStep = Math.min(
                    safeSteps.length - 1,
                    Math.round((i / (nodes.length - 1)) * (safeSteps.length - 1))
                  );
                  setStepIdx(targetStep);
                }}
                style={{ cursor: 'pointer' }}
              >
                {isCurrent && (
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={35}
                    fill={accentFill}
                    opacity={0.75}
                  />
                )}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={26}
                  fill="var(--ng-console-raised)"
                  stroke={ringColor}
                  strokeWidth={isCurrent ? 2.5 : 1.75}
                  filter={isCurrent ? 'url(#ng-glow)' : undefined}
                />
                {/* Minimal geometric glyph inside node */}
                {node.kind === 'pc' && (
                  <rect x={node.x - 9} y={node.y - 7} width={18} height={12} rx={2} fill="none" stroke={ringColor} strokeWidth={1.6} />
                )}
                {node.kind === 'switch' && (
                  <path d={`M${node.x - 9} ${node.y - 3} h18 M${node.x - 9} ${node.y + 3} h18`} stroke={ringColor} strokeWidth={1.8} strokeLinecap="round" />
                )}
                {node.kind === 'router' && (
                  <path d={`M${node.x - 8} ${node.y} h16 M${node.x} ${node.y - 8} v16`} stroke={ringColor} strokeWidth={1.8} strokeLinecap="round" />
                )}
                {node.kind === 'firewall' && (
                  <path d={`M${node.x} ${node.y - 10} l8 4 v6 c0 5 -4 8 -8 10 c-4 -2 -8 -5 -8 -10 v-6 z`} fill="none" stroke={ringColor} strokeWidth={1.7} />
                )}
                {node.kind === 'server' && (
                  <g fill="none" stroke={ringColor} strokeWidth={1.6}>
                    <rect x={node.x - 9} y={node.y - 9} width={18} height={6} rx={1.5} />
                    <rect x={node.x - 9} y={node.y + 1} width={18} height={6} rx={1.5} />
                  </g>
                )}

                <text
                  x={node.x}
                  y={node.y + 46}
                  textAnchor="middle"
                  className="fill-warm-900 dark:fill-warm-100"
                  style={{ fontSize: '12px', fontWeight: 700, fontFamily: 'var(--font-display)' }}
                >
                  {node.label}
                </text>
                <text
                  x={node.x}
                  y={node.y + 62}
                  textAnchor="middle"
                  className="fill-warm-500 dark:fill-warm-400"
                  style={{ fontSize: '10.5px', fontFamily: 'var(--font-mono)' }}
                >
                  {node.sub}
                </text>
              </g>
            );
          })}

          {/* Animated packet capsule */}
          <g
            style={{
              transform: `translate(${effectivePacketX}px, 50px)`,
              transition: 'transform 520ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <rect
              x={-48}
              y={-18}
              width={96}
              height={32}
              rx={10}
              fill={mode === 'alert' && isBlockedInAlert ? 'var(--ng-ink)' : 'var(--ng-ink)'}
              stroke={accentStroke}
              strokeWidth={1.75}
              filter="url(#ng-glow)"
            />
            <text
              x={0}
              y={2}
              textAnchor="middle"
              fill={mode === 'alert' && isBlockedInAlert ? 'var(--ng-flame-light)' : 'var(--ng-console-text)'}
              style={{ fontSize: '10.5px', fontWeight: 600, fontFamily: 'var(--font-mono)' }}
            >
              {isBlockedInAlert
                ? 'DROP · ACL'
                : `STEP 0${clampedIdx + 1}`}
            </text>
            <line x1={0} y1={14} x2={0} y2={35} stroke={accentStroke} strokeWidth={1.5} strokeDasharray="3 3" />
          </g>
        </svg>

        {/* Packet layers readout */}
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
          <div className="px-3 py-2 rounded-xl border border-warm-200 dark:border-white/[0.07] bg-white/80 dark:bg-warm-900/70 flex items-center justify-between gap-2">
            <span className="text-warm-500 dark:text-warm-400">{meta.l2}</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">OK</span>
          </div>
          <div className="px-3 py-2 rounded-xl border border-warm-200 dark:border-white/[0.07] bg-white/80 dark:bg-warm-900/70 flex items-center justify-between gap-2">
            <span className="text-warm-500 dark:text-warm-400">{meta.l3}</span>
            <span className={isBlockedInAlert ? 'text-flame-700 dark:text-flame-300 font-semibold' : 'text-flame-600 dark:text-flame-400 font-semibold'}>
              {isBlockedInAlert ? 'INSPECT' : 'ACTIVE'}
            </span>
          </div>
          <div className="px-3 py-2 rounded-xl border border-warm-200 dark:border-white/[0.07] bg-white/80 dark:bg-warm-900/70 flex items-center justify-between gap-2">
            <span className="text-warm-500 dark:text-warm-400">{meta.l4}</span>
            <span className="text-flame-600 dark:text-flame-400 font-semibold">
              {mode === 'alert' ? 'FILTER' : 'FLOW'}
            </span>
          </div>
        </div>
      </div>

      {/* Step table */}
      <div className="p-4 sm:p-5 border-t border-warm-200 dark:border-white/[0.07] bg-white/60 dark:bg-warm-950/60 space-y-3">
        <div className="text-xs font-semibold text-warm-600 dark:text-warm-400">
          {meta.tableTitle}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {safeSteps.map((s, idx) => {
            const active = idx === clampedIdx;
            return (
              <button
                key={s.label}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setStepIdx(idx);
                }}
                className={`text-left p-3 rounded-xl border transition-all duration-150 cursor-pointer ${
                  active
                    ? mode === 'alert' && idx === 1
                      ? 'border-flame-500/50 bg-flame-500/10 text-flame-950 dark:text-flame-100'
                      : 'border-flame-500/50 bg-flame-500/10 text-warm-900 dark:text-flame-50 shadow-[0_0_20px_-8px_color-mix(in_srgb,var(--ng-accent)_55%,transparent)]'
                    : 'border-warm-200 dark:border-white/[0.06] bg-white/60 dark:bg-warm-900/40 text-warm-600 dark:text-warm-400 hover:border-warm-300 dark:hover:border-white/[0.15]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <span className="font-mono text-flame-600 dark:text-flame-400 tabular-nums">
                    0{idx + 1}
                  </span>
                  <span>{s.label}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed opacity-90">{s.text}</p>
              </button>
            );
          })}
        </div>
        {isBlockedInAlert && (
          <div className="text-xs text-flame-700 dark:text-flame-300 font-medium">
            Учебный режим проверки: на шаге фильтрации политика безопасности останавливает подозрительный или неразрешённый запрос до попадания во внутренний узел.
          </div>
        )}
        {!activeStep && null}
      </div>
    </div>
  );
}
