import { useRef, useState } from 'react';
import type { SimDevice, SimLink, SimPacketEvent } from './types';

interface PacketTracerCanvasProps {
  devices: SimDevice[];
  links: SimLink[];
  selectedDeviceId: string | null;
  linkMode: boolean;
  pendingLinkDeviceId: string | null;
  activeEvent: SimPacketEvent | null;
  onSelectDevice: (id: string) => void;
  onMoveDevice: (id: string, x: number, y: number) => void;
  onClickLink: (linkId: string) => void;
}

const VIEW_W = 760;
const VIEW_H = 390;

export function PacketTracerCanvas({
  devices,
  links,
  selectedDeviceId,
  linkMode,
  pendingLinkDeviceId,
  activeEvent,
  onSelectDevice,
  onMoveDevice,
  onClickLink,
}: PacketTracerCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const clientToSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * VIEW_W;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * VIEW_H;
    return {
      x: Math.max(46, Math.min(VIEW_W - 46, Math.round(x))),
      y: Math.max(46, Math.min(VIEW_H - 54, Math.round(y))),
    };
  };

  const handlePointerDownNode = (e: React.PointerEvent<SVGGElement>, dev: SimDevice) => {
    e.stopPropagation();
    onSelectDevice(dev.id);
    if (!linkMode) {
      setDraggingId(dev.id);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingId || linkMode) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    onMoveDevice(draggingId, pt.x, pt.y);
  };

  const handlePointerUp = () => {
    setDraggingId(null);
  };

  const devMap = new Map(devices.map((d) => [d.id, d]));
  const packetFrom = activeEvent ? devMap.get(activeEvent.fromDeviceId) : undefined;
  const packetTo = activeEvent ? devMap.get(activeEvent.toDeviceId) : undefined;
  const packetX =
    packetFrom && packetTo
      ? Math.round((packetFrom.x + packetTo.x) / 2)
      : packetFrom?.x ?? 0;
  const packetY =
    packetFrom && packetTo
      ? Math.round((packetFrom.y + packetTo.y) / 2) - 22
      : (packetFrom?.y ?? 0) - 34;

  return (
    <div className="relative rounded-2xl border border-warm-200 dark:border-white/[0.08] bg-[color:var(--ng-console)] overflow-hidden shadow-[0_14px_40px_-14px_color-mix(in_srgb,var(--ng-ink)_65%,transparent)]">
      <div className="px-4 py-2 border-b border-white/[0.07] bg-[color:var(--ng-console-raised)]/90 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-warm-400">
        <span>
          {linkMode
            ? pendingLinkDeviceId
              ? 'Режим кабеля: выберите второе устройство для соединения'
              : 'Режим кабеля: кликните по первому устройству'
            : 'Перетаскивайте узлы мышью · Клик по узлу открывает CLI · Клик по кабелю удаляет его'}
        </span>
        <span className="tabular-nums text-flame-400">
          {devices.length} узл. · {links.length} линк.
        </span>
      </div>

      <div className="obsidian-grid p-1 sm:p-2">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="w-full h-auto block select-none touch-none"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          <defs>
            <filter id="pt-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Links */}
          {links.map((link) => {
            const a = devMap.get(link.aDeviceId);
            const b = devMap.get(link.bDeviceId);
            if (!a || !b) return null;
            const aIf = a.interfaces.find((i) => i.name === link.aInterface);
            const bIf = b.interfaces.find((i) => i.name === link.bInterface);
            const linkUp = Boolean(aIf?.adminUp && bIf?.adminUp);
            const isActiveLink =
              activeEvent &&
              ((activeEvent.fromDeviceId === a.id && activeEvent.toDeviceId === b.id) ||
                (activeEvent.fromDeviceId === b.id && activeEvent.toDeviceId === a.id));

            const stroke = isActiveLink
              ? activeEvent.status === 'drop'
                ? 'var(--ng-error)'
                : 'var(--ng-accent)'
              : linkUp
                ? 'color-mix(in srgb,var(--ng-accent) 45%,transparent)'
                : 'color-mix(in srgb,var(--ng-console-muted) 25%,transparent)';

            const midX = (a.x + b.x) / 2;
            const midY = (a.y + b.y) / 2;

            return (
              <g
                key={link.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onClickLink(link.id);
                }}
                style={{ cursor: 'pointer' }}
              >
                <title>Кликните, чтобы удалить кабель ({a.name} {link.aInterface} ↔ {b.name} {link.bInterface})</title>
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="transparent"
                  strokeWidth={12}
                />
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={stroke}
                  strokeWidth={isActiveLink ? 3 : 2}
                  strokeDasharray={!linkUp ? '5 5' : undefined}
                  className={isActiveLink && activeEvent.status === 'ok' ? 'animate-ng-dash' : undefined}
                />
                {/* Interface labels */}
                <text
                  x={midX}
                  y={midY - 6}
                  textAnchor="middle"
                  className="fill-warm-400"
                  style={{ fontSize: '9px', fontFamily: 'var(--font-mono)' }}
                >
                  {link.aInterface} ↔ {link.bInterface}
                </text>
              </g>
            );
          })}

          {/* Devices */}
          {devices.map((dev) => {
            const isSelected = dev.id === selectedDeviceId;
            const isPending = dev.id === pendingLinkDeviceId;
            const primaryIp = dev.interfaces.find((i) => i.ip)?.ip;
            const hasUpIf = dev.interfaces.some((i) => i.adminUp);
            const ringColor = isPending
              ? 'var(--ng-flame-mid)'
              : isSelected
                ? 'var(--ng-accent)'
                : !hasUpIf
                  ? 'var(--ng-error)'
                  : dev.kind === 'router'
                    ? 'var(--ng-accent)'
                    : dev.kind === 'switch'
                      ? 'var(--ng-accent)'
                      : 'var(--ng-success)';

            return (
              <g
                key={dev.id}
                transform={`translate(${dev.x}, ${dev.y})`}
                onPointerDown={(e) => handlePointerDownNode(e, dev)}
                style={{ cursor: linkMode ? 'crosshair' : 'grab' }}
              >
                {(isSelected || isPending) && (
                  <circle
                    r={33}
                    fill={isPending ? 'color-mix(in srgb,var(--ng-flame-mid) 16%,transparent)' : 'color-mix(in srgb,var(--ng-accent) 16%,transparent)'}
                  />
                )}
                <circle
                  r={24}
                  fill="var(--ng-console-raised)"
                  stroke={ringColor}
                  strokeWidth={isSelected || isPending ? 2.6 : 1.8}
                  filter={isSelected || isPending ? 'url(#pt-glow)' : undefined}
                />

                {dev.kind === 'pc' && (
                  <g fill="none" stroke={ringColor} strokeWidth={1.7}>
                    <rect x={-9} y={-8} width={18} height={12} rx={2} />
                    <path d="M-4 8 h8 M0 4 v4" strokeLinecap="round" />
                  </g>
                )}
                {dev.kind === 'switch' && (
                  <g fill="none" stroke={ringColor} strokeWidth={1.8} strokeLinecap="round">
                    <rect x={-10} y={-6} width={20} height={12} rx={2} />
                    <path d="M-6 -1 h5 M1 2 h5" />
                  </g>
                )}
                {dev.kind === 'router' && (
                  <g fill="none" stroke={ringColor} strokeWidth={1.8} strokeLinecap="round">
                    <circle r={10} />
                    <path d="M-7 0 h14 M0 -7 v14" />
                  </g>
                )}
                {dev.kind === 'server' && (
                  <g fill="none" stroke={ringColor} strokeWidth={1.6}>
                    <rect x={-9} y={-9} width={18} height={6} rx={1.5} />
                    <rect x={-9} y={1} width={18} height={6} rx={1.5} />
                  </g>
                )}

                <text
                  y={38}
                  textAnchor="middle"
                  fill="var(--ng-console-text)"
                  style={{ fontSize: '11.5px', fontWeight: 700, fontFamily: 'var(--font-display)' }}
                >
                  {dev.name}
                </text>
                {primaryIp && (
                  <text
                    y={51}
                    textAnchor="middle"
                    fill="var(--ng-console-muted)"
                    style={{ fontSize: '9.5px', fontFamily: 'var(--font-mono)' }}
                  >
                    {primaryIp}
                  </text>
                )}
              </g>
            );
          })}

          {/* Animated packet capsule */}
          {activeEvent && packetFrom && (
            <g
              style={{
                transform: `translate(${packetX}px, ${packetY}px)`,
                transition: 'transform 450ms cubic-bezier(0.16, 1, 0.3, 1)',
                pointerEvents: 'none',
              }}
            >
              <rect
                x={-48}
                y={-14}
                width={96}
                height={26}
                rx={8}
                fill={activeEvent.status === 'drop' ? 'var(--ng-error-ink)' : 'var(--ng-ink)'}
                stroke={activeEvent.status === 'drop' ? 'var(--ng-error)' : 'var(--ng-accent)'}
                strokeWidth={1.75}
                filter="url(#pt-glow)"
              />
              <text
                y={3}
                textAnchor="middle"
                fill={activeEvent.status === 'drop' ? 'var(--ng-error-light)' : 'var(--ng-console-text)'}
                style={{ fontSize: '10px', fontWeight: 700, fontFamily: 'var(--font-mono)' }}
              >
                {activeEvent.status === 'drop' ? 'DROP' : activeEvent.protocol} · H{activeEvent.hop}
              </text>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
