/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { WordTimingDrafts } from '../domain/manual-timing';
import type { LyricLine } from '../domain/project';
import { moveBlocks, sameBlock, uniqueBlocks, type BlockRef } from '../domain/waveform-selection';

type GroupMove = NonNullable<ReturnType<typeof moveBlocks>>;
type TrackEvent = PointerEvent<HTMLDivElement>;
type GroupGesture = {
  pointer: number; x: number; y: number; at: number; scale: number; moved: boolean;
  lines: readonly LyricLine[]; base: BlockRef[]; mode: 'box' | 'move';
  cells: { rect: DOMRect; ref: BlockRef }[];
};
type Box = { left: number; top: number; width: number; height: number; refs: BlockRef[] };

function cellsInTrack(track: HTMLDivElement) {
  return [...track.querySelectorAll<HTMLElement>('[data-waveform-cue-id]')].map(element => {
    const { waveformCueId, wordIndex } = element.dataset;
    return { rect: element.getBoundingClientRect(), ref: {
      lineId: waveformCueId!, wordIndex: wordIndex === undefined ? undefined : Number(wordIndex),
    } };
  });
}

function marquee(event: TrackEvent, active: GroupGesture): Box {
  const left = Math.min(active.x, event.clientX), right = Math.max(active.x, event.clientX);
  const top = Math.min(active.y, event.clientY), bottom = Math.max(active.y, event.clientY);
  const track = event.currentTarget.getBoundingClientRect();
  const hits = active.cells.filter(({ rect }) =>
    rect.left <= right && rect.right >= left && rect.top <= bottom && rect.bottom >= top);
  return {
    left: left - track.left, top: top - track.top, width: right - left, height: bottom - top,
    refs: uniqueBlocks([...active.base, ...hits.map(hit => hit.ref)]),
  };
}

export function useWaveformSelection(lines: readonly LyricLine[], drafts: WordTimingDrafts, duration: number,
  enabled: boolean, seek: (time: number) => void, commit?: (move: GroupMove) => void) {
  const gesture = useRef<GroupGesture | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [move, setMove] = useState<GroupMove | null>(null);
  const [picked, setPicked] = useState<{ lines: readonly LyricLine[]; refs: BlockRef[] }>();
  const refs = picked?.lines === lines && enabled ? picked.refs : [];
  const visible = box?.refs ?? move?.selected ?? refs;
  const clear = () => setPicked(undefined);
  const cancel = () => {
    gesture.current = null;
    setBox(null);
    setMove(null);
  };

  useEffect(() => {
    if (!enabled || picked && picked.lines !== lines) { cancel(); clear(); }
  }, [enabled, picked, lines]);

  function begin(event: TrackEvent, target: BlockRef | undefined, at: number, scale: number) {
    if (!enabled || !commit) return false;
    const selected = target && refs.some(ref => sameBlock(ref, target));
    if (target && !event.shiftKey && !selected) { clear(); return false; }
    event.preventDefault();
    const element = event.currentTarget;
    element.focus({ preventScroll: true });
    if (target && event.shiftKey) {
      setPicked({ lines, refs: selected ? refs.filter(ref => !sameBlock(ref, target)) : uniqueBlocks([...refs, target]) });
      return true;
    }
    gesture.current = {
      pointer: event.pointerId, x: event.clientX, y: event.clientY, lines, at, scale, moved: false,
      base: event.shiftKey || target ? refs : [], mode: target ? 'move' : 'box', cells: target ? [] : cellsInTrack(element),
    };
    element.setPointerCapture(event.pointerId);
    return true;
  }

  function update(event: TrackEvent) {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return false;
    if (!enabled || active.lines !== lines) { cancel(); return true; }
    const dx = event.clientX - active.x;
    if (!active.moved && Math.hypot(dx, event.clientY - active.y) < 4) return true;
    active.moved = true;
    if (active.mode === 'box') setBox(marquee(event, active));
    else setMove(moveBlocks(lines, drafts, active.base, dx * active.scale, duration));
    return true;
  }

  function finish(event: TrackEvent, save: boolean) {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return false;
    cancel();
    if (!enabled || !save || active.lines !== lines) return true;
    if (!active.moved) {
      if (active.mode === 'box' && !event.shiftKey) clear();
      seek(Math.min(duration, Math.max(0, active.at)));
    } else if (active.mode === 'box') {
      const chosen = marquee(event, active).refs;
      setPicked({ lines, refs: chosen });
    } else {
      const result = moveBlocks(lines, drafts, active.base, (event.clientX - active.x) * active.scale, duration);
      if (result) {
        commit?.(result);
        setPicked({ lines: result.lines, refs: result.selected });
      }
    }
    return true;
  }
  return { refs, visible, gesture, box, move, begin, update, finish, cancel, clear };
}
