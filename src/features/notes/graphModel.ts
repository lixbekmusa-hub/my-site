import type { LessonSectionId, ReadyLessonItem } from '../../data/curriculumRegistry';
import type { NoteFolder, NoteRecord, NotesLibrary } from './notesTypes';
import { noteMarkup, titleKey } from './wikiLinks';

export type GraphNodeKind = 'note' | 'lesson' | 'tag';
export type GraphDirection = LessonSectionId | 'general' | 'health';
export type GraphEdgeKind = 'wiki' | 'lesson' | 'tag' | 'sequence';

export interface DirectionStyle {
  id: GraphDirection;
  label: string;
  color: string;
  core: string;
  anchorAngle: number;
}

export const DIRECTION_STYLES: Record<GraphDirection, DirectionStyle> = {
  networks: { id: 'networks', label: 'Сети', color: '#38BDF8', core: '#E0F2FE', anchorAngle: -Math.PI * 0.72 },
  cybersec: { id: 'cybersec', label: 'Безопасность', color: '#FB7185', core: '#FFE4E6', anchorAngle: -Math.PI * 0.22 },
  linux: { id: 'linux', label: 'Linux', color: '#FFC400', core: '#FFF7CC', anchorAngle: Math.PI * 0.2 },
  code: { id: 'code', label: 'Код', color: '#A78BFA', core: '#EDE9FE', anchorAngle: Math.PI * 0.62 },
  devops: { id: 'devops', label: 'DevOps', color: '#34D399', core: '#D1FAE5', anchorAngle: Math.PI * 1.0 },
  health: { id: 'health', label: 'Здоровье', color: '#10B981', core: '#D1FAE5', anchorAngle: Math.PI * 0.85 },
  general: { id: 'general', label: 'Общие', color: '#FFE45C', core: '#FFFBE0', anchorAngle: -Math.PI * 0.5 },
};

export const DIRECTION_LIST: readonly DirectionStyle[] = [
  DIRECTION_STYLES.networks,
  DIRECTION_STYLES.cybersec,
  DIRECTION_STYLES.linux,
  DIRECTION_STYLES.code,
  DIRECTION_STYLES.devops,
  DIRECTION_STYLES.health,
  DIRECTION_STYLES.general,
];

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  subtitle?: string;
  direction: GraphDirection;
  degree: number;
  radius: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fx?: number;
  fy?: number;
  noteId?: string;
  lessonId?: string;
  lessonSection?: LessonSectionId;
  lessonOrder?: number;
  tag?: string;
  completed?: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  direction: GraphDirection;
}

export interface KnowledgeGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphFilter {
  showNotes: boolean;
  showLessons: boolean;
  showTags: boolean;
  directions: ReadonlySet<GraphDirection>;
  localCenterId?: string;
  localDepth?: 1 | 2;
}

const VALID_NOTE_DIRECTIONS: ReadonlySet<string> = new Set([
  'networks',
  'cybersec',
  'linux',
  'code',
  'devops',
  'health',
]);

function resolveDirection(
  note: NoteRecord,
  folderById: ReadonlyMap<string, NoteFolder>,
): GraphDirection {
  if (note.section && VALID_NOTE_DIRECTIONS.has(note.section)) {
    return note.section as GraphDirection;
  }
  let current = note.folderId ?? null;
  const visited = new Set<string>();
  while (current && !visited.has(current)) {
    visited.add(current);
    const folder = folderById.get(current);
    if (!folder) break;
    if (folder.section && VALID_NOTE_DIRECTIONS.has(folder.section)) {
      return folder.section as GraphDirection;
    }
    current = folder.parentId;
  }
  return 'general';
}

export function nodeRadius(kind: GraphNodeKind, degree: number): number {
  const boost = Math.min(11, Math.sqrt(Math.max(0, degree)) * 2.75);
  if (kind === 'note') return 7 + boost;
  if (kind === 'lesson') return 5.5 + boost * 0.72;
  return 4.5 + boost * 0.65;
}

function recalcDegrees(nodes: GraphNode[], edges: GraphEdge[]): void {
  const counts = new Map<string, number>();
  for (const edge of edges) {
    counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1);
    counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1);
  }
  for (const node of nodes) {
    node.degree = counts.get(node.id) ?? 0;
    node.radius = nodeRadius(node.kind, node.degree);
  }
}

export function noteNodeId(id: string): string {
  return `n:${id}`;
}

export function lessonNodeId(section: LessonSectionId, id: string): string {
  return `l:${section}:${id}`;
}

export function tagNodeId(tag: string): string {
  return `t:${titleKey(tag)}`;
}

export function buildKnowledgeGraph(
  library: NotesLibrary,
  lessons: readonly ReadyLessonItem[],
  completedLessonIds: readonly string[] = [],
): KnowledgeGraphData {
  const folderById = new Map(library.folders.map((folder) => [folder.id, folder]));
  const completedSet = new Set(completedLessonIds);
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const pushEdge = (source: string, target: string, kind: GraphEdgeKind, direction: GraphDirection) => {
    if (source === target) return;
    const ordered = kind === 'sequence'
      ? `${kind}:${source}>${target}`
      : source < target
        ? `${kind}:${source}|${target}`
        : `${kind}:${target}|${source}`;
    if (edgeKeys.has(ordered)) return;
    edgeKeys.add(ordered);
    edges.push({ id: ordered, source, target, kind, direction });
  };

  const lessonNodeByComposite = new Map<string, string>();
  const lessonsBySection = new Map<LessonSectionId, ReadyLessonItem[]>();
  for (const lesson of lessons) {
    const id = lessonNodeId(lesson.section, lesson.id);
    lessonNodeByComposite.set(`${lesson.section}:${lesson.id}`, id);
    const group = lessonsBySection.get(lesson.section) ?? [];
    group.push(lesson);
    lessonsBySection.set(lesson.section, group);

    nodes.push({
      id,
      kind: 'lesson',
      label: lesson.title,
      subtitle: `${DIRECTION_STYLES[lesson.section].label} · Урок ${lesson.order}`,
      direction: lesson.section,
      degree: 0,
      radius: nodeRadius('lesson', 0),
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      lessonId: lesson.id,
      lessonSection: lesson.section,
      lessonOrder: lesson.order,
      completed: completedSet.has(lesson.id),
    });
  }

  // Link consecutive lessons within each direction to form readable constellations.
  for (const [section, list] of lessonsBySection) {
    const sorted = [...list].sort((a, b) => a.order - b.order);
    for (let i = 1; i < sorted.length; i += 1) {
      pushEdge(
        lessonNodeId(section, sorted[i - 1].id),
        lessonNodeId(section, sorted[i].id),
        'sequence',
        section,
      );
    }
  }

  const noteNodeByTitle = new Map<string, string>();
  for (const note of library.notes) {
    const id = noteNodeId(note.id);
    const direction = resolveDirection(note, folderById);
    noteNodeByTitle.set(titleKey(note.title), id);
    const subtitle = note.section === 'health'
      ? 'Здоровье · Заметка BioGuard'
      : note.section && VALID_NOTE_DIRECTIONS.has(note.section)
        ? `${DIRECTION_STYLES[note.section as LessonSectionId].label} · Заметка урока`
        : `Заметка · ${DIRECTION_STYLES[direction].label}`;
    nodes.push({
      id,
      kind: 'note',
      label: note.title,
      subtitle,
      direction,
      degree: 0,
      radius: nodeRadius('note', 0),
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      noteId: note.id,
      lessonId: note.lessonId,
      lessonSection: note.section && note.section !== 'health' && VALID_NOTE_DIRECTIONS.has(note.section)
        ? (note.section as LessonSectionId)
        : undefined,
    });
  }

  const tagNodes = new Map<string, GraphNode>();
  for (const note of library.notes) {
    const sourceId = noteNodeId(note.id);
    const direction = resolveDirection(note, folderById);
    const { links, tags } = noteMarkup(note.body);

    if (note.lessonId && note.section) {
      const targetLesson = lessonNodeByComposite.get(`${note.section}:${note.lessonId}`);
      if (targetLesson) {
        pushEdge(sourceId, targetLesson, 'lesson', direction);
      }
    }

    for (const linkName of links) {
      const targetId = noteNodeByTitle.get(titleKey(linkName));
      if (targetId) {
        pushEdge(sourceId, targetId, 'wiki', direction);
      }
    }

    for (const rawTag of tags) {
      const id = tagNodeId(rawTag);
      if (!tagNodes.has(id)) {
        const tagNode: GraphNode = {
          id,
          kind: 'tag',
          label: `#${rawTag}`,
          subtitle: 'Тег',
          direction,
          degree: 0,
          radius: nodeRadius('tag', 0),
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          tag: rawTag,
        };
        tagNodes.set(id, tagNode);
        nodes.push(tagNode);
      }
      pushEdge(sourceId, id, 'tag', direction);
    }
  }

  recalcDegrees(nodes, edges);
  return { nodes, edges };
}

export function collectNeighborIds(
  edges: readonly GraphEdge[],
  centerId: string,
  depth: 1 | 2,
): Set<string> {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const a = adjacency.get(edge.source) ?? [];
    a.push(edge.target);
    adjacency.set(edge.source, a);
    const b = adjacency.get(edge.target) ?? [];
    b.push(edge.source);
    adjacency.set(edge.target, b);
  }

  const visited = new Set<string>([centerId]);
  let frontier: string[] = [centerId];
  for (let step = 0; step < depth; step += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbor of adjacency.get(id) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          next.push(neighbor);
        }
      }
    }
    frontier = next;
    if (!frontier.length) break;
  }
  return visited;
}

export function filterKnowledgeGraph(
  graph: KnowledgeGraphData,
  filter: GraphFilter,
): KnowledgeGraphData {
  const typeAllowed = new Set<string>();
  for (const node of graph.nodes) {
    if (node.kind === 'note' && !filter.showNotes) continue;
    if (node.kind === 'lesson' && !filter.showLessons) continue;
    if (node.kind === 'tag' && !filter.showTags) continue;
    if (!filter.directions.has(node.direction) && node.kind !== 'tag') continue;
    typeAllowed.add(node.id);
  }

  // Keep tags connected to at least one visible node.
  const baseEdges = graph.edges.filter(
    (edge) => typeAllowed.has(edge.source) && typeAllowed.has(edge.target),
  );
  const tagConnected = new Set<string>();
  for (const edge of baseEdges) {
    if (edge.kind === 'tag') {
      tagConnected.add(edge.source);
      tagConnected.add(edge.target);
    }
  }

  const allowed = new Set<string>();
  for (const node of graph.nodes) {
    if (!typeAllowed.has(node.id)) continue;
    if (node.kind === 'tag' && !tagConnected.has(node.id)) continue;
    allowed.add(node.id);
  }

  let scoped = allowed;
  if (filter.localCenterId) {
    const exists = graph.nodes.some((node) => node.id === filter.localCenterId);
    if (exists) {
      const localEdges = graph.edges.filter(
        (edge) =>
          (allowed.has(edge.source) || edge.source === filter.localCenterId) &&
          (allowed.has(edge.target) || edge.target === filter.localCenterId),
      );
      const neighborhood = collectNeighborIds(localEdges, filter.localCenterId, filter.localDepth ?? 1);
      scoped = new Set(
        [...neighborhood].filter((id) => id === filter.localCenterId || allowed.has(id)),
      );
    } else {
      scoped = new Set();
    }
  }

  const nodes: GraphNode[] = graph.nodes
    .filter((node) => scoped.has(node.id))
    .map((node) => ({ ...node }));
  const edges = graph.edges
    .filter((edge) => scoped.has(edge.source) && scoped.has(edge.target))
    .map((edge) => ({ ...edge }));

  recalcDegrees(nodes, edges);
  return { nodes, edges };
}
