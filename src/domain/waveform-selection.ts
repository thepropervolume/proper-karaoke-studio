/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricLine } from './project';
import type { WordTimingDrafts } from './manual-timing';
import { shiftLyricTimings } from './shift-lyrics';
import { editTimedUnits } from './word-edits';

export type BlockRef = { lineId: string; wordIndex?: number };
export type BlockClipboard = { lines: LyricLine[]; drafts: WordTimingDrafts; start: number; end: number };

export function sameBlock(a: BlockRef, b: BlockRef) {
  return a.lineId === b.lineId && a.wordIndex === b.wordIndex;
}

/** A selected line already includes all its words. Never apply an offset twice. */
export function uniqueBlocks(items: readonly BlockRef[]) {
  const whole = new Set(items.filter(ref => ref.wordIndex === undefined).map(ref => ref.lineId));
  const seen = new Set<string>();
  return items.filter(ref => {
    const id = JSON.stringify([ref.lineId, ref.wordIndex]);
    if (ref.wordIndex !== undefined && whole.has(ref.lineId) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function blocksByLine(items: readonly BlockRef[]) {
  const groups = new Map<string, Set<number>>();
  for (const ref of uniqueBlocks(items)) {
    const words = groups.get(ref.lineId) ?? new Set<number>();
    if (ref.wordIndex !== undefined) words.add(ref.wordIndex);
    groups.set(ref.lineId, words);
  }
  return groups;
}

function blockBounds(lines: readonly LyricLine[], drafts: WordTimingDrafts, groups: Map<string, Set<number>>) {
  let start = Infinity, end = 0, found = 0;
  function track(time: number | undefined) {
    if (time === undefined) return;
    start = Math.min(start, time);
    end = Math.max(end, time);
  }
  for (const line of lines) {
    const words = groups.get(line.id);
    if (!words) continue;
    found++;
    if (words.size) {
      for (const i of words) {
        if (!line.words[i]) return null;
        track(line.words[i].startSeconds); track(line.words[i].endSeconds);
      }
    } else {
      track(line.startSeconds); track(line.endSeconds);
      for (const word of line.words) { track(word.startSeconds); track(word.endSeconds); }
      if (Object.hasOwn(drafts, line.id)) {
        for (const word of drafts[line.id]) { track(word.startSeconds); track(word.endSeconds); }
      }
    }
  }
  return found === groups.size && Number.isFinite(start) ? { start, end } : null;
}

export function moveBlocks(lines: readonly LyricLine[], drafts: WordTimingDrafts, selection: readonly BlockRef[], delta: number, duration: number) {
  const groups = blocksByLine(selection);
  const bounds = blockBounds(lines, drafts, groups);
  if (!bounds || !Number.isFinite(delta) || !(duration > 0)) return null;
  const offset = Math.max(-bounds.start, Math.min(Math.round(delta * 1000) / 1000, Math.max(0, duration - bounds.end)));
  if (!offset) return null;
  const whole = new Set([...groups].filter(([, indexes]) => !indexes.size).map(([id]) => id));
  const result = shiftLyricTimings(lines.slice(), drafts, whole, offset, duration);
  const selected: BlockRef[] = [...whole].map(lineId => ({ lineId }));
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const words = groups.get(line.id);
    if (!words?.size) continue;
    const updated = editTimedUnits(line, words, 'move', offset);
    if (!updated) return null;
    result.lines[index] = updated.cue;
    for (const wordIndex of updated.indexes) selected.push({ lineId: line.id, wordIndex });
  }
  return { lines: result.lines, wordTimingDrafts: result.drafts, selected, delta: offset, affectedIds: [...groups.keys()],
    selectedId: selected[0].lineId, selectedWordIndex: selected[0].wordIndex };
}

/** Create a timed clipboard detached from subsequent changes to selection or project state. */
export function copyBlocks(lines: readonly LyricLine[], drafts: WordTimingDrafts, selection: readonly BlockRef[]): BlockClipboard | null {
  const groups = blocksByLine(selection);
  const bounds = blockBounds(lines, drafts, groups);
  if (!bounds) return null;
  const copied: LyricLine[] = [];
  const partial: WordTimingDrafts = {};
  for (const line of lines) {
    const words = groups.get(line.id);
    if (!words) continue;
    if (words.size) {
      const selected = editTimedUnits(line, words, 'extract');
      if (!selected) return null;
      copied.push(selected.cue);
    } else {
      copied.push(line);
      if (Object.hasOwn(drafts, line.id)) partial[line.id] = drafts[line.id];
    }
  }
  return { lines: copied, drafts: partial, ...bounds };
}

export function removeBlocks(lines: readonly LyricLine[], drafts: WordTimingDrafts, selection: readonly BlockRef[]) {
  const groups = blocksByLine(selection);
  if (!blockBounds(lines, drafts, groups)) return null;
  const wordTimingDrafts = { ...drafts };
  const next: LyricLine[] = [];
  for (const line of lines) {
    const words = groups.get(line.id);
    if (!words) next.push(line);
    else if (words.size && words.size < line.words.length) {
      const rest = editTimedUnits(line, words, 'remove');
      if (!rest) return null;
      next.push(rest.cue);
    } else delete wordTimingDrafts[line.id];
  }
  return { lines: next, wordTimingDrafts, affectedIds: [...groups.keys()] };
}

/** Preserve the selection's timing, singers and spacing. Never clip a group at the song boundary. */
export function pasteBlocks(lines: readonly LyricLine[], drafts: WordTimingDrafts, clip: BlockClipboard, at: number, duration: number) {
  const offset = at - clip.start;
  if (!Number.isFinite(at) || at < 0 || !(duration > 0) || clip.end + offset > duration + .000001) return null;
  const ids = new Set(clip.lines.map(line => line.id));
  const shifted = shiftLyricTimings(clip.lines, clip.drafts, ids, offset, duration);
  const wordTimingDrafts = { ...drafts };
  const next = lines.slice();
  const affectedIds: string[] = [];
  for (const line of shifted.lines) {
    const id = crypto.randomUUID();
    if (Object.hasOwn(shifted.drafts, line.id)) wordTimingDrafts[id] = shifted.drafts[line.id];
    const index = next.findIndex(cue => cue.startSeconds > line.startSeconds);
    next.splice(index < 0 ? next.length : index, 0, { ...line, id });
    affectedIds.push(id);
  }
  return { lines: next, wordTimingDrafts, affectedIds, selectedId: affectedIds[0] };
}
