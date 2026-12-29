/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { WordTimingDrafts } from './manual-timing';
import type { LyricLine } from './project';
import { mapCueTime } from './waveform-timing';

/** Reorder the lyrics within their existing timeline positions. */
export function reorderLyricCue(lines: readonly LyricLine[], drafts: WordTimingDrafts, sourceId: string, targetId: string) {
  const from = lines.findIndex(line => line.id === sourceId);
  const to = lines.findIndex(line => line.id === targetId);
  if (from < 0 || to < 0 || from === to) return null;

  const ordered = lines.slice();
  const [source] = ordered.splice(from, 1);
  ordered.splice(to, 0, source);
  let wordTimingDrafts = drafts;
  const reordered = ordered.map((line, index) => {
    const slot = lines[index];
    if (line === slot) return line;
    const startSeconds = slot.startSeconds;
    // Untimed slots have no duration. Translate timed lyrics into them without flattening their word intervals.
    const endSeconds = slot.endSeconds === startSeconds ? startSeconds + (line.endSeconds - line.startSeconds) : slot.endSeconds;
    if (startSeconds === line.startSeconds && endSeconds === line.endSeconds) return line;

    const span = { startSeconds, endSeconds };
    const move = (time: number) => mapCueTime(line, span, time);
    if (Object.hasOwn(drafts, line.id)) {
      if (wordTimingDrafts === drafts) wordTimingDrafts = { ...drafts };
      wordTimingDrafts[line.id] = drafts[line.id].map(word => ({
        ...(word.startSeconds === undefined ? {} : { startSeconds: move(word.startSeconds) }),
        ...(word.endSeconds === undefined ? {} : { endSeconds: move(word.endSeconds) }),
      }));
    }
    return {
      ...line, ...span,
      words: line.words.map(word => ({ ...word, startSeconds: move(word.startSeconds), endSeconds: move(word.endSeconds) })),
    };
  });
  return { lines: reordered, wordTimingDrafts };
}
