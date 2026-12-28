import { useRef } from 'react';
import type { PointerEvent } from 'react';

export interface Point {
  x: number;
  y: number;
}

interface Gesture {
  id: number;
  start: Point;
  delta: Point;
  moved: boolean;
}

export function usePointerDrag(
  move: (delta: Point) => void,
  finish?: (delta: Point) => void,
  start?: () => void,
  tap?: () => void,
) {
  const gesture = useRef<Gesture | null>(null);

  function end(event: PointerEvent<HTMLButtonElement>) {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    gesture.current = null;
    const released = event.type === 'pointerup';
    const delta = released
      ? { x: event.clientX - current.start.x, y: event.clientY - current.start.y }
      : current.delta;
    if (current.moved || Math.hypot(delta.x, delta.y) >= 6) {
      if (finish) finish(delta);
      else move(delta);
    } else if (released) {
      tap?.();
    }
  }

  return {
    handlers: {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (!event.isPrimary || event.button !== 0) return;
        start?.();
        gesture.current = {
          id: event.pointerId,
          start: { x: event.clientX, y: event.clientY },
          delta: { x: 0, y: 0 },
          moved: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        const current = gesture.current;
        if (!current || current.id !== event.pointerId) return;
        const delta = { x: event.clientX - current.start.x, y: event.clientY - current.start.y };
        if (!current.moved && Math.hypot(delta.x, delta.y) < 6) return;
        current.moved = true;
        current.delta = delta;
        move(delta);
      },
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  };
}
