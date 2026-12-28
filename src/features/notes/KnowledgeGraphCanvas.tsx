import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useMotionDisabled } from '../../components/PortalMotion';
import { DIRECTION_STYLES, type GraphDirection, type GraphEdge, type GraphNode } from './graphModel';
import { createPhysicsState, seedInitialPositions, stepForceSimulation } from './graphPhysics';

export interface KnowledgeGraphHandle {
  zoomBy: (factor: number) => void;
  fitView: () => void;
  focusNode: (nodeId: string) => void;
  reheat: () => void;
}

interface KnowledgeGraphCanvasProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  localMode: boolean;
  centerNodeId?: string;
  highlightedNodeId?: string;
  onSelectNode: (node: GraphNode) => void;
  onHoverNode?: (node: GraphNode | null) => void;
}

interface Camera {
  x: number;
  y: number;
  scale: number;
}

interface Star {
  x: number;
  y: number;
  size: number;
  alpha: number;
  phase: number;
}

const MAX_CANVAS_DIM = 4096;
const MIN_SCALE = 0.22;
const MAX_SCALE = 3.8;
const SPRITE_SIZE = 64;

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function buildGlowSprite(color: string, core: string): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = SPRITE_SIZE;
  off.height = SPRITE_SIZE;
  const gctx = off.getContext('2d');
  if (!gctx) return off;
  const half = SPRITE_SIZE / 2;
  const grad = gctx.createRadialGradient(half, half, 1, half, half, half);
  grad.addColorStop(0, core);
  grad.addColorStop(0.22, hexToRgba(color, 0.95));
  grad.addColorStop(0.5, hexToRgba(color, 0.32));
  grad.addColorStop(1, hexToRgba(color, 0));
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  return off;
}

function createStarfield(count: number): Star[] {
  let seed = 1337;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  return Array.from({ length: count }, () => ({
    x: next(),
    y: next(),
    size: next() > 0.85 ? 1.8 : next() > 0.5 ? 1.2 : 0.8,
    alpha: 0.16 + next() * 0.45,
    phase: next() * Math.PI * 2,
  }));
}

const STARS = createStarfield(160);

function truncateLabel(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export const KnowledgeGraphCanvas = forwardRef<KnowledgeGraphHandle, KnowledgeGraphCanvasProps>(
  function KnowledgeGraphCanvas(
    { nodes, edges, localMode, centerNodeId, highlightedNodeId, onSelectNode, onHoverNode },
    ref,
  ) {
    const motionDisabled = useMotionDisabled();
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const simNodesRef = useRef<GraphNode[]>([]);
    const simEdgesRef = useRef<GraphEdge[]>([]);
    const nodeByIdRef = useRef<Map<string, GraphNode>>(new Map());
    const adjacencyRef = useRef<Map<string, Set<string>>>(new Map());
    const physicsRef = useRef(createPhysicsState(localMode));
    const cameraRef = useRef<Camera>({ x: 0, y: 0, scale: 1 });
    const targetCameraRef = useRef<Camera | null>(null);
    const hoveredIdRef = useRef<string | null>(null);
    const activeIdRef = useRef<string | null>(highlightedNodeId ?? null);
    const sizeRef = useRef({ width: 0, height: 0 });
    const motionRef = useRef(motionDisabled);
    const selectRef = useRef(onSelectNode);
    const hoverRef = useRef(onHoverNode);
    const wakeRef = useRef<() => void>(() => {});
    const [tooltip, setTooltip] = useState<{ node: GraphNode; x: number; y: number } | null>(null);

    motionRef.current = motionDisabled;
    selectRef.current = onSelectNode;
    hoverRef.current = onHoverNode;
    activeIdRef.current = highlightedNodeId ?? null;

    const computeFitCamera = (targetNodes: readonly GraphNode[]): Camera => {
      const { width, height } = sizeRef.current;
      if (!targetNodes.length || width <= 0 || height <= 0) {
        return { x: 0, y: 0, scale: 1 };
      }
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const n of targetNodes) {
        const pad = n.radius + 26;
        if (n.x - pad < minX) minX = n.x - pad;
        if (n.x + pad > maxX) maxX = n.x + pad;
        if (n.y - pad < minY) minY = n.y - pad;
        if (n.y + pad > maxY) maxY = n.y + pad;
      }
      const spanX = Math.max(160, maxX - minX);
      const spanY = Math.max(160, maxY - minY);
      const scale = Math.max(
        MIN_SCALE,
        Math.min(localMode ? 1.55 : 1.15, Math.min((width * 0.86) / spanX, (height * 0.84) / spanY)),
      );
      return { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5, scale };
    };

    useImperativeHandle(ref, () => ({
      zoomBy: (factor: number) => {
        const cam = cameraRef.current;
        const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cam.scale * factor));
        targetCameraRef.current = { ...cam, scale: nextScale };
        wakeRef.current();
      },
      fitView: () => {
        targetCameraRef.current = computeFitCamera(simNodesRef.current);
        wakeRef.current();
      },
      focusNode: (nodeId: string) => {
        const node = nodeByIdRef.current.get(nodeId);
        if (!node) return;
        activeIdRef.current = node.id;
        hoveredIdRef.current = node.id;
        targetCameraRef.current = { x: node.x, y: node.y, scale: Math.max(1.25, cameraRef.current.scale) };
        wakeRef.current();
      },
      reheat: () => {
        physicsRef.current = createPhysicsState(localMode);
        physicsRef.current.alpha = 0.9;
        wakeRef.current();
      },
    }));

    // Rebuild simulation arrays whenever graph data or mode changes, preserving existing node coordinates.
    useEffect(() => {
      const prevMap = nodeByIdRef.current;
      const nextNodes: GraphNode[] = nodes.map((node) => ({ ...node }));
      seedInitialPositions(nextNodes, localMode);
      for (const node of nextNodes) {
        const previous = prevMap.get(node.id);
        if (previous && !localMode) {
          node.x = previous.x;
          node.y = previous.y;
          node.vx = 0;
          node.vy = 0;
        }
        if (localMode && centerNodeId && node.id === centerNodeId) {
          node.x = 0;
          node.y = 0;
          node.fx = 0;
          node.fy = 0;
        }
      }

      const nextEdges: GraphEdge[] = edges.map((edge) => ({ ...edge }));
      const nextNodeMap = new Map(nextNodes.map((n) => [n.id, n]));
      const nextAdj = new Map<string, Set<string>>();
      for (const edge of nextEdges) {
        if (!nextNodeMap.has(edge.source) || !nextNodeMap.has(edge.target)) continue;
        const a = nextAdj.get(edge.source) ?? new Set<string>();
        a.add(edge.target);
        nextAdj.set(edge.source, a);
        const b = nextAdj.get(edge.target) ?? new Set<string>();
        b.add(edge.source);
        nextAdj.set(edge.target, b);
      }

      simNodesRef.current = nextNodes;
      simEdgesRef.current = nextEdges;
      nodeByIdRef.current = nextNodeMap;
      adjacencyRef.current = nextAdj;
      physicsRef.current = createPhysicsState(localMode);

      // Warm up a few steps immediately so the graph opens settled and coherent.
      const warmup = nextNodes.length > 350 ? 22 : 40;
      for (let i = 0; i < warmup; i += 1) {
        stepForceSimulation(nextNodes, nextEdges, physicsRef.current);
      }
      if (motionRef.current) {
        // Settle completely when motion is disabled so static view looks polished.
        for (let i = 0; i < 60; i += 1) {
          if (!stepForceSimulation(nextNodes, nextEdges, physicsRef.current)) break;
        }
      }
      if (hoveredIdRef.current && !nextNodeMap.has(hoveredIdRef.current)) {
        hoveredIdRef.current = null;
        setTooltip(null);
      }
      cameraRef.current = computeFitCamera(nextNodes);
      targetCameraRef.current = null;
      wakeRef.current();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nodes, edges, localMode, centerNodeId]);

    useEffect(() => {
      wakeRef.current();
    }, [highlightedNodeId, motionDisabled]);

    useEffect(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const sprites = new Map<GraphDirection, HTMLCanvasElement>();
      (Object.keys(DIRECTION_STYLES) as GraphDirection[]).forEach((dir) => {
        const style = DIRECTION_STYLES[dir];
        sprites.set(dir, buildGlowSprite(style.color, style.core));
      });

      let frameId = 0;
      let resizeFrameId = 0;
      let lastDpr = 0;
      let pulseTime = 0;
      let draggingNode: GraphNode | null = null;
      let panning = false;
      let moved = false;
      let pointerDownPos = { x: 0, y: 0 };
      let panStartCam: Camera = { x: 0, y: 0, scale: 1 };
      let activePointerId: number | null = null;

      const screenToWorld = (sx: number, sy: number) => {
        const { width, height } = sizeRef.current;
        const cam = cameraRef.current;
        return {
          x: (sx - width * 0.5) / cam.scale + cam.x,
          y: (sy - height * 0.5) / cam.scale + cam.y,
        };
      };

      const findNodeAt = (sx: number, sy: number): GraphNode | null => {
        const world = screenToWorld(sx, sy);
        const list = simNodesRef.current;
        const cam = cameraRef.current;
        const hitPad = 8 / Math.max(0.4, cam.scale);
        let best: GraphNode | null = null;
        let bestDist = Infinity;
        for (let i = list.length - 1; i >= 0; i -= 1) {
          const n = list[i];
          const r = n.radius + hitPad;
          const dist = Math.hypot(world.x - n.x, world.y - n.y);
          if (dist <= r && dist < bestDist) {
            best = n;
            bestDist = dist;
          }
        }
        return best;
      };

      const drawFrame = () => {
        frameId = 0;
        if (document.hidden) return;
        const { width, height } = sizeRef.current;
        if (width <= 0 || height <= 0) return;

        const simNodes = simNodesRef.current;
        const simEdges = simEdgesRef.current;
        const nodeMap = nodeByIdRef.current;
        const adj = adjacencyRef.current;
        const physics = physicsRef.current;
        const reduced = motionRef.current;

        const physicsActive = !reduced && stepForceSimulation(simNodes, simEdges, physics);

        let camMoving = false;
        const targetCam = targetCameraRef.current;
        if (targetCam) {
          const cam = cameraRef.current;
          if (reduced) {
            cam.x = targetCam.x;
            cam.y = targetCam.y;
            cam.scale = targetCam.scale;
            targetCameraRef.current = null;
          } else {
            const ease = 0.16;
            cam.x += (targetCam.x - cam.x) * ease;
            cam.y += (targetCam.y - cam.y) * ease;
            cam.scale += (targetCam.scale - cam.scale) * ease;
            if (
              Math.abs(targetCam.x - cam.x) < 0.4 &&
              Math.abs(targetCam.y - cam.y) < 0.4 &&
              Math.abs(targetCam.scale - cam.scale) < 0.002
            ) {
              cam.x = targetCam.x;
              cam.y = targetCam.y;
              cam.scale = targetCam.scale;
              targetCameraRef.current = null;
            } else {
              camMoving = true;
            }
          }
        }

        if (!reduced) pulseTime += 0.0085;

        // 1. Deep cosmos backdrop
        const bg = ctx.createRadialGradient(
          width * 0.52,
          height * 0.44,
          12,
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.72,
        );
        bg.addColorStop(0, '#1D1420');
        bg.addColorStop(0.45, '#120D14');
        bg.addColorStop(1, '#09070B');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Subtle nebula tints echoing NetGuard amber & cosmic violet/cyan
        const nebula1 = ctx.createRadialGradient(width * 0.24, height * 0.28, 0, width * 0.24, height * 0.28, width * 0.34);
        nebula1.addColorStop(0, 'rgba(56, 189, 248, 0.075)');
        nebula1.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = nebula1;
        ctx.fillRect(0, 0, width, height);

        const nebula2 = ctx.createRadialGradient(width * 0.74, height * 0.66, 0, width * 0.74, height * 0.66, width * 0.36);
        nebula2.addColorStop(0, 'rgba(255, 196, 0, 0.075)');
        nebula2.addColorStop(1, 'rgba(255, 196, 0, 0)');
        ctx.fillStyle = nebula2;
        ctx.fillRect(0, 0, width, height);

        // Deterministic starfield
        for (let i = 0; i < STARS.length; i += 1) {
          const s = STARS[i];
          const twinkle = reduced ? 1 : 0.75 + 0.25 * Math.sin(pulseTime * 2.5 + s.phase);
          ctx.fillStyle = `rgba(255, 244, 220, ${(s.alpha * twinkle).toFixed(3)})`;
          ctx.fillRect(s.x * width, s.y * height, s.size, s.size);
        }

        const cam = cameraRef.current;
        const focusId = hoveredIdRef.current ?? activeIdRef.current;
        const focusNeighbors = focusId ? adj.get(focusId) : undefined;
        const hasFocus = Boolean(focusId && nodeMap.has(focusId));

        ctx.save();
        ctx.translate(width * 0.5, height * 0.5);
        ctx.scale(cam.scale, cam.scale);
        ctx.translate(-cam.x, -cam.y);

        // 2. Edges + traveling energy pulses
        const drawPulse = !reduced && simEdges.length <= 900;
        const maxWidth = width * 0.55 / cam.scale + 80;
        const maxHeight = height * 0.55 / cam.scale + 80;

        for (let i = 0; i < simEdges.length; i += 1) {
          const edge = simEdges[i];
          const a = nodeMap.get(edge.source);
          const b = nodeMap.get(edge.target);
          if (!a || !b) continue;

          // Simple viewport culling
          if (
            Math.abs(a.x - cam.x) > maxWidth &&
            Math.abs(b.x - cam.x) > maxWidth &&
            Math.abs(a.y - cam.y) > maxHeight &&
            Math.abs(b.y - cam.y) > maxHeight
          ) {
            continue;
          }

          const connected = hasFocus && (edge.source === focusId || edge.target === focusId);
          const dim = hasFocus && !connected;
          const style = DIRECTION_STYLES[edge.direction];

          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);

          if (connected) {
            ctx.strokeStyle = hexToRgba(style.color, edge.kind === 'sequence' ? 0.72 : 0.9);
            ctx.lineWidth = (edge.kind === 'wiki' ? 2.1 : 1.65) / Math.sqrt(Math.max(0.5, cam.scale));
          } else if (dim) {
            ctx.strokeStyle = 'rgba(255, 240, 210, 0.05)';
            ctx.lineWidth = 0.75 / Math.sqrt(Math.max(0.5, cam.scale));
          } else {
            const baseAlpha = edge.kind === 'sequence' ? 0.22 : edge.kind === 'tag' ? 0.28 : 0.42;
            ctx.strokeStyle = hexToRgba(style.color, baseAlpha);
            ctx.lineWidth = (edge.kind === 'wiki' ? 1.4 : 0.95) / Math.sqrt(Math.max(0.5, cam.scale));
          }
          ctx.stroke();

          // Traveling impulse spark along active / prominent edges
          if (drawPulse && !dim && (connected || edge.kind === 'wiki' || edge.kind === 'lesson' || (i % 3 === 0))) {
            const speed = edge.kind === 'wiki' ? 1.25 : edge.kind === 'lesson' ? 1.05 : 0.65;
            const t = (pulseTime * speed + i * 0.271) % 1;
            const px = a.x + (b.x - a.x) * t;
            const py = a.y + (b.y - a.y) * t;
            const pulseR = (connected ? 2.8 : 1.9) / Math.sqrt(Math.max(0.5, cam.scale));
            ctx.fillStyle = connected ? style.core : hexToRgba(style.color, 0.85);
            ctx.beginPath();
            ctx.arc(px, py, pulseR, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // 3. Energy-sphere nodes
        const labelsToDraw: Array<{ node: GraphNode; emphasize: boolean }> = [];
        const largeGraph = simNodes.length > 260;

        for (let i = 0; i < simNodes.length; i += 1) {
          const node = simNodes[i];
          if (Math.abs(node.x - cam.x) > maxWidth || Math.abs(node.y - cam.y) > maxHeight) continue;

          const isFocus = node.id === focusId;
          const isNeighbor = Boolean(focusNeighbors?.has(node.id));
          const isCenter = localMode && node.id === centerNodeId;
          const dim = hasFocus && !isFocus && !isNeighbor;
          const style = DIRECTION_STYLES[node.direction];
          const sprite = sprites.get(node.direction);

          ctx.globalAlpha = dim ? 0.14 : 1;

          // Outer glow halo via pre-baked sprite (fast even at 500 nodes)
          if (sprite) {
            const glowScale = isFocus ? 3.9 : isCenter ? 3.6 : node.kind === 'note' ? 3.1 : 2.55;
            const drawSize = node.radius * glowScale;
            ctx.drawImage(sprite, node.x - drawSize * 0.5, node.y - drawSize * 0.5, drawSize, drawSize);
          }

          // Completed lesson ring or focus orbital ring
          if ((node.completed || isFocus || isCenter) && !dim) {
            ctx.beginPath();
            ctx.arc(node.x, node.y, node.radius + (isFocus ? 5.5 : 3.5), 0, Math.PI * 2);
            ctx.strokeStyle = isFocus ? style.core : node.completed ? '#34D399' : style.color;
            ctx.lineWidth = (isFocus ? 1.8 : 1.25) / Math.sqrt(Math.max(0.5, cam.scale));
            ctx.stroke();
          }

          // Core sphere geometry by node kind
          if (node.kind === 'tag') {
            ctx.beginPath();
            const r = node.radius * 0.78;
            ctx.moveTo(node.x, node.y - r);
            ctx.lineTo(node.x + r, node.y);
            ctx.lineTo(node.x, node.y + r);
            ctx.lineTo(node.x - r, node.y);
            ctx.closePath();
            ctx.fillStyle = style.core;
            ctx.fill();
            ctx.strokeStyle = style.color;
            ctx.lineWidth = 1.2 / Math.sqrt(Math.max(0.5, cam.scale));
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(node.x, node.y, node.radius * (node.kind === 'note' ? 0.68 : 0.56), 0, Math.PI * 2);
            ctx.fillStyle = node.kind === 'note' ? style.core : style.color;
            ctx.fill();
            if (node.kind === 'note') {
              ctx.strokeStyle = style.color;
              ctx.lineWidth = 1.4 / Math.sqrt(Math.max(0.5, cam.scale));
              ctx.stroke();
            }
          }

          ctx.globalAlpha = 1;

          const shouldLabel =
            isFocus ||
            isNeighbor ||
            isCenter ||
            (node.kind === 'note' && cam.scale >= 0.45) ||
            (node.kind === 'tag' && cam.scale >= 0.62) ||
            (!largeGraph && node.degree >= 3 && cam.scale >= 0.75) ||
            cam.scale >= 1.38;

          if (shouldLabel && !dim) {
            labelsToDraw.push({ node, emphasize: isFocus || isCenter });
          }
        }

        // 4. Crisp labels with lightweight overlap rejection
        const fontBase = Math.max(9.5, Math.min(13.5, 11.5 / Math.sqrt(Math.max(0.45, cam.scale))));
        const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
        labelsToDraw.sort((a, b) => Number(b.emphasize) - Number(a.emphasize) || b.node.degree - a.node.degree);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (let i = 0; i < labelsToDraw.length && i < 120; i += 1) {
          const { node, emphasize } = labelsToDraw[i];
          const text = truncateLabel(node.label, emphasize ? 42 : 24);
          ctx.font = `${emphasize ? 700 : 500} ${fontBase}px "IBM Plex Sans", system-ui, sans-serif`;
          const textWidth = ctx.measureText(text).width;
          const lx = node.x;
          const ly = node.y + node.radius + 5 / Math.max(0.5, cam.scale);
          const box = {
            x1: lx - textWidth * 0.5 - 3,
            y1: ly - 1,
            x2: lx + textWidth * 0.5 + 3,
            y2: ly + fontBase + 3,
          };
          if (
            !emphasize &&
            placedBoxes.some((other) => !(box.x2 < other.x1 || box.x1 > other.x2 || box.y2 < other.y1 || box.y1 > other.y2))
          ) {
            continue;
          }
          placedBoxes.push(box);
          ctx.fillStyle = 'rgba(9, 7, 11, 0.72)';
          ctx.fillRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);
          ctx.fillStyle = emphasize ? '#FFF8EA' : node.kind === 'note' ? '#FFE8B0' : '#E7D8C5';
          ctx.fillText(text, lx, ly + 1);
        }

        ctx.restore();

        // Continue animation loop if live pulses are enabled, physics is cooling, or camera eases.
        if (!reduced || physicsActive || camMoving) {
          frameId = window.requestAnimationFrame(drawFrame);
        }
      };

      const wake = () => {
        if (!frameId && !document.hidden) {
          frameId = window.requestAnimationFrame(drawFrame);
        }
      };
      wakeRef.current = wake;

      const resize = () => {
        const rect = container.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const nextW = Math.max(1, Math.min(MAX_CANVAS_DIM, Math.round(rect.width)));
        const nextH = Math.max(320, Math.min(MAX_CANVAS_DIM, Math.round(rect.height)));
        const pxW = Math.min(MAX_CANVAS_DIM, Math.round(nextW * dpr));
        const pxH = Math.min(MAX_CANVAS_DIM, Math.round(nextH * dpr));
        if (
          nextW === sizeRef.current.width &&
          nextH === sizeRef.current.height &&
          dpr === lastDpr &&
          canvas.width === pxW &&
          canvas.height === pxH
        ) {
          return;
        }
        sizeRef.current = { width: nextW, height: nextH };
        lastDpr = dpr;
        if (canvas.width !== pxW) canvas.width = pxW;
        if (canvas.height !== pxH) canvas.height = pxH;
        ctx.setTransform(pxW / nextW, 0, 0, pxH / nextH, 0, 0);
        if (!moved && simNodesRef.current.length && cameraRef.current.scale === 1 && cameraRef.current.x === 0) {
          cameraRef.current = computeFitCamera(simNodesRef.current);
        }
        wake();
      };

      const scheduleResize = () => {
        if (resizeFrameId) return;
        resizeFrameId = window.requestAnimationFrame(() => {
          resizeFrameId = 0;
          resize();
        });
      };

      const onPointerDown = (event: PointerEvent) => {
        if (event.button !== 0 || activePointerId !== null) return;
        activePointerId = event.pointerId;
        canvas.setPointerCapture(event.pointerId);
        const rect = canvas.getBoundingClientRect();
        const sx = event.clientX - rect.left;
        const sy = event.clientY - rect.top;
        pointerDownPos = { x: sx, y: sy };
        moved = false;
        targetCameraRef.current = null;

        const hit = findNodeAt(sx, sy);
        if (hit) {
          draggingNode = hit;
          hit.fx = hit.x;
          hit.fy = hit.y;
          canvas.style.cursor = 'grabbing';
        } else {
          panning = true;
          panStartCam = { ...cameraRef.current };
          canvas.style.cursor = 'grabbing';
        }
      };

      const onPointerMove = (event: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        const sx = event.clientX - rect.left;
        const sy = event.clientY - rect.top;

        if (activePointerId === event.pointerId) {
          const dx = sx - pointerDownPos.x;
          const dy = sy - pointerDownPos.y;
          if (!moved && Math.hypot(dx, dy) > 5) moved = true;

          if (draggingNode) {
            const world = screenToWorld(sx, sy);
            draggingNode.fx = world.x;
            draggingNode.fy = world.y;
            draggingNode.x = world.x;
            draggingNode.y = world.y;
            if (!motionRef.current) {
              physicsRef.current.alpha = Math.max(physicsRef.current.alpha, 0.35);
            }
            setTooltip({ node: draggingNode, x: sx, y: sy });
            wake();
            return;
          }
          if (panning) {
            cameraRef.current.x = panStartCam.x - dx / cameraRef.current.scale;
            cameraRef.current.y = panStartCam.y - dy / cameraRef.current.scale;
            wake();
            return;
          }
        }

        const hit = findNodeAt(sx, sy);
        const prev = hoveredIdRef.current;
        const nextId = hit?.id ?? null;
        if (nextId !== prev) {
          hoveredIdRef.current = nextId;
          canvas.style.cursor = hit ? 'pointer' : 'grab';
          hoverRef.current?.(hit);
          wake();
        }
        setTooltip(hit ? { node: hit, x: sx, y: sy } : null);
      };

      const endPointer = (event: PointerEvent) => {
        if (activePointerId !== event.pointerId) return;
        activePointerId = null;
        if (canvas.hasPointerCapture(event.pointerId)) {
          canvas.releasePointerCapture(event.pointerId);
        }
        const clickedNode = draggingNode;
        if (draggingNode) {
          if (!(localMode && draggingNode.id === centerNodeId)) {
            draggingNode.fx = undefined;
            draggingNode.fy = undefined;
          }
          draggingNode = null;
        }
        panning = false;
        canvas.style.cursor = hoveredIdRef.current ? 'pointer' : 'grab';

        if (!moved && clickedNode) {
          activeIdRef.current = clickedNode.id;
          selectRef.current(clickedNode);
        }
      };

      const onPointerLeave = () => {
        if (activePointerId !== null) return;
        if (hoveredIdRef.current !== null) {
          hoveredIdRef.current = null;
          hoverRef.current?.(null);
          wake();
        }
        setTooltip(null);
      };

      const onWheel = (event: WheelEvent) => {
        event.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const sx = event.clientX - rect.left;
        const sy = event.clientY - rect.top;
        const before = screenToWorld(sx, sy);
        const factor = event.deltaY < 0 ? 1.16 : 0.86;
        const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cameraRef.current.scale * factor));
        cameraRef.current.scale = nextScale;
        const { width, height } = sizeRef.current;
        cameraRef.current.x = before.x - (sx - width * 0.5) / nextScale;
        cameraRef.current.y = before.y - (sy - height * 0.5) / nextScale;
        targetCameraRef.current = null;
        wake();
      };

      const onDoubleClick = (event: MouseEvent) => {
        const rect = canvas.getBoundingClientRect();
        const hit = findNodeAt(event.clientX - rect.left, event.clientY - rect.top);
        if (!hit) {
          targetCameraRef.current = computeFitCamera(simNodesRef.current);
          wake();
        }
      };

      const onVisibility = () => {
        if (document.hidden) {
          window.cancelAnimationFrame(frameId);
          frameId = 0;
        } else {
          wake();
        }
      };

      const resizeObserver = new ResizeObserver(scheduleResize);
      resizeObserver.observe(container);
      canvas.style.cursor = 'grab';
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', endPointer);
      canvas.addEventListener('pointercancel', endPointer);
      canvas.addEventListener('pointerleave', onPointerLeave);
      canvas.addEventListener('wheel', onWheel, { passive: false });
      canvas.addEventListener('dblclick', onDoubleClick);
      document.addEventListener('visibilitychange', onVisibility);
      resize();

      return () => {
        window.cancelAnimationFrame(frameId);
        window.cancelAnimationFrame(resizeFrameId);
        resizeObserver.disconnect();
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', endPointer);
        canvas.removeEventListener('pointercancel', endPointer);
        canvas.removeEventListener('pointerleave', onPointerLeave);
        canvas.removeEventListener('wheel', onWheel);
        canvas.removeEventListener('dblclick', onDoubleClick);
        document.removeEventListener('visibilitychange', onVisibility);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [localMode, centerNodeId]);

    return (
      <div ref={containerRef} className="ng-graph-stage">
        <canvas
          ref={canvasRef}
          className="ng-graph-canvas"
          aria-label="Интерактивный граф связей заметок, уроков и тегов NetGuard"
        />
        {tooltip && (
          <div
            className="ng-graph-tooltip"
            style={{
              left: Math.min(Math.max(12, tooltip.x + 14), Math.max(12, sizeRef.current.width - 230)),
              top: Math.max(12, tooltip.y - 10),
            }}
            role="status"
          >
            <div className="ng-graph-tooltip-title">{tooltip.node.label}</div>
            <div className="ng-graph-tooltip-meta">
              {tooltip.node.subtitle ?? DIRECTION_STYLES[tooltip.node.direction].label} · связей: {tooltip.node.degree}
              {tooltip.node.completed ? ' · пройдено' : ''}
            </div>
          </div>
        )}
      </div>
    );
  },
);
