/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricLine, TimedWord } from './project';

export type SyllableGroup = { first: number; last: number; lexicalIndex: number; text: string; startSeconds: number; endSeconds: number };

/** Match split fragments to the original lexical word without consulting editor delimiters. */
export function syllableGroups({ text, words }: Pick<LyricLine, 'text' | 'words'>): SyllableGroup[] {
  if (words.length < 2 || words.map(word => word.text).join('') !== text) return [];
  let offset = 0;
  const offsets = words.map(({ text }) => {
    const start = offset + text.length - text.trimStart().length;
    const end = offset + text.trimEnd().length;
    offset += text.length;
    return { start, end };
  });
  const groups: SyllableGroup[] = [];
  let first = 0, lexicalIndex = -1;
  for (const match of text.matchAll(/\S+/gu)) {
    lexicalIndex++;
    const word = match[0], start = match.index;
    const end = start + word.length;
    while (offsets[first]?.end <= start) first++;
    let last = first;
    while (offsets[last]?.end < end) last++;
    if (last > first && offsets[first]?.start === start && offsets[last]?.end === end
      && words.slice(first, last + 1).every(({ startSeconds, endSeconds, text }) =>
        text.trim() && Number.isFinite(startSeconds) && Number.isFinite(endSeconds) && startSeconds >= 0 && endSeconds >= startSeconds)) {
      const startSeconds = words[first].startSeconds, endSeconds = words[last].endSeconds;
      if (endSeconds > startSeconds) groups.push({ first, last, lexicalIndex, text: word, startSeconds, endSeconds });
    }
    // An imported fragment can span several lexical words. Revisit it until its end crosses a word boundary.
    first = last;
  }
  return groups;
}

export function syllableBoundaryLimits(words: readonly TimedWord[], group: SyllableGroup, leftIndex: number) {
  if (leftIndex < group.first || leftIndex >= group.last) return null;
  const left = words[leftIndex], right = words[leftIndex + 1];
  if (!left || !right) return null;
  const lower = Math.max(group.startSeconds, left.startSeconds);
  const upper = Math.min(group.endSeconds, right.endSeconds);
  if (upper <= lower) return null;
  const margin = Math.min(.001, (upper - lower) / 3);
  const min = lower + margin, max = upper - margin;
  // A gap or overlap can exist before the first adjustment of an imported timing.
  const value = Math.min(max, Math.max(min, (left.endSeconds + right.startSeconds) / 2));
  return { min, max, value };
}

export function moveSyllableBoundary(
  words: TimedWord[], group: SyllableGroup, leftIndex: number, requested: number,
): TimedWord[] {
  const limits = syllableBoundaryLimits(words, group, leftIndex);
  if (!limits || !Number.isFinite(requested)) return words;
  const boundary = Math.min(limits.max, Math.max(limits.min, Math.round(requested * 1000) / 1000));
  const left = words[leftIndex], right = words[leftIndex + 1];
  if (left.endSeconds === boundary && right.startSeconds === boundary) return words;
  const updated = words.slice();
  updated[leftIndex] = { ...left, endSeconds: boundary };
  updated[leftIndex + 1] = { ...right, startSeconds: boundary };
  return updated;
}
