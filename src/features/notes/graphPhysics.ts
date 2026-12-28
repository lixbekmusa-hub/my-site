import { DIRECTION_STYLES } from './graphModel';
import type { GraphEdge, GraphNode } from './graphModel';

export interface PhysicsState {
  alpha: number;
  alphaMin: number;
  alphaDecay: number;
  velocityDecay: number;
  localMode: boolean;
}

export function createPhysicsState(localMode = false): PhysicsState {
  return {
    alpha: 1,
    alphaMin: 0.008,
    alphaDecay: 0.022,
    velocityDecay: 0.38,
    localMode,
  };
}

interface QuadCell {
  cx: number;
  cy: number;
  half: number;
  mass: number;
  comX: number;
  comY: number;
  body: GraphNode | null;
  children: [QuadCell | null, QuadCell | null, QuadCell | null, QuadCell | null] | null;
}

const MAX_DEPTH = 14;
const THETA = 0.85;

function makeCell(cx: number, cy: number, half: number): QuadCell {
  return { cx, cy, half, mass: 0, comX: 0, comY: 0, body: null, children: null };
}

function quadrantIndex(cell: QuadCell, x: number, y: number): 0 | 1 | 2 | 3 {
  const east = x >= cell.cx ? 1 : 0;
  const south = y >= cell.cy ? 2 : 0;
  return (east + south) as 0 | 1 | 2 | 3;
}

function childCell(cell: QuadCell, idx: 0 | 1 | 2 | 3): QuadCell {
  const h = cell.half * 0.5;
  const cx = cell.cx + (idx & 1 ? h : -h);
  const cy = cell.cy + (idx & 2 ? h : -h);
  return makeCell(cx, cy, h);
}

function insertBody(cell: QuadCell, node: GraphNode, depth: number): void {
  const totalMass = cell.mass + 1;
  cell.comX = (cell.comX * cell.mass + node.x) / totalMass;
  cell.comY = (cell.comY * cell.mass + node.y) / totalMass;
  cell.mass = totalMass;

  if (depth >= MAX_DEPTH) return;

  if (!cell.children && !cell.body) {
    cell.body = node;
    return;
  }

  if (!cell.children) {
    const existing = cell.body;
    cell.body = null;
    cell.children = [null, null, null, null];
    if (existing) {
      const idx = quadrantIndex(cell, existing.x, existing.y);
      const next = cell.children[idx] ?? childCell(cell, idx);
      cell.children[idx] = next;
      insertBody(next, existing, depth + 1);
    }
  }

  const idx = quadrantIndex(cell, node.x, node.y);
  const next = cell.children[idx] ?? childCell(cell, idx);
  cell.children[idx] = next;
  insertBody(next, node, depth + 1);
}

function applyRepulsion(cell: QuadCell, node: GraphNode, strength: number): void {
  if (cell.mass === 0) return;
  if (cell.body === node && !cell.children) return;

  let dx = node.x - cell.comX;
  let dy = node.y - cell.comY;
  let distSq = dx * dx + dy * dy;

  if (!cell.children || (cell.half * 2) / Math.sqrt(distSq + 1) < THETA) {
    if (distSq < 1) {
      dx = (Math.random() - 0.5) * 0.5;
      dy = (Math.random() - 0.5) * 0.5;
      distSq = 1;
    }
    const clamped = Math.max(distSq, 64);
    const force = (strength * cell.mass) / clamped;
    const invDist = 1 / Math.sqrt(clamped);
    node.vx += dx * invDist * force;
    node.vy += dy * invDist * force;
    return;
  }

  for (let i = 0; i < 4; i += 1) {
    const child = cell.children[i];
    if (child) applyRepulsion(child, node, strength);
  }
}

export function seedInitialPositions(nodes: GraphNode[], localMode = false): void {
  const countByDir = new Map<string, number>();
  const indexByDir = new Map<string, number>();
  for (const node of nodes) {
    countByDir.set(node.direction, (countByDir.get(node.direction) ?? 0) + 1);
  }

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    const dirTotal = countByDir.get(node.direction) ?? 1;
    const dirIdx = indexByDir.get(node.direction) ?? 0;
    indexByDir.set(node.direction, dirIdx + 1);

    if (localMode) {
      const angle = (i / Math.max(1, nodes.length)) * Math.PI * 2;
      const dist = i === 0 ? 0 : 110 + (i % 3) * 35;
      node.x = Math.cos(angle) * dist;
      node.y = Math.sin(angle) * dist;
      node.vx = 0;
      node.vy = 0;
      continue;
    }

    const baseAngle = DIRECTION_STYLES[node.direction].anchorAngle;
    if (node.kind === 'lesson') {
      // Spiral constellation arm per direction.
      const progress = dirIdx / Math.max(1, dirTotal);
      const radius = 155 + progress * Math.min(340, 120 + dirTotal * 7.5);
      const twist = baseAngle + (progress - 0.5) * 0.68;
      node.x = Math.cos(twist) * radius;
      node.y = Math.sin(twist) * radius;
    } else if (node.kind === 'note') {
      const radius = node.direction === 'general' ? 58 + dirIdx * 18 : 110 + (dirIdx % 6) * 28;
      const spread = baseAngle + ((dirIdx % 7) - 3) * 0.17;
      node.x = Math.cos(spread) * radius;
      node.y = Math.sin(spread) * radius;
    } else {
      const radius = 95 + (dirIdx % 5) * 32;
      const spread = baseAngle + (dirIdx * 0.41) - 0.6;
      node.x = Math.cos(spread) * radius;
      node.y = Math.sin(spread) * radius;
    }
    node.vx = 0;
    node.vy = 0;
  }
}

export function stepForceSimulation(
  nodes: GraphNode[],
  edges: readonly GraphEdge[],
  state: PhysicsState,
): boolean {
  if (!nodes.length || state.alpha < state.alphaMin) return false;

  const alpha = state.alpha;
  const nodeMap = new Map<string, GraphNode>();
  let maxCoord = 120;
  for (const node of nodes) {
    nodeMap.set(node.id, node);
    const abs = Math.max(Math.abs(node.x), Math.abs(node.y));
    if (abs > maxCoord) maxCoord = abs;
  }

  // 1. Barnes-Hut many-body repulsion.
  const root = makeCell(0, 0, maxCoord * 1.25 + 64);
  for (const node of nodes) {
    insertBody(root, node, 0);
  }
  const repulsion = (state.localMode ? 1800 : 1250) * alpha;
  for (const node of nodes) {
    if (node.fx !== undefined && node.fy !== undefined) continue;
    applyRepulsion(root, node, repulsion);
  }

  // 2. Link spring forces.
  for (const edge of edges) {
    const a = nodeMap.get(edge.source);
    const b = nodeMap.get(edge.target);
    if (!a || !b) continue;
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    const targetDist =
      edge.kind === 'sequence'
        ? 46
        : edge.kind === 'tag'
          ? 74
          : edge.kind === 'lesson'
            ? 88
            : 112;
    const stiffness =
      edge.kind === 'sequence'
        ? 0.22
        : edge.kind === 'wiki'
          ? 0.14
          : edge.kind === 'lesson'
            ? 0.12
            : 0.09;
    const pull = ((dist - targetDist) / dist) * stiffness * alpha;
    dx *= pull;
    dy *= pull;

    if (a.fx === undefined) a.vx += dx;
    if (a.fy === undefined) a.vy += dy;
    if (b.fx === undefined) b.vx -= dx;
    if (b.fy === undefined) b.vy -= dy;
  }

  // 3. Sector pull & weak center gravity.
  const sectorStrength = state.localMode ? 0 : 0.016 * alpha;
  const centerStrength = (state.localMode ? 0.03 : 0.008) * alpha;
  for (const node of nodes) {
    if (node.fx !== undefined && node.fy !== undefined) {
      node.x = node.fx;
      node.y = node.fy;
      node.vx = 0;
      node.vy = 0;
      continue;
    }

    node.vx -= node.x * centerStrength;
    node.vy -= node.y * centerStrength;

    if (sectorStrength > 0) {
      const style = DIRECTION_STYLES[node.direction];
      const targetR = node.direction === 'general' ? 0 : node.kind === 'lesson' ? 255 : 145;
      const ax = Math.cos(style.anchorAngle) * targetR;
      const ay = Math.sin(style.anchorAngle) * targetR;
      node.vx += (ax - node.x) * sectorStrength;
      node.vy += (ay - node.y) * sectorStrength;
    }

    // Clamp max velocity for rock-solid numerical stability even at 500+ nodes.
    const speed = Math.hypot(node.vx, node.vy);
    const maxSpeed = 28;
    if (speed > maxSpeed) {
      const ratio = maxSpeed / speed;
      node.vx *= ratio;
      node.vy *= ratio;
    }

    const damping = 1 - state.velocityDecay;
    node.vx *= damping;
    node.vy *= damping;
    node.x += node.vx;
    node.y += node.vy;
  }

  state.alpha *= 1 - state.alphaDecay;
  return state.alpha >= state.alphaMin;
}
