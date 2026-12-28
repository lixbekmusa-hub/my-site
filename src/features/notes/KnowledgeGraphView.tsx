import { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Maximize, Minus, Plus, RefreshCw, Search } from 'lucide-react';
import type { LessonSectionId } from '../../data/curriculumRegistry';
import { READY_LESSONS } from '../../data/curriculumRegistry';
import {
  DIRECTION_LIST,
  DIRECTION_STYLES,
  buildKnowledgeGraph,
  filterKnowledgeGraph,
  noteNodeId,
  type GraphDirection,
  type GraphNode,
} from './graphModel';
import { KnowledgeGraphCanvas, type KnowledgeGraphHandle } from './KnowledgeGraphCanvas';
import type { NoteRecord, NotesLibrary } from './notesTypes';
import { titleKey } from './wikiLinks';

const ALL_DIRECTIONS = new Set<GraphDirection>(DIRECTION_LIST.map((item) => item.id));

export default function KnowledgeGraphView({
  library,
  activeNote,
  completedLessonIds,
  initialLocal,
  onOpenNote,
  onOpenLesson,
  onFilterTag,
}: {
  library: NotesLibrary;
  activeNote?: NoteRecord;
  completedLessonIds: readonly string[];
  initialLocal?: boolean;
  onOpenNote: (id: string) => void;
  onOpenLesson: (section: LessonSectionId, id: string) => void;
  onFilterTag: (tag: string) => void;
}) {
  const canvasRef = useRef<KnowledgeGraphHandle | null>(null);
  const [localMode, setLocalMode] = useState(Boolean(initialLocal && activeNote));
  const [localDepth, setLocalDepth] = useState<1 | 2>(1);
  const [showNotes, setShowNotes] = useState(true);
  const [showLessons, setShowLessons] = useState(true);
  const [showTags, setShowTags] = useState(true);
  const [directions, setDirections] = useState<Set<GraphDirection>>(() => new Set(ALL_DIRECTIONS));
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedId, setHighlightedId] = useState<string | undefined>(
    activeNote ? noteNodeId(activeNote.id) : undefined,
  );
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);

  useEffect(() => {
    if (initialLocal && activeNote) {
      setLocalMode(true);
      setHighlightedId(noteNodeId(activeNote.id));
    }
  }, [initialLocal, activeNote]);

  const fullGraph = useMemo(
    () => buildKnowledgeGraph(library, READY_LESSONS, completedLessonIds),
    [library, completedLessonIds],
  );

  const centerNodeId = localMode && activeNote ? noteNodeId(activeNote.id) : undefined;

  const filteredGraph = useMemo(
    () =>
      filterKnowledgeGraph(fullGraph, {
        showNotes,
        showLessons,
        showTags,
        directions,
        localCenterId: centerNodeId,
        localDepth,
      }),
    [fullGraph, showNotes, showLessons, showTags, directions, centerNodeId, localDepth],
  );

  const searchMatches = useMemo(() => {
    const term = titleKey(searchQuery);
    if (!term) return [];
    return filteredGraph.nodes
      .filter((node) => titleKey(node.label).includes(term) || (node.subtitle && titleKey(node.subtitle).includes(term)))
      .slice(0, 8);
  }, [filteredGraph.nodes, searchQuery]);

  const toggleDirection = (id: GraphDirection) => {
    setDirections((prev) => {
      if (prev.size === ALL_DIRECTIONS.size) {
        return new Set([id]);
      }
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        return next.size === 0 ? new Set(ALL_DIRECTIONS) : next;
      }
      next.add(id);
      return next;
    });
  };

  const handleOpenNode = (node: GraphNode) => {
    setSelectedNode(node);
    setHighlightedId(node.id);
    if (node.kind === 'note' && node.noteId) {
      onOpenNote(node.noteId);
    } else if (node.kind === 'lesson' && node.lessonId && node.lessonSection) {
      onOpenLesson(node.lessonSection, node.lessonId);
    } else if (node.kind === 'tag' && node.tag) {
      onFilterTag(node.tag);
    }
  };

  const jumpToMatch = (node: GraphNode) => {
    setSearchQuery(node.label);
    setSelectedNode(node);
    setHighlightedId(node.id);
    canvasRef.current?.focusNode(node.id);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (event.key === '+' || event.key === '=') {
        canvasRef.current?.zoomBy(1.22);
      } else if (event.key === '-') {
        canvasRef.current?.zoomBy(0.82);
      } else if (event.key === '0') {
        canvasRef.current?.fitView();
      } else if (event.key === 'Escape') {
        setSelectedNode(null);
        setHighlightedId(undefined);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="ng-graph-shell">
      <div className="ng-graph-toolbar">
        <div className="ng-graph-search-wrap">
          <label className="ng-knowledge-search ng-graph-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Поиск узла на графе"
              placeholder="Найти заметку, урок или #тег"
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                if (!event.target.value.trim()) setHighlightedId(centerNodeId);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && searchMatches[0]) {
                  event.preventDefault();
                  jumpToMatch(searchMatches[0]);
                } else if (event.key === 'Escape') {
                  setSearchQuery('');
                  setHighlightedId(centerNodeId);
                }
              }}
            />
          </label>
          {searchQuery.trim() && searchMatches.length > 0 && (
            <ul className="ng-graph-search-list" role="listbox" aria-label="Совпадения на графе">
              {searchMatches.map((match) => (
                <li key={match.id} role="option" aria-selected={highlightedId === match.id}>
                  <button type="button" onClick={() => jumpToMatch(match)}>
                    <span
                      className="ng-graph-dot"
                      style={{ backgroundColor: DIRECTION_STYLES[match.direction].color }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{match.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="ng-graph-mode-group" role="group" aria-label="Масштаб графа">
          <button
            type="button"
            className="ng-knowledge-button"
            aria-pressed={!localMode}
            onClick={() => setLocalMode(false)}
          >
            Весь граф
          </button>
          <button
            type="button"
            className="ng-knowledge-button"
            aria-pressed={localMode}
            disabled={!activeNote}
            title={activeNote ? `Локальный граф: ${activeNote.title}` : 'Сначала выберите заметку'}
            onClick={() => setLocalMode(true)}
          >
            <LocateFixed size={15} aria-hidden="true" />
            Локальный
          </button>
          {localMode && activeNote && (
            <button
              type="button"
              className="ng-knowledge-button"
              onClick={() => setLocalDepth((d) => (d === 1 ? 2 : 1))}
              title="Глубина связей от выбранной заметки"
            >
              Глубина: {localDepth}
            </button>
          )}
        </div>

        <div className="ng-graph-zoom-group" role="group" aria-label="Управление камерой графа">
          <button type="button" className="ng-knowledge-button" aria-label="Отдалить" title="Отдалить (-)" onClick={() => canvasRef.current?.zoomBy(0.8)}>
            <Minus size={15} aria-hidden="true" />
          </button>
          <button type="button" className="ng-knowledge-button" aria-label="Приблизить" title="Приблизить (+)" onClick={() => canvasRef.current?.zoomBy(1.25)}>
            <Plus size={15} aria-hidden="true" />
          </button>
          <button type="button" className="ng-knowledge-button" aria-label="Вписать граф" title="Вписать (0)" onClick={() => canvasRef.current?.fitView()}>
            <Maximize size={15} aria-hidden="true" />
            Вписать
          </button>
          <button type="button" className="ng-knowledge-button" aria-label="Перезапустить физику" title="Перезапустить физику" onClick={() => canvasRef.current?.reheat()}>
            <RefreshCw size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="ng-graph-filters">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Типы узлов">
          <button type="button" className="ng-knowledge-button" aria-pressed={showNotes} onClick={() => setShowNotes((v) => !v)}>
            Заметки
          </button>
          <button type="button" className="ng-knowledge-button" aria-pressed={showLessons} onClick={() => setShowLessons((v) => !v)}>
            Уроки
          </button>
          <button type="button" className="ng-knowledge-button" aria-pressed={showTags} onClick={() => setShowTags((v) => !v)}>
            Теги
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Направления">
          <button
            type="button"
            className="ng-knowledge-button"
            aria-pressed={directions.size === ALL_DIRECTIONS.size}
            onClick={() => setDirections(new Set(ALL_DIRECTIONS))}
          >
            Все
          </button>
          {DIRECTION_LIST.map((dir) => (
            <button
              key={dir.id}
              type="button"
              className="ng-knowledge-button"
              aria-pressed={directions.has(dir.id) && directions.size < ALL_DIRECTIONS.size}
              onClick={() => toggleDirection(dir.id)}
            >
              <span className="ng-graph-dot" style={{ backgroundColor: dir.color }} aria-hidden="true" />
              {dir.label}
            </button>
          ))}
        </div>
      </div>

      <div className="ng-graph-meta tabular-nums">
        <span>Узлов: {filteredGraph.nodes.length}</span>
        <span aria-hidden="true">·</span>
        <span>Связей: {filteredGraph.edges.length}</span>
        {localMode && activeNote && (
          <>
            <span aria-hidden="true">·</span>
            <span>Центр: {activeNote.title}</span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>Сфера — заметка, точка — урок, ромб — тег · клик открывает узел</span>
      </div>

      {filteredGraph.nodes.length === 0 ? (
        <div className="ng-graph-empty">
          <p>По текущим фильтрам узлы не найдены. Включите другой тип узлов или нажмите «Все».</p>
        </div>
      ) : (
        <KnowledgeGraphCanvas
          ref={canvasRef}
          nodes={filteredGraph.nodes}
          edges={filteredGraph.edges}
          localMode={localMode}
          centerNodeId={centerNodeId}
          highlightedNodeId={highlightedId}
          onSelectNode={handleOpenNode}
        />
      )}

      {selectedNode && (
        <div className="ng-graph-selection">
          <div className="min-w-0">
            <div className="font-semibold truncate">{selectedNode.label}</div>
            <div className="ng-knowledge-muted tabular-nums">
              {selectedNode.subtitle ?? DIRECTION_STYLES[selectedNode.direction].label} · связей: {selectedNode.degree}
            </div>
          </div>
          <button type="button" className="ng-knowledge-button ng-knowledge-primary" onClick={() => handleOpenNode(selectedNode)}>
            {selectedNode.kind === 'note' ? 'Открыть заметку' : selectedNode.kind === 'lesson' ? 'Открыть урок' : 'Фильтр по тегу'}
          </button>
        </div>
      )}
    </div>
  );
}
