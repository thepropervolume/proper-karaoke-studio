/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricLine } from './project';

const defaultCueDuration = 3;

/** Insert an empty cue in available space without retiming any existing cue. */
export function insertLyricCue(
  lines: readonly LyricLine[], anchorId: string, side: 'before' | 'after', id: string, duration = 0,
) {
  const anchorIndex = lines.findIndex(line => line.id === anchorId);
  if (anchorIndex < 0 || !id.trim() || lines.some(line => line.id === id)) return null;

  const anchor = lines[anchorIndex];
  const before = side === 'before';
  const index = before ? anchorIndex : anchorIndex + 1;
  const previous = lines.slice(0, index);
  const next = lines[index];
  const trackEnd = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  const gapStart = previous.reduce((end, line) => Math.max(end, line.endSeconds), 0);
  const gapEnd = Math.min(next?.startSeconds ?? Infinity, trackEnd);
  const position = before ? anchor.startSeconds
    : Math.max(anchor.startSeconds, Math.min(next?.startSeconds ?? anchor.endSeconds, trackEnd));
  let startSeconds = position;
  let endSeconds = position;
  if (gapStart < gapEnd) {
    startSeconds = before ? Math.max(gapStart, gapEnd - defaultCueDuration) : gapStart;
    endSeconds = before ? gapEnd : Math.min(gapEnd, gapStart + defaultCueDuration);
  }
  const line: LyricLine = {
    id, text: '', startSeconds, endSeconds, words: [],
    ...(anchor.singer === undefined ? {} : { singer: anchor.singer }),
  };
  return { lines: [...previous, line, ...lines.slice(index)], line };
}
