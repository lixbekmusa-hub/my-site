import { useEffect, useRef, useState } from 'react';
import { ScanLine } from 'lucide-react';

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
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frameId = 0;
    let width = 0;
    let height = 0;

    const packets: Packet[] = EDGES.flatMap(([a, b], idx) => [
      {
        fromIdx: a,
        toIdx: b,
        t: (idx * 0.21) % 1,
        speed: 0.0045 + idx * 0.0007,
        color: b === 5 ? '#f59e0b' : b === 1 ? '#38bdf8' : '#34d399',
      },
      {
        fromIdx: b,
        toIdx: a,
        t: ((idx * 0.21) + 0.5) % 1,
        speed: 0.0038 + idx * 0.0006,
        color: b === 5 ? '#f59e0b' : '#38bdf8',
      },
    ]);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(300, rect.width);
      height = Math.max(280, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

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
      hoveredRef.current = idx;
      setHoveredNode(idx >= 0 ? NODES[idx] : null);
      canvas.style.cursor = idx >= 0 ? 'pointer' : 'default';
    };

    const handleLeave = () => {
      hoveredRef.current = -1;
      setHoveredNode(null);
    };

    const handleClick = () => {
      scanPulseRef.current = 0;
    };

    canvas.addEventListener('pointermove', handleMove);
    canvas.addEventListener('pointerleave', handleLeave);
    canvas.addEventListener('click', handleClick);

    let autoPulseTimer = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);

      // Subtle architectural grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      const step = 36;
      for (let x = step; x < width; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = step; y < height; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Auto-trigger gentle scan ring every ~5s
      if (!prefersReduced) {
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
        const radius = scanPulseRef.current * maxRadius;
        const alpha = Math.max(0, 1 - scanPulseRef.current);
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(56, 189, 248, ${alpha * 0.55})`;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, radius * 0.92, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(56, 189, 248, ${alpha * 0.16})`;
        ctx.lineWidth = 1;
        ctx.stroke();

        scanPulseRef.current += 0.012;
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
          ctx.strokeStyle = isHighlighted ? 'rgba(245, 158, 11, 0.85)' : 'rgba(245, 158, 11, 0.38)';
        } else {
          ctx.setLineDash([]);
          ctx.strokeStyle = isHighlighted ? 'rgba(56, 189, 248, 0.8)' : 'rgba(148, 163, 184, 0.28)';
        }
        ctx.lineWidth = isHighlighted ? 2 : 1.25;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Animated data packets
      if (!prefersReduced) {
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
          ctx.fillStyle = p.color === '#f59e0b'
            ? 'rgba(245, 158, 11, 0.22)'
            : p.color === '#34d399'
              ? 'rgba(52, 211, 153, 0.2)'
              : 'rgba(56, 189, 248, 0.22)';
          ctx.fill();
        }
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
            ? '#f59e0b'
            : node.kind === 'guard' || node.kind === 'router'
              ? '#38bdf8'
              : '#34d399';

        // Outer halo
        if (hovered || node.kind === 'router' || node.kind === 'guard') {
          ctx.beginPath();
          ctx.arc(x, y, radius + (hovered ? 10 : 6), 0, Math.PI * 2);
          ctx.fillStyle = node.kind === 'guest'
            ? 'rgba(245, 158, 11, 0.14)'
            : 'rgba(56, 189, 248, 0.12)';
          ctx.fill();
        }

        // Body
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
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
        ctx.fillStyle = '#e2e8f0';
        const labelY = node.ny < 0.2 ? y + radius + 18 : y + radius + 16;
        ctx.fillText(node.label, x, labelY);

        ctx.font = '400 10.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(node.ip, x, labelY + 14);
      }

      if (!prefersReduced) {
        frameId = window.requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointermove', handleMove);
      canvas.removeEventListener('pointerleave', handleLeave);
      canvas.removeEventListener('click', handleClick);
    };
  }, [scanTick]);

  return (
    <div className="relative h-full min-h-[340px] rounded-2xl border border-slate-200/80 dark:border-white/[0.1] bg-[#0B0F17] overflow-hidden flex flex-col shadow-[0_18px_48px_-16px_rgba(0,0,0,0.65)]">
      <div className="px-4 py-3 border-b border-white/[0.07] bg-[#0F1521]/85 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="hidden sm:flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
          </div>
          <div className="text-xs font-mono text-slate-300 tabular-nums truncate">
            192.168.1.0/24 · {hoveredNode ? `${hoveredNode.label} (${hoveredNode.role})` : 'Наведите на узел или нажмите скан'}
          </div>
        </div>
        <button
          type="button"
          onClick={triggerScan}
          className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg border border-cyan-400/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 shadow-[0_0_16px_-6px_rgba(6,182,212,0.7)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <ScanLine className="w-3.5 h-3.5" />
          <span>Импульс скана</span>
        </button>
      </div>
      <canvas
        ref={canvasRef}
        aria-label="Интерактивная анимация локальной сети NetGuard"
        className="w-full flex-1 min-h-[290px] block"
      />
    </div>
  );
}
