import { useMotionDisabled } from './PortalMotion';
import { useSettings } from '../context/SettingsContext';
import { useEffect, useRef, useState } from 'react';
import { ScanLine } from 'lucide-react';

function colorWithAlpha(hex: string, alpha: number) {
  return `${hex}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`;
}

interface TopoNode {
  id: string;
  label: string;
  ip: string;
  role: string;
  nx: number; // normalized 0..1
  ny: number;
  kind: 'router' | 'guard' | 'workstation' | 'laptop' | 'printer' | 'guest';
}

interface Packet {
  fromIdx: number;
  toIdx: number;
  t: number;
  speed: number;
  color: string;
}

const NODES: TopoNode[] = [
  { id: 'router', label: 'Keenetic', ip: '192.168.1.1', role: 'Шлюз · 53/80/443', nx: 0.5, ny: 0.5, kind: 'router' },
  { id: 'guard', label: 'NetGuard Pi', ip: '192.168.1.12', role: 'Монитор · SQLite', nx: 0.22, ny: 0.24, kind: 'guard' },
  { id: 'ws', label: 'Workstation', ip: '192.168.1.18', role: 'Доверенное', nx: 0.8, ny: 0.24, kind: 'workstation' },
  { id: 'laptop', label: 'MacBook Dev', ip: '192.168.1.24', role: 'Доверенное', nx: 0.2, ny: 0.78, kind: 'laptop' },
  { id: 'printer', label: 'HP Printer', ip: '192.168.1.40', role: 'Порт 445 SMB', nx: 0.79, ny: 0.76, kind: 'printer' },
  { id: 'guest', label: 'New Host', ip: '192.168.1.97', role: 'Случайный MAC', nx: 0.5, ny: 0.14, kind: 'guest' },
];

const EDGES: Array<[number, number]> = [
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [0, 5],
];

export function NetworkHeroCanvas() {
  const motionDisabled = useMotionDisabled();
  const { canvasFps, theme } = useSettings();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scanPulseRef = useRef<number>(-1);
  const hoveredRef = useRef<number>(-1);
  const [hoveredNode, setHoveredNode] = useState<TopoNode | null>(null);
  const [scanTick, setScanTick] = useState(0);

  const triggerScan = () => {
    scanPulseRef.current = 0;
    setScanTick((c) => c + 1);
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const styles = getComputedStyle(canvas);
    const color = (name: string) => styles.getPropertyValue(`--ng-${name}`).trim();
    const gold = color('accent');
    const orange = color('flame-hot');
    const light = color('flame-light');
    const muted = color('console-muted');
    const nodeBackground = color('console');
    const pale = color('console-text');
    let pointer: { x: number; y: number } | null = null;
    const sparks = Array.from({ length: 35 }, (_, index) => ({
      x: Math.random(),
      y: Math.random(),
      speed: .0012 + Math.random() * .004,
      phase: index * 1.7,
    }));
    let tick = 0;
    let frameId = 0;
    let width = 0;
    let height = 0;

    const packets: Packet[] = EDGES.flatMap(([a, b], idx) => [
      {
        fromIdx: a,
        toIdx: b,
        t: (idx * 0.21) % 1,
        speed: 0.0045 + idx * 0.0007,
        color: b === 5 ? orange : b === 1 ? gold : light,
      },
      {
        fromIdx: b,
        toIdx: a,
        t: ((idx * 0.21) + 0.5) % 1,
        speed: 0.0038 + idx * 0.0006,
        color: b === 5 ? orange : gold,
      },
    ]);

    const MAX_CANVAS_DIM = 4096;
    let lastDpr = 0;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextWidth = Math.max(1, Math.min(MAX_CANVAS_DIM, Math.round(rect.width)));
      const nextHeight = Math.max(280, Math.min(MAX_CANVAS_DIM, Math.round(rect.height)));
      const pixelWidth = Math.min(MAX_CANVAS_DIM, Math.round(nextWidth * dpr));
      const pixelHeight = Math.min(MAX_CANVAS_DIM, Math.round(nextHeight * dpr));
      if (
        nextWidth === width &&
        nextHeight === height &&
        dpr === lastDpr &&
        canvas.width === pixelWidth &&
        canvas.height === pixelHeight
      ) {
        return;
      }
      width = nextWidth;
      height = nextHeight;
      lastDpr = dpr;
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
      redraw();
    };

    const getPointerNode = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      for (let i = 0; i < NODES.length; i += 1) {
        const px = NODES[i].nx * width;
        const py = NODES[i].ny * height;
        const dist = Math.hypot(mx - px, my - py);
        if (dist <= 34) return i;
      }
      return -1;
    };

    const handleMove = (e: PointerEvent) => {
      const idx = getPointerNode(e.clientX, e.clientY);
      const rect = canvas.getBoundingClientRect();
      pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      hoveredRef.current = idx;
      if (motionDisabled) redraw();
      setHoveredNode(idx >= 0 ? NODES[idx] : null);
      canvas.style.cursor = idx >= 0 ? 'pointer' : 'default';
    };

    const handleLeave = () => {
      pointer = null;
      hoveredRef.current = -1;
      if (motionDisabled) redraw();
      setHoveredNode(null);
    };

    const handleClick = () => {
      scanPulseRef.current = 0;
      if (motionDisabled) redraw();
    };

    canvas.addEventListener('pointermove', handleMove);
    canvas.addEventListener('pointerleave', handleLeave);
    canvas.addEventListener('click', handleClick);

    let autoPulseTimer = 0;
    let lastDrawAt = 0;
    const minFrameMs = canvasFps === 30 ? 32 : 0;

    const draw = (timestamp = 0) => {
      frameId = 0;
      if (document.hidden || width <= 0 || height <= 0) return;
      if (!motionDisabled && minFrameMs > 0 && timestamp > 0 && timestamp - lastDrawAt < minFrameMs) {
        frameId = requestAnimationFrame(draw);
        return;
      }
      lastDrawAt = timestamp;
      tick += 1;
      ctx.clearRect(0, 0, width, height);

      // Sparse manga screen tone behind the topology.
      ctx.fillStyle = muted;
      ctx.globalAlpha = .17;
      for (let x = 10; x < width; x += 15) {
        for (let y = 10; y < height; y += 15) ctx.fillRect(x, y, 1.5, 1.5);
      }
      ctx.globalAlpha = 1;

      // Auto-trigger gentle scan ring every ~5s
      if (!motionDisabled) {
        autoPulseTimer += 1;
        if (autoPulseTimer > 310 && scanPulseRef.current < 0) {
          scanPulseRef.current = 0;
          autoPulseTimer = 0;
        }
      }

      const cx = NODES[0].nx * width;
      const cy = NODES[0].ny * height;
      const maxRadius = Math.hypot(width, height) * 0.5;

      // Scan wave ring
      if (scanPulseRef.current >= 0) {
        const radius = (motionDisabled ? .55 : scanPulseRef.current) * maxRadius;
        const alpha = Math.max(0, 1 - scanPulseRef.current);
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = colorWithAlpha(gold, alpha * 0.55);
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, radius * 0.92, 0, Math.PI * 2);
        ctx.strokeStyle = colorWithAlpha(gold, alpha * 0.16);
        ctx.lineWidth = 1;
        ctx.stroke();

        scanPulseRef.current += motionDisabled ? 1 : 0.012;
        if (scanPulseRef.current >= 1) {
          scanPulseRef.current = -1;
        }
      }

      // Edges
      for (const [a, b] of EDGES) {
        const nA = NODES[a];
        const nB = NODES[b];
        const x1 = nA.nx * width;
        const y1 = nA.ny * height;
        const x2 = nB.nx * width;
        const y2 = nB.ny * height;

        const isHighlighted = hoveredRef.current === a || hoveredRef.current === b;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        if (nB.kind === 'guest') {
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = isHighlighted ? colorWithAlpha(orange, 0.85) : colorWithAlpha(orange, 0.38);
        } else {
          ctx.setLineDash([]);
          ctx.strokeStyle = isHighlighted ? colorWithAlpha(gold, 0.8) : colorWithAlpha(muted, 0.28);
        }
        ctx.lineWidth = isHighlighted ? 2 : 1.25;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Animated data packets
      if (!motionDisabled) {
        for (const p of packets) {
          p.t = (p.t + p.speed) % 1;
          const nA = NODES[p.fromIdx];
          const nB = NODES[p.toIdx];
          const px = (nA.nx + (nB.nx - nA.nx) * p.t) * width;
          const py = (nA.ny + (nB.ny - nA.ny) * p.t) * height;

          ctx.beginPath();
          ctx.arc(px, py, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = p.color;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(px, py, 7, 0, Math.PI * 2);
          ctx.fillStyle = p.color === orange
            ? colorWithAlpha(orange, 0.22)
            : p.color === light
              ? colorWithAlpha(light, 0.2)
              : colorWithAlpha(gold, 0.22);
          ctx.fill();
        }
      }

      if (!motionDisabled) {
        const count = width < 520 ? 14 : sparks.length;
        for (let i = 0; i < count; i += 1) {
          const spark = sparks[i];
          spark.y -= spark.speed;
          if (spark.y < -.06) spark.y = 1.06;
          const x = spark.x * width;
          const y = spark.y * height;
          const sway = Math.sin(tick * .032 + spark.phase) * 14;
          const dx = pointer ? x - pointer.x : 0;
          const dy = pointer ? y - pointer.y : 0;
          const repulsion = pointer ? Math.max(0, 1 - Math.hypot(dx, dy) / 105) : 0;
          const px = x + sway + dx * repulsion * .85;
          ctx.globalAlpha = .28 + repulsion * .58;
          ctx.strokeStyle = i % 3 === 0 ? orange : gold;
          ctx.lineWidth = i % 3 === 0 ? 2 : 1;
          ctx.beginPath();
          ctx.moveTo(px, y);
          ctx.quadraticCurveTo(px - sway * .35, y + 7, px - sway * .55, y + 16 + repulsion * 12);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Nodes
      for (let i = 0; i < NODES.length; i += 1) {
        const node = NODES[i];
        const x = node.nx * width;
        const y = node.ny * height;
        const hovered = hoveredRef.current === i;
        const radius = node.kind === 'router' ? 24 : node.kind === 'guard' ? 20 : 16;

        const accent =
          node.kind === 'guest'
            ? orange
            : node.kind === 'guard' || node.kind === 'router'
              ? gold
              : light;

        // Outer halo
        if (hovered || node.kind === 'router' || node.kind === 'guard') {
          ctx.beginPath();
          ctx.arc(x, y, radius + (hovered ? 10 : 6), 0, Math.PI * 2);
          ctx.fillStyle = node.kind === 'guest'
            ? colorWithAlpha(orange, 0.14)
            : colorWithAlpha(gold, 0.12);
          ctx.fill();
        }

        // Body
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = nodeBackground;
        ctx.fill();
        ctx.lineWidth = hovered ? 2.5 : 1.75;
        ctx.strokeStyle = accent;
        ctx.stroke();

        // Inner dot / mark
        ctx.beginPath();
        ctx.arc(x, y, node.kind === 'router' ? 5 : 4, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();

        // Label
        ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = pale;
        const labelY = node.ny < 0.2 ? y + radius + 18 : y + radius + 16;
        ctx.fillText(node.label, x, labelY);

        ctx.font = '400 10.5px "JetBrains Mono", monospace';
        ctx.fillStyle = muted;
        ctx.fillText(node.ip, x, labelY + 14);
      }

      if (!motionDisabled) frameId = requestAnimationFrame(draw);
    };

    function redraw() {
      cancelAnimationFrame(frameId);
      draw();
    }

    let resizeFrameId = 0;
    const scheduleResize = () => {
      if (resizeFrameId) return;
      resizeFrameId = window.requestAnimationFrame(() => {
        resizeFrameId = 0;
        resize();
      });
    };

    const resizeObserver = new ResizeObserver(scheduleResize);
    resizeObserver.observe(container);
    document.addEventListener('visibilitychange', redraw);
    resize();

    return () => {
      window.cancelAnimationFrame(frameId);
      window.cancelAnimationFrame(resizeFrameId);
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', redraw);
      canvas.removeEventListener('pointermove', handleMove);
      canvas.removeEventListener('pointerleave', handleLeave);
      canvas.removeEventListener('click', handleClick);
    };
  }, [scanTick, motionDisabled, canvasFps, theme]);

  return (
    <div className="relative h-full min-h-[340px] rounded-2xl border border-warm-200/80 dark:border-white/[0.1] bg-[color:var(--ng-console)] overflow-hidden flex flex-col shadow-[0_18px_48px_-16px_var(--ng-border)]">
      <div className="px-4 py-3 border-b border-white/[0.07] bg-[color:var(--ng-console-raised)]/85 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="hidden sm:flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-flame-400/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
          </div>
          <div className="text-xs font-mono text-[color:var(--ng-console-muted)] tabular-nums truncate">
            192.168.1.0/24 · {hoveredNode ? `${hoveredNode.label} (${hoveredNode.role})` : 'Наведите на узел или нажмите скан'}
          </div>
        </div>
        <button
          type="button"
          onClick={triggerScan}
          className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg border border-flame-400/40 bg-flame-500/10 text-flame-300 hover:bg-flame-500/20 shadow-[0_0_16px_-6px_var(--ng-display-shadow)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <ScanLine className="w-3.5 h-3.5" />
          <span>Импульс скана</span>
        </button>
      </div>
      <div
        ref={containerRef}
        className="relative w-full min-w-0 flex-1 min-h-[335px] max-sm:min-h-[290px] overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          aria-label="Интерактивная анимация локальной сети NetGuard"
          className="absolute inset-0 w-full h-full block"
        />
      </div>
    </div>
  );
}
