/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { completedDraftWords, type WordTimingDrafts } from './manual-timing';
import type { LyricLine } from './project';
import { lyricTextFields, lyricTimingInput, lyricTimingTokens, remapTimedWords } from './lyric-timing-text';

export function selectCueSpan(lines: readonly LyricLine[], base: ReadonlySet<string>, first: number, last: number) {
  return new Set([...base, ...lines.slice(Math.min(first, last), Math.max(first, last) + 1).map(line => line.id)]);
}

function lineWords(line: LyricLine, tokens: readonly string[]) {
  if (tokens.length === line.words.length && tokens.every((token, index) => token === line.words[index].text)) return line.words;
  return remapTimedWords(line.words, tokens);
}

/** Keep the first cue's identity/singer and preserve authored timing, including incomplete drafts. */
export function mergeAdjacentCues(lines: readonly LyricLine[], drafts: WordTimingDrafts, firstIndex: number) {
  const first = lines[firstIndex], second = lines[firstIndex + 1];
  if (!first || !second) return null;
  const separator = first.text && second.text && !/\s$/.test(first.text) && !/^\s/.test(second.text) ? ' ' : '';
  const text = lyricTextFields(lyricTimingInput(first) + separator + lyricTimingInput(second));
  const tokens = [lyricTimingTokens(first), lyricTimingTokens(second)];
  const timed = [lineWords(first, tokens[0]), lineWords(second, tokens[1])];
  const { [first.id]: firstDraft, [second.id]: secondDraft, ...wordTimingDrafts } = drafts;
  const bounds = [...timed[0], ...timed[1]];
  const line: LyricLine = {
    ...first, ...text, words: [],
    startSeconds: Math.min(first.startSeconds, second.startSeconds, ...bounds.map(word => word.startSeconds)),
    endSeconds: Math.max(first.endSeconds, second.endSeconds, ...bounds.map(word => word.endSeconds)),
  };
  if (firstDraft || secondDraft || bounds.length) {
    const combined = lyricTimingTokens(line);
    const fields = [firstDraft ?? timed[0], secondDraft ?? timed[1]];
    const values = tokens.flatMap((list, side) => list.map((_, index) => fields[side][index] ?? {}));
    // Separators can attach to either neighboring word. Match by token order and
    // keep the original timestamps instead of shifting any already timed lyrics.
    if (combined.length !== values.length) return null;
    const draft = values.map(({ startSeconds, endSeconds }) => ({ startSeconds, endSeconds }));
    const finished = completedDraftWords(line, draft);
    if (finished) line.words = finished;
    else wordTimingDrafts[first.id] = draft;
  }
  return { lines: [...lines.slice(0, firstIndex), line, ...lines.slice(firstIndex + 2)], wordTimingDrafts, line, removed: second };
}

export function removeLyricCue(lines: readonly LyricLine[], drafts: WordTimingDrafts, id: string) {
  const index = lines.findIndex(line => line.id === id);
  if (index < 0) return null;
  const { [id]: _draft, ...wordTimingDrafts } = drafts;
  return {
    lines: [...lines.slice(0, index), ...lines.slice(index + 1)], wordTimingDrafts,
    selectedId: (lines[index + 1] ?? lines[index - 1])?.id,
  };
}
