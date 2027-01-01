import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { Grip, Maximize2, Minus, NotebookPen, Quote } from 'lucide-react';
import { useMotionDisabled } from '../../components/PortalMotion';
import { NoteSaveStatus } from './NoteSaveStatus';
import type { NoteDraft } from './useNoteDraft';
import { usePointerDrag, type Point } from './usePointerDrag';

const ORB_SIZE = 48;
const EDGE_GAP = 10;
const POSITION_KEY = 'netguard_notes_orb_position';

interface Anchor {
  edge: 'left' | 'right';
  height: number;
}

interface Bounds {
  left: number;
  width: number;
  height: number;
}

interface Box extends Point {
  width: number;
  height: number;
}

interface FloatingNotesProps {
  draft: NoteDraft;
  title: string;
  lessonId?: string;
  blocked: boolean;
  holdToAiEnabled?: boolean;
  holdDurationMs?: number;
  onHoldToAi?: () => void;
  onHoldStartSfx?: () => void;
  onUserGestureUnlock?: () => void;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function readAnchor(): Anchor {
  try {
    const anchor = JSON.parse(localStorage.getItem(POSITION_KEY) ?? 'null') as Partial<Anchor> | null;
    if (anchor && (anchor.edge === 'left' || anchor.edge === 'right') &&
      typeof anchor.height === 'number' && Number.isFinite(anchor.height)) {
      return { edge: anchor.edge, height: clamp(anchor.height, 0, 1) };
    }
  } catch {
    // Use the default position if storage is unavailable.
  }
  return { edge: 'right', height: 1 };
}

function measureBounds(): Bounds {
  const viewportWidth = document.documentElement.clientWidth;
  const rawHeight = Math.floor(window.visualViewport?.height ?? window.innerHeight);
  const mobileBottomClearance = viewportWidth < 1024 ? 72 : 0;
  return {
    left: document.querySelector('.ng-portal-content')?.getBoundingClientRect().left ?? 0,
    width: viewportWidth,
    height: Math.max(240, rawHeight - mobileBottomClearance),
  };
}

function fitBox(box: Box, bounds: Bounds): Box {
  const maxWidth = Math.max(1, bounds.width - bounds.left - EDGE_GAP * 2);
  const maxHeight = Math.max(1, bounds.height - EDGE_GAP * 2);
  const width = clamp(box.width, Math.min(260, maxWidth), maxWidth);
  const height = clamp(box.height, Math.min(215, maxHeight), maxHeight);
  return {
    width,
    height,
    x: clamp(box.x, bounds.left + EDGE_GAP, bounds.width - width - EDGE_GAP),
    y: clamp(box.y, EDGE_GAP, bounds.height - height - EDGE_GAP),
  };
}

function arrowDelta(event: KeyboardEvent<HTMLButtonElement>): Point | undefined {
  const step = event.shiftKey ? 40 : 12;
  switch (event.key) {
    case 'ArrowLeft': return { x: -step, y: 0 };
    case 'ArrowRight': return { x: step, y: 0 };
    case 'ArrowUp': return { x: 0, y: -step };
    case 'ArrowDown': return { x: 0, y: step };
  }
}

export function FloatingNotes({
  draft,
  title,
  lessonId,
  blocked,
  holdToAiEnabled = false,
  holdDurationMs = 500,
  onHoldToAi,
  onHoldStartSfx,
  onUserGestureUnlock,
}: FloatingNotesProps) {
  const [bounds, setBounds] = useState(measureBounds);
  const [anchor, setAnchor] = useState(readAnchor);
  const [dragPoint, setDragPoint] = useState<Point | null>(null);
  const [holdProgress, setHoldProgress] = useState(0);
  const holdTimerRef = useRef<number | null>(null);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);
  const holdTriggeredRef = useRef(false);
  const holdMovedRef = useRef(false);
  const holdOriginRef = useRef<Point | null>(null);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const motionDisabled = useMotionDisabled();
  const [box, setBox] = useState<Box | null>(null);
  const [selection, setSelection] = useState<{ lessonId: string; text: string } | null>(null);
  const [hidden, setHidden] = useState(document.hidden);
  const boxStart = useRef<Box | null>(null);
  const ballStart = useRef<Point | null>(null);
  const orbRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const focusEditor = useRef(false);
  const panelId = useId();
  const headingId = useId();

  useEffect(() => {
    const measure = () => setBounds(measureBounds());
    const viewport = window.visualViewport;
    const content = document.querySelector('.ng-portal-content');
    const observer = new ResizeObserver(measure);
    if (content) observer.observe(content);
    window.addEventListener('resize', measure);
    viewport?.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      viewport?.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    setSelection(null);
    if (!lessonId) return;
    const capture = () => {
      const current = document.getSelection();
      const content = document.querySelector('[data-lesson-id]');
      if (!current || !content || content.getAttribute('data-lesson-id') !== lessonId) return;
      const text = current.toString().trim();
      if (text && content.contains(current.anchorNode) && content.contains(current.focusNode)) {
        setSelection({ lessonId, text });
      }
    };
    document.addEventListener('selectionchange', capture);
    return () => document.removeEventListener('selectionchange', capture);
  }, [lessonId]);

  const left = bounds.left + EDGE_GAP;
  const right = bounds.width - ORB_SIZE - EDGE_GAP;
  const travel = Math.max(0, bounds.height - ORB_SIZE - EDGE_GAP * 2);
  const resting = { x: anchor.edge === 'left' ? left : right, y: EDGE_GAP + travel * anchor.height };
  const position = dragPoint ?? resting;
  const panel = box ? fitBox(box, bounds) : null;
  const locked = draft.status === 'loading' || draft.status === 'read-error';

  function snap(point: Point, forcedEdge?: Anchor['edge']) {
    const next: Anchor = {
      edge: forcedEdge ?? (point.x < (left + right) / 2 ? 'left' : 'right'),
      height: travel ? clamp((point.y - EDGE_GAP) / travel, 0, 1) : 0,
    };
    setDragPoint(null);
    setAnchor(next);
    try {
      localStorage.setItem(POSITION_KEY, JSON.stringify(next));
    } catch {
      // The position is retained for this visit.
    }
  }


  const finishClose = useCallback(() => {
    setClosing(false);
    setOpen(false);
    requestAnimationFrame(() => orbRef.current?.focus({ preventScroll: true }));
  }, []);

  const close = useCallback(() => {
    if (motionDisabled || document.hidden) finishClose();
    else setClosing(true);
  }, [finishClose, motionDisabled]);

  useEffect(() => {
    if (!closing) return;
    if (blocked || hidden || motionDisabled) {
      finishClose();
      return;
    }
    const timer = window.setTimeout(finishClose, 200);
    return () => window.clearTimeout(timer);
  }, [blocked, closing, finishClose, hidden, motionDisabled]);

  const show = useCallback(() => {
    const width = 410;
    const height = 350;
    const origin = fitBox({
      width, height,
      x: anchor.edge === 'left' ? left : right + ORB_SIZE - width,
      y: EDGE_GAP + travel * anchor.height + ORB_SIZE - height,
    }, bounds);
    setBox((existing) => existing ?? origin);
    focusEditor.current = true;
    setOpen(true);
  }, [anchor, bounds, left, right, travel]);

  const cancelHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    holdOriginRef.current = null;
    setHoldProgress(0);
  }, []);

  useEffect(() => cancelHold, [cancelHold]);

  const orbDrag = usePointerDrag(
    ({ x, y }) => {
      if (Math.hypot(x, y) >= 8) {
        holdMovedRef.current = true;
        cancelHold();
      }
      if (!ballStart.current || holdTriggeredRef.current) return;
      setDragPoint({
        x: clamp(ballStart.current.x + x, left, right),
        y: clamp(ballStart.current.y + y, EDGE_GAP, EDGE_GAP + travel),
      });
    },
    ({ x, y }) => {
      cancelHold();
      if (holdTriggeredRef.current) {
        holdTriggeredRef.current = false;
        return;
      }
      if (ballStart.current) snap({ x: ballStart.current.x + x, y: ballStart.current.y + y });
    },
    () => {
      ballStart.current = position;
      holdTriggeredRef.current = false;
      holdMovedRef.current = false;
    },
    () => {
      const wasHeld = holdTriggeredRef.current;
      cancelHold();
      if (wasHeld) {
        holdTriggeredRef.current = false;
        return;
      }
      show();
    },
  );

  const startHoldTracking = () => {
    if (!holdToAiEnabled || !onHoldToAi) return;
    cancelHold();
    holdTriggeredRef.current = false;
    holdStartRef.current = performance.now();
    const duration = Math.max(350, Math.min(900, holdDurationMs));

    const tick = (now: number) => {
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(1, elapsed / duration);
      setHoldProgress(pct);
      if (pct < 1 && !holdMovedRef.current) {
        holdRafRef.current = requestAnimationFrame(tick);
      }
    };
    holdRafRef.current = requestAnimationFrame(tick);

    holdTimerRef.current = window.setTimeout(() => {
      if (holdMovedRef.current) return;
      holdTriggeredRef.current = true;
      setHoldProgress(0);
      holdTimerRef.current = null;
      onHoldStartSfx?.();
      onHoldToAi();
    }, duration);
  };

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (blocked || event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyN') {
        event.preventDefault();
        if (open) close();
        else show();
      } else if (open && event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [blocked, close, open, show]);

  useEffect(() => {
    if (open && !locked && focusEditor.current) {
      focusEditor.current = false;
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [locked, open]);

  const shiftPanel = (delta: Point, resize: boolean, source: Box | null) => {
    if (!source) return;
    const next = resize ? { ...source, width: source.width + delta.x, height: source.height + delta.y }
      : { ...source, x: source.x + delta.x, y: source.y + delta.y };
    setBox(fitBox(next, bounds));
  };
  const moveDrag = usePointerDrag((delta) => shiftPanel(delta, false, boxStart.current), undefined, () => { boxStart.current = panel; });
  const resizeDrag = usePointerDrag((delta) => shiftPanel(delta, true, boxStart.current), undefined, () => { boxStart.current = panel; });

  const handlePanelArrows = (event: KeyboardEvent<HTMLButtonElement>, resize: boolean) => {
    const delta = arrowDelta(event);
    if (!delta) return;
    event.preventDefault();
    shiftPanel(delta, resize, panel);
  };

  const quote = selection?.lessonId === lessonId ? selection?.text : undefined;

  return (
    <div className="ng-floating-notes" data-page-hidden={hidden} hidden={blocked}>
      {!open && (
        <button
          ref={orbRef}
          type="button"
          className="ng-note-orb"
          aria-label={holdToAiEnabled ? 'Клик — Заметки, удержание — AI-Агент' : 'Открыть заметки'}
          aria-keyshortcuts={holdToAiEnabled ? 'Alt+N Alt+Space' : 'Alt+N'}
          aria-expanded={false}
          aria-controls={panelId}
          title={holdToAiEnabled ? 'Клик — Заметки · Удержание — AI-Агент' : 'Заметки · Alt+N'}
          data-dragging={dragPoint !== null}
          style={{ transform: `translate3d(${position.x}px, ${position.y}px, 0)` }}
          onPointerDown={(event) => {
            onUserGestureUnlock?.();
            orbDrag.handlers.onPointerDown(event);
            if (event.isPrimary && event.button === 0) {
              holdOriginRef.current = { x: event.clientX, y: event.clientY };
              startHoldTracking();
            }
          }}
          onPointerMove={(event) => {
            if (holdOriginRef.current) {
              const dist = Math.hypot(event.clientX - holdOriginRef.current.x, event.clientY - holdOriginRef.current.y);
              if (dist >= 8) {
                holdMovedRef.current = true;
                cancelHold();
              }
            }
            orbDrag.handlers.onPointerMove(event);
          }}
          onPointerUp={(event) => {
            onUserGestureUnlock?.();
            cancelHold();
            orbDrag.handlers.onPointerUp(event);
          }}
          onPointerCancel={(event) => {
            cancelHold();
            orbDrag.handlers.onPointerCancel(event);
          }}
          onLostPointerCapture={(event) => {
            cancelHold();
            orbDrag.handlers.onLostPointerCapture(event);
          }}
          onContextMenu={(event) => {
            if (holdToAiEnabled) event.preventDefault();
          }}
          onClick={(event) => { if (event.detail === 0) show(); }}
          onKeyDown={(event) => {
            const delta = arrowDelta(event);
            if (!delta) return;
            event.preventDefault();
            snap({ x: position.x, y: position.y + delta.y }, delta.x < 0 ? 'left' : delta.x > 0 ? 'right' : anchor.edge);
          }}
        >
          {holdProgress > 0.04 && (
            <svg className="ng-orb-charge-ring" viewBox="0 0 64 64" aria-hidden="true">
              <circle
                cx="32"
                cy="32"
                r="28"
                fill="none"
                stroke="rgba(16,185,129,0.22)"
                strokeWidth="3.5"
              />
              <circle
                cx="32"
                cy="32"
                r="28"
                fill="none"
                stroke="#34D399"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 28}
                strokeDashoffset={2 * Math.PI * 28 * (1 - holdProgress)}
                style={{ filter: 'drop-shadow(0 0 6px rgba(52,211,153,0.9))' }}
              />
            </svg>
          )}
          <NotebookPen className="ng-note-orb-icon" size={21} aria-hidden="true" />
          <span className="ng-note-orb-sparks" aria-hidden="true" />
        </button>
      )}
      {open && panel && (
        <section
          id={panelId}
          role="dialog"
          aria-labelledby={headingId}
          className="ng-note-window"
          data-closing={closing}
          inert={closing}
          style={{
            left: panel.x, top: panel.y, width: panel.width, height: panel.height,
            '--note-origin': `${clamp(resting.x + ORB_SIZE / 2 - panel.x, 0, panel.width)}px ${clamp(resting.y + ORB_SIZE / 2 - panel.y, 0, panel.height)}px`,
          } as CSSProperties}
        >
          <header className="ng-note-window-header">
            <button type="button" className="ng-note-icon-button ng-note-grip" aria-label="Переместить окно заметок" title="Переместить окно · стрелки" {...moveDrag.handlers} onKeyDown={(event) => handlePanelArrows(event, false)}>
              <Grip size={20} aria-hidden="true" />
            </button>
            <h2 id={headingId}>{title}</h2>
            <button type="button" className="ng-note-icon-button" onClick={close} aria-label="Свернуть заметки" title="Свернуть заметки · Esc">
              <Minus size={20} aria-hidden="true" />
            </button>
          </header>
          <textarea
            ref={inputRef}
            aria-label="Текст заметки"
            spellCheck={false}
            readOnly={locked}
            value={draft.body}
            onChange={(event) => draft.change(event.target.value)}
            placeholder="Запишите главное…"
          />
          <footer className="ng-note-window-footer">
            <div className="min-w-0">
              <NoteSaveStatus draft={draft} />
              {lessonId && (
                <button type="button" className="ng-note-action ng-note-quote" disabled={!quote || locked} onClick={() => {
                  if (!quote) return;
                  const markdown = quote.split(/\r?\n/).map((line) => `> ${line}`).join('\n');
                  draft.change(draft.body ? `${draft.body}\n\n${markdown}` : markdown);
                  setSelection(null);
                  inputRef.current?.focus({ preventScroll: true });
                }}>
                  <Quote size={14} aria-hidden="true" />
                  Вставить цитату
                </button>
              )}
            </div>
            <button type="button" className="ng-note-icon-button ng-note-resize" aria-label="Изменить размер окна заметок" title="Изменить размер · стрелки" {...resizeDrag.handlers} onKeyDown={(event) => handlePanelArrows(event, true)}>
              <Maximize2 size={16} aria-hidden="true" />
            </button>
          </footer>
        </section>
      )}
    </div>
  );
}
