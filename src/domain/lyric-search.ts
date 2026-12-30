/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { lyricTextFields, lyricTimingInput, lyricTimingTokens, lyricWordTokens } from './lyric-timing-text';
import type { WordTimingDrafts } from './manual-timing';
import type { LyricLine } from './project';
import { readTimedText } from './word-edits';

export type LyricQuery = { pattern: string; regex?: boolean; caseSensitive?: boolean };
export type LyricHit = {
  lineId: string; cue: number; index: number; text: string; startSeconds: number;
  wordIndex?: number; captures?: string[]; groups?: Record<string, string>;
};

function spans(tokens: string[]) {
  let offset = 0;
  return tokens.map(token => {
    const start = offset + token.length - token.trimStart().length;
    const end = offset + token.trimEnd().length;
    offset += token.length;
    return { start, end };
  });
}

/** Search displayed lyrics, including across syllable boundaries. Never search the timing delimiters. */
export function findLyrics(lines: readonly LyricLine[], query: LyricQuery): LyricHit[] {
  if (!query.pattern) throw new Error('Enter a search term.');
  const pattern = query.regex ? query.pattern : query.pattern.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&');
  const expression = new RegExp(pattern, query.caseSensitive ? 'gu' : 'giu');
  const hits: LyricHit[] = [];
  lines.forEach((line, lineIndex) => {
    const tokens = line.words.length ? spans(readTimedText(line) ?? []) : [];
    for (const match of line.text.matchAll(expression)) {
      if (hits.length >= 25000) throw new Error('More than 25,000 matches. Narrow your search.');
      const index = match.index!;
      const wordIndex = tokens.findIndex(token => token.end > index);
      hits.push({
        lineId: line.id, cue: lineIndex + 1, index, text: match[0],
        startSeconds: line.words[wordIndex]?.startSeconds ?? line.startSeconds,
        ...(wordIndex >= 0 ? { wordIndex } : {}),
        ...(query.regex ? { captures: match.slice(1), groups: match.groups } : {}),
      });
    }
  });
  return hits;
}

function replacementFor(hit: LyricHit, replacement: string) {
  const captures = hit.captures;
  if (!captures) return replacement;
  return replacement.replace(/\$(\$|&|\d{1,2}|<[^>]*>)/g, (raw: string, key: string) => {
    if (key === '$') return '$';
    if (key === '&') return hit.text;
    if (key.startsWith('<')) return hit.groups ? hit.groups[key.slice(1, -1)] ?? '' : raw;
    if (Number(key) > 0 && Number(key) <= captures.length) return captures[Number(key) - 1] ?? '';
    if (key.length === 2 && Number(key[0]) > 0 && Number(key[0]) <= captures.length) {
      return (captures[Number(key[0]) - 1] ?? '') + key[1];
    }
    return raw;
  });
}

type Edit = { from: number; to: number; value: string };
type Draft = WordTimingDrafts[string][number];

// Map boundaries outside replacements exactly. A split inside a changed word can
// still be retained if the replacement has space for both syllables.
function mapOffset(offset: number, edits: Edit[], right: boolean) {
  let delta = 0;
  for (const { from, to, value } of edits) {
    if (offset < from || offset === from && !right) break;
    if (offset < to) return delta + from + Math.round((offset - from) / (to - from) * value.length);
    delta += value.length - (to - from);
  }
  return offset + delta;
}

function applyEdits(line: LyricLine, edits: Edit[], drafts: WordTimingDrafts) {
  let previous = 0, text = '';
  for (const edit of edits) {
    text += line.text.slice(previous, edit.from) + edit.value;
    if (text.length > 100000) throw new Error('The replacement makes a cue too long.');
    previous = edit.to;
  }
  text += line.text.slice(previous);
  if (text === line.text) return line;
  const oldTokens = line.words.length ? readTimedText(line) : lyricTimingTokens(line);
  if (!oldTokens) throw new Error('The words on a matching line do not match its text. Edit that line first.');
  const before = spans(oldTokens);
  const boundaries: number[] = [];
  for (let index = 1; index < before.length; index++) {
    if (before[index - 1].end !== before[index].start) continue;
    const point = mapOffset(before[index].start, edits, false);
    if (point > 0 && point < text.length && !/\s/u.test(text.slice(point - 1, point + 1))
        && !/[\uDC00-\uDFFF]/.test(text[point]) && point !== boundaries.at(-1)) boundaries.push(point);
  }
  const tokens: string[] = [];
  previous = 0;
  for (const end of [...boundaries, text.length]) {
    tokens.push(...lyricWordTokens(text.slice(previous, end)));
    previous = end;
  }
  const timingInput = lyricTimingInput({ ...line, text, timingText: undefined,
    words: tokens.map(text => ({ text, startSeconds: 0, endSeconds: 0 })) });
  const updated: LyricLine = { ...line, ...lyricTextFields(timingInput), words: [] };
  const oldTimes: Draft[] | undefined = line.words.length ? line.words : Object.hasOwn(drafts, line.id) ? drafts[line.id] : undefined;
  if (!oldTimes) return updated;
  delete drafts[line.id];
  if (!tokens.length) return updated;
  const after = spans(tokens);
  // Anchor unchanged words by their exact position, even when a word repeats.
  // Interpolate only the changed runs. Equal-size edits keep every endpoint.
  const times: Draft[] = [];
  let source = 0;
  function fillUntil(oldEnd: number, newEnd: number) {
    const count = newEnd - times.length;
    if (oldEnd - source === count) {
      times.push(...oldTimes!.slice(source, oldEnd));
    } else if (count > 0) {
      const from = (source < oldEnd ? oldTimes![source]?.startSeconds : oldTimes![source - 1]?.endSeconds) ?? line.startSeconds;
      const to = (source < oldEnd ? oldTimes![oldEnd - 1]?.endSeconds : oldTimes![source]?.startSeconds) ?? line.endSeconds;
      const length = Math.max(0, to - from);
      for (let index = 0; index < count; index++) {
        times.push(line.words.length ? { startSeconds: from + length * index / count, endSeconds: from + length * (index + 1) / count } : {});
      }
    }
    source = oldEnd;
  }
  const newStarts = new Map(after.map(({ start }, i) => [start, i]));
  before.forEach(({ start, end }, i) => {
    const j = newStarts.get(mapOffset(start, edits, true));
    if (j === undefined || j < times.length || after[j].end !== mapOffset(end, edits, false)) return;
    if (tokens[j].trim() !== oldTokens[i].trim()) return;
    fillUntil(i, j);
    times.push(oldTimes[i]);
    source++;
  });
  fillUntil(before.length, after.length);
  if (line.words.length) {
    updated.words = tokens.map((text, i) => ({ text, startSeconds: times[i].startSeconds!, endSeconds: times[i].endSeconds! }));
  } else drafts[line.id] = times;
  return updated;
}

/** One transaction, using the same match set shown in the UI. */
export function replaceLyrics(lines: readonly LyricLine[], drafts: WordTimingDrafts, hits: readonly LyricHit[], replacement: string) {
  if (/[\r\n]/.test(replacement)) throw new Error('Use a single line of replacement text.');
  const byCue = new Map<string, Edit[]>();
  for (const hit of hits) {
    const line = lines[hit.cue - 1];
    if (!line || line.id !== hit.lineId || line.text.slice(hit.index, hit.index + hit.text.length) !== hit.text) {
      throw new Error('The lyrics changed. Search again.');
    }
    const edits = byCue.get(hit.lineId) ?? [];
    edits.push({ from: hit.index, to: hit.index + hit.text.length, value: replacementFor(hit, replacement) });
    byCue.set(hit.lineId, edits);
  }
  const wordTimingDrafts = { ...drafts };
  const affectedIds: string[] = [];
  const next = lines.map(line => {
    const edits = byCue.get(line.id);
    if (!edits) return line;
    const updated = applyEdits(line, edits, wordTimingDrafts);
    if (updated !== line) affectedIds.push(line.id);
    return updated;
  });
  return { lines: next, wordTimingDrafts, affectedIds, selectedId: affectedIds[0] };
}
