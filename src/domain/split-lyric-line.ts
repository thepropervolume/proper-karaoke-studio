/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { lyricTextFields, lyricTimingInput, lyricTimingTokens, lyricWordTokens } from './lyric-timing-text';
import type { WordTimingDrafts } from './manual-timing';
import type { LyricLine, TimedWord } from './project';

export type LyricLineSplit = {
  position: number;
  before: LyricLine;
  after: Omit<LyricLine, 'id'>;
};

function sourceOffset(input: string, textOffset: number): number {
  let offset = 0, length = 0;
  // The stored text can contain silent slash markers and escaped literal slashes.
  while (length < textOffset && offset < input.length) {
    if (input[offset] === '/') { offset++; continue; }
    offset += input[offset] === '\\' && input[offset + 1] === '/' ? 2 : 1;
    length++;
  }
  return offset;
}

function clipTimedText(words: readonly TimedWord[], from: number, to: number): TimedWord[] {
  let offset = 0;
  return words.flatMap(word => {
    const text = word.text.slice(Math.max(0, from - offset), Math.max(0, to - offset));
    offset += word.text.length;
    return !text ? [] : [text === word.text ? word : { ...word, text }];
  });
}

export function planLyricLineSplit(line: LyricLine, position: number, draft?: WordTimingDrafts[string]): LyricLineSplit | null {
  const { startSeconds, endSeconds, words } = line;
  if (draft?.length || ![position, startSeconds, endSeconds].every(Number.isFinite) ||
      position <= startSeconds || position >= endSeconds) return null;
  const lexical = lyricWordTokens(line.text);
  if (lexical.length < 2) return null;
  let length = 0;
  const boundaries = lexical.slice(0, -1).map(token => {
    const start = length + token.trimEnd().length;
    length += token.length;
    return { start, end: length };
  });
  const timed = words.length > 0;
  const tokens = timed ? words.map(word => word.text) : lyricTimingTokens(line);
  // Contradictory timing can't be partitioned without silently dropping or retiming words.
  if (timed && (tokens.join('') !== line.text || words.some(word =>
    ![word.startSeconds, word.endSeconds].every(Number.isFinite) || word.startSeconds > word.endSeconds))) return null;

  const suffixStarts: number[] = [];
  let earliest = endSeconds;
  for (let index = words.length - 1; index >= 0; index--) {
    earliest = Math.min(earliest, words[index].startSeconds);
    suffixStarts[index] = earliest;
  }
  let latest = startSeconds, offset = 0, boundary = 0;
  let best: { position: number; wordIndex: number; offset: number; distance: number } | undefined;
  for (let wordIndex = 1; wordIndex < tokens.length; wordIndex++) {
    offset += tokens[wordIndex - 1].length;
    if (timed) latest = Math.max(latest, words[wordIndex - 1].endSeconds);
    // Enhanced LRC keeps the separator on either side of the timestamp.
    while (boundaries[boundary]?.end < offset) boundary++;
    if (!boundaries[boundary] || offset < boundaries[boundary].start) continue;
    const earliestNext = suffixStarts[wordIndex];
    if (timed && latest > earliestNext) continue;
    // Cut at the playhead if it falls in the gap. Otherwise use the nearest edge
    // of a word boundary so each half keeps all its original word timings.
    const cut = timed ? Math.max(latest, Math.min(earliestNext, position)) : position;
    if (cut <= startSeconds || cut >= endSeconds) continue;
    const estimate = startSeconds + (endSeconds - startSeconds) * (wordIndex / tokens.length);
    const distance = Math.abs(position - (timed ? cut : estimate));
    if (!best || distance < best.distance) best = { position: cut, wordIndex, offset, distance };
  }
  if (!best) return null;

  const input = lyricTimingInput(line);
  const divider = sourceOffset(input, best.offset);
  const before = lyricTextFields(input.slice(0, divider).trimEnd());
  const after = lyricTextFields(input.slice(divider).trimStart());
  const leftText = line.text.slice(0, best.offset), rightText = line.text.slice(best.offset);
  if (before.text !== leftText.trimEnd() || after.text !== rightText.trimStart()) return null;
  const { id: _id, ...original } = line;
  return {
    position: best.position,
    before: { ...line, ...before, endSeconds: best.position,
      words: clipTimedText(words.slice(0, best.wordIndex), 0, before.text.length) },
    after: { ...original, ...after, startSeconds: best.position,
      words: clipTimedText(words.slice(best.wordIndex), rightText.length - after.text.length, rightText.length) },
  };
}

export function applyLyricLineSplit(plan: LyricLineSplit, rightId: string): [LyricLine, LyricLine] {
  return [plan.before, { id: rightId, ...plan.after }];
}
