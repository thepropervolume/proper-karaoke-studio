/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { selectCueSpan } from '../domain/cue-edits';
import type { LyricLine } from '../domain/project';
import { getLyricSinger, singerSlots, type LyricSinger, type StudioSinger } from '../domain/singers';
import './cue-workspace.css';

type SelectionRange = { anchor: number; base: ReadonlySet<string> };
type Drag = SelectionRange & { pointer: number; x: number; y: number; origin: number; tip: number; started: boolean };

export function SingerAssignmentDialog({ lines, singers, returnFocus, onAssign, close }: {
  lines: readonly LyricLine[]; singers: readonly StudioSinger[];
  returnFocus: HTMLElement | null;
  onAssign(slot: LyricSinger, ids: ReadonlySet<string>): void; close(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const gesture = useRef<Drag>(null);
  const range = useRef<SelectionRange>(null);
  const frame = useRef(0);
  const title = useId();
  const controls = useId();
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [slot, setSlot] = useState<LyricSinger>(1);

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    list.current?.focus();
    return () => {
      cancelAnimationFrame(frame.current);
      modal?.close();
      requestAnimationFrame(() => returnFocus?.focus());
    };
  }, [returnFocus]);

  function focusCue(index: number) {
    setCurrent(index);
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }

  function toggleCue(index: number) {
    const id = lines[index].id;
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    range.current = { anchor: index, base: selected };
    focusCue(index);
    setSelected(next);
  }

  function extendTo(index: number) {
    const start = range.current ??= { anchor: current, base: selected };
    focusCue(index);
    setSelected(selectCueSpan(lines, start.base, start.anchor, index));
  }

  function handleKeys(event: KeyboardEvent<HTMLDivElement>) {
    const { key } = event;
    const page = Math.max(1, Math.floor(event.currentTarget.clientHeight / (event.currentTarget.firstElementChild?.getBoundingClientRect().height || 34)) - 1);
    const offsets: Partial<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page, Home: -lines.length, End: lines.length };
    const offset = offsets[key];
    if (offset !== undefined) {
      event.preventDefault();
      const index = Math.max(0, Math.min(lines.length - 1, current + offset));
      if (event.shiftKey) extendTo(index);
      else { range.current = null; focusCue(index); }
    } else if (key === ' ' || key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) extendTo(current);
      else toggleCue(current);
    } else if (key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      setSelected(new Set(lines.map(line => line.id)));
    }
  }

  function advanceDrag() {
    const active = gesture.current, element = list.current;
    if (!active?.started || !element) return;
    const bounds = element.getBoundingClientRect();
    const edge = 26;
    const distance = active.y < bounds.top + edge ? active.y - bounds.top - edge
      : active.y > bounds.bottom - edge ? active.y - bounds.bottom + edge : 0;
    if (distance) element.scrollTop += Math.max(-20, Math.min(20, distance));
    const x = Math.min(bounds.right - 2, Math.max(bounds.left + 2, active.x));
    const y = Math.min(bounds.bottom - 2, Math.max(bounds.top + 2, active.y));
    const option = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-singer-cue-index]');
    if (option && element.contains(option)) {
      const index = Number(option.dataset.singerCueIndex);
      if (index !== active.tip) {
        active.tip = index;
        setCurrent(index);
        setSelected(selectCueSpan(lines, active.base, active.anchor, index));
      }
    }
    frame.current = requestAnimationFrame(advanceDrag);
  }

  return <dialog ref={dialog} className="settings-card singer-assignment" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); close(); }} onKeyDown={event => event.stopPropagation()}>
    <h2 id={title}>Assign Singer to Cues</h2>
    <p className="muted" id={controls}>Click or drag to select. Use Shift with a click, arrow key, or Page key to extend the selection.</p>
    <div ref={list} className="singer-assignment-list" role="listbox" aria-label="Lyric cues" aria-describedby={controls}
      aria-multiselectable="true" aria-activedescendant={title + '-' + current} tabIndex={0} onKeyDown={handleKeys}
      onPointerDown={event => {
        if (event.button !== 0 || event.pointerType === 'touch' || !(event.target instanceof Element)) return;
        const option = event.target.closest<HTMLElement>('[data-singer-cue-index]');
        if (!option) return;
        const index = Number(option.dataset.singerCueIndex);
        const previous = range.current ?? { anchor: current, base: selected };
        const start = event.shiftKey ? previous : { anchor: index, base: selected };
        if (event.shiftKey) extendTo(index);
        else toggleCue(index);
        gesture.current = { ...start, pointer: event.pointerId, x: event.clientX, y: event.clientY, origin: event.clientY, tip: index, started: false };
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
      }} onPointerMove={event => {
        const active = gesture.current;
        if (!active || active.pointer !== event.pointerId) return;
        active.x = event.clientX;
        active.y = event.clientY;
        if (!active.started && Math.abs(active.y - active.origin) >= 4) {
          active.started = true;
          advanceDrag();
        }
      }} onLostPointerCapture={() => { gesture.current = null; cancelAnimationFrame(frame.current); }}>
      {lines.map((line, index) => {
        const voice = getLyricSinger(line);
        const isSelected = selected.has(line.id);
        return <div key={line.id} id={title + '-' + index} role="option" aria-selected={isSelected}
          data-singer-cue-index={index} data-current={current === index || undefined}
          onClick={event => {
            // Pointer selection is handled above. Clicks synthesized without a
            // mouse, including accessibility actions, still select the option.
            if (event.detail === 0 || event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'touch') {
              if (event.shiftKey) extendTo(index);
              else toggleCue(index);
            }
          }}>
          <span className="singer-cue-check" aria-hidden="true">{isSelected ? '✓' : ''}</span>
          <span className="muted">{index + 1}</span><span>{line.text || 'Empty cue'}</span><small>{singers[voice - 1]?.name || 'Singer ' + voice}</small>
        </div>;
      })}
    </div>
    <div className="row singer-assignment-controls">
      <label className="row">Singer <select value={slot} onChange={event => setSlot(singerSlots.find(value => String(value) === event.target.value) ?? 1)}>
        {singers.map((singer, index) => <option key={index} value={singerSlots[index]}>{singer.name.trim() || 'Singer ' + (index + 1)}</option>)}
      </select></label>
      <span className="muted" aria-live="polite">{selected.size} selected</span>
      <button type="button" onClick={close}>Close</button>
      <button type="button" className="primary" disabled={!selected.size} onClick={() => {
        onAssign(slot, selected);
        range.current = null;
        setSelected(new Set());
        list.current?.focus();
      }}>Assign Selected</button>
    </div>
  </dialog>;
}
