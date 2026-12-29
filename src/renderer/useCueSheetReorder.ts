/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

type Drag = {
  source: string;
  pointer: number;
  originY: number;
  x: number;
  y: number;
  started: boolean;
  target?: string;
  frame?: number;
};

export function useCueSheetReorder(inspector: RefObject<HTMLDivElement | null>, enabled: boolean, move: (source: string, target: string) => void) {
  const currentDrag = useRef<Drag>(null);
  const [preview, setPreview] = useState<{ source: string; target?: string }>();

  useEffect(() => {
    if (!enabled) setPreview(undefined);
    return () => {
      const frame = currentDrag.current?.frame;
      if (frame !== undefined) cancelAnimationFrame(frame);
      currentDrag.current = null;
    };
  }, [enabled]);

  function targetAt(x: number, y: number) {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-reorder-cue]');
    return row && inspector.current?.contains(row) ? row.dataset.reorderCue : undefined;
  }

  function followPointer(drag: Drag) {
    const scroller = inspector.current;
    if (drag !== currentDrag.current || !scroller) return;
    const bounds = scroller.getBoundingClientRect();
    if (drag.x >= bounds.left && drag.x < bounds.right) {
      const edgeSize = 28;
      if (drag.y > bounds.top - edgeSize && drag.y < bounds.top + edgeSize) scroller.scrollTop -= 12;
      if (drag.y > bounds.bottom - edgeSize && drag.y < bounds.bottom + edgeSize) scroller.scrollTop += 12;
    }
    const target = targetAt(drag.x, drag.y);
    if (drag.target !== target) {
      drag.target = target;
      setPreview({ source: drag.source, target });
    }
    drag.frame = requestAnimationFrame(() => followPointer(drag));
  }

  return {
    preview,
    start(event: PointerEvent<HTMLButtonElement>, source: string) {
      if (!enabled || event.button !== 0 || !event.isPrimary || currentDrag.current) return;
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      currentDrag.current = { source, pointer: event.pointerId, originY: event.clientY, x: event.clientX, y: event.clientY, started: false };
      event.preventDefault();
    },
    update(event: PointerEvent<HTMLDivElement>) {
      const drag = currentDrag.current;
      if (!drag || drag.pointer !== event.pointerId) return;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (!drag.started && Math.abs(drag.y - drag.originY) >= 4) {
        drag.started = true;
        setPreview({ source: drag.source });
        followPointer(drag);
      }
    },
    finish(event: PointerEvent<HTMLDivElement>, drop: boolean) {
      const drag = currentDrag.current;
      if (!drag || drag.pointer !== event.pointerId) return;
      currentDrag.current = null;
      if (drag.frame !== undefined) cancelAnimationFrame(drag.frame);
      setPreview(undefined);
      if (!drop || !drag.started || !enabled) return;
      const target = targetAt(event.clientX, event.clientY);
      if (target && target !== drag.source) move(drag.source, target);
    },
  };
}
