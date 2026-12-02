/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { LyricLine, TimedWord } from '../domain/project';
import { moveSyllableBoundary, syllableBoundaryLimits, syllableGroups, type SyllableGroup } from '../domain/syllable-boundaries';

const timestamp = (value: number) => value.toFixed(3) + ' s';
const positionIn = (time: number, group: SyllableGroup) => Math.min(100,
  Math.max(0, (time - group.startSeconds) * 100 / (group.endSeconds - group.startSeconds)));

function BoundaryHandle({ words, group, index, disabled, change }: {
  words: TimedWord[];
  group: SyllableGroup;
  index: number;
  disabled: boolean;
  change(words: TimedWord[]): void;
}) {
  const drag = useRef<{ pointerId: number; offset: number; startX: number; moved: boolean } | null>(null);
  const limits = syllableBoundaryLimits(words, group, index);
  if (!limits) return null;
  const { min, max, value } = limits;
  const position = positionIn(value, group);
  const left = words[index].text.trim(), right = words[index + 1].text.trim();
  function move(to: number) {
    if (disabled) return;
    const next = moveSyllableBoundary(words, group, index, to);
    if (next !== words) change(next);
  }
  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    if (!drag.current.moved && Math.abs(event.clientX - drag.current.startX) < 1) return;
    drag.current.moved = true;
    const track = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!track?.width) return;
    const fraction = (event.clientX - track.left - drag.current.offset) / track.width;
    move(group.startSeconds + fraction * (group.endSeconds - group.startSeconds));
  }
  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? .1 : event.altKey ? .001 : .01;
    let to: number;
    switch (event.key) {
      case 'ArrowLeft': case 'ArrowDown': to = value - step; break;
      case 'ArrowRight': case 'ArrowUp': to = value + step; break;
      case 'Home': to = min; break;
      case 'End': to = max; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    move(to);
  }
  return <button type="button" role="slider" className="syllable-divider" disabled={disabled}
    aria-label={`Boundary between ${left} and ${right} in ${group.text}`}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={timestamp(value)}
    data-tip={`At ${timestamp(value)}. Drag or use the arrow keys (10 ms). Alt adjusts by 1 ms, Shift by 100 ms.`}
    style={{ left: position + '%' }}
    onKeyDown={keyDown}
    onPointerDown={event => {
      if (event.button !== 0 || drag.current) return;
      const track = event.currentTarget.parentElement?.getBoundingClientRect();
      if (!track?.width) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      drag.current = { pointerId: event.pointerId, offset: event.clientX - track.left - track.width * position / 100,
        startX: event.clientX, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={pointerMove}
    onPointerUp={event => {
      pointerMove(event);
      if (drag.current?.pointerId === event.pointerId) drag.current = null;
    }}
    onLostPointerCapture={event => { if (drag.current?.pointerId === event.pointerId) drag.current = null; }} />;
}

export function SyllableBoundaryEditor({ line, disabled = false, onChange }: {
  line: LyricLine;
  disabled?: boolean;
  onChange(words: TimedWord[]): void;
}) {
  const groups = syllableGroups(line);
  if (!groups.length) return null;
  return <div className="syllable-boundaries" role="group" aria-label="Syllable timing">
    <strong>Syllable Timing</strong>
    {groups.map(group => {
      const parts = line.words.slice(group.first, group.last + 1);
      return <div className="syllable-word" key={group.first}>
        <div className="row spaced syllable-word-label">
          <span>{group.text}</span>
          <span>{timestamp(group.startSeconds)} – {timestamp(group.endSeconds)}</span>
        </div>
        <div className="syllable-track">
          {parts.map((part, index) => {
            const left = positionIn(part.startSeconds, group), right = positionIn(part.endSeconds, group);
            return <span key={index} className="syllable-part" title={part.text.trim()}
              style={{ left: left + '%', width: right - left + '%' }}>{part.text.trim()}</span>;
          })}
          {parts.slice(0, -1).map((_, index) => <BoundaryHandle key={index} index={group.first + index}
            words={line.words} group={group} disabled={disabled} change={onChange} />)}
        </div>
      </div>;
    })}
  </div>;
}
