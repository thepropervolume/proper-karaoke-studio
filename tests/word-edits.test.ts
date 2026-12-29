/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { lyricTextFields, lyricTimingInput } from '../src/domain/lyric-timing-text';
import type { LyricLine, TimedWord } from '../src/domain/project';
import { copyLyricWord, deleteLyricWord, editLyricWord, placeLyricWord } from '../src/domain/word-edits';

const word = (text: string, startSeconds: number, endSeconds: number): TimedWord => ({ text, startSeconds, endSeconds });
const ref = (lineId: string, wordIndex: number) => ({ lineId, wordIndex });
const timed = (id: string, startSeconds: number, endSeconds: number, words: TimedWord[]): LyricLine => ({
  id, startSeconds, endSeconds, text: words.map(word => word.text).join(''), words,
});

test('edits one syllable and keeps each timestamp, the separator, and literal slashes', () => {
  const line = timed('cue', 1, 4, [word('fin', 1, 1.5), word('al  ', 1.5, 2), word('word', 2.5, 3.5)]);
  const result = editLyricWord([line], {}, ref('cue', 1), 'a/l');
  assert.ok(result);
  assert.equal(result.lines[0].text, 'fina/l  word');
  assert.equal(lyricTimingInput(result.lines[0]), 'fin/a\\/l  word');
  assert.deepEqual(result.lines[0].words, [line.words[0], word('a/l  ', 1.5, 2), line.words[2]]);
  assert.equal(result.selectedWordIndex, 1);
  assert.equal(editLyricWord([line], {}, ref('cue', 1), 'two words'), null);
});

test('editing restores spacing in legacy timed projects without changing their word times', () => {
  const line = { ...timed('cue', 1, 4, [word('one', 1, 2), word('two', 2, 3)]), text: 'one  two' };
  const result = editLyricWord([line], {}, ref('cue', 1), 'three');
  assert.ok(result);
  assert.equal(result.lines[0].text, 'one  three');
  assert.deepEqual(result.lines[0].words, [line.words[0], word('  three', 2, 3)]);
});

test('deleting a syllable preserves its siblings, and deleting an only word removes its cue', () => {
  const line = timed('first', 0, 4, [word('be', 0, 1), word('au', 1, 2), word('ty ', 2, 3), word('now', 3, 4)]);
  const last = { ...timed('last', 5, 6, []), text: 'last' };
  const other = timed('other', 7, 8, [word('and', 7, 8)]);
  const next = deleteLyricWord([line, last, other], { last: [{}] }, ref('first', 1));
  assert.ok(next);
  assert.equal(next.lines[0].text, 'bety now');
  assert.equal(lyricTimingInput(next.lines[0]), 'be/ty now');
  assert.deepEqual(next.lines[0].words, [line.words[0], line.words[2], line.words[3]]);
  const removed = deleteLyricWord(next.lines, next.wordTimingDrafts, ref('last', 0));
  assert.ok(removed);
  assert.deepEqual(removed.lines.map(cue => cue.id), ['first', 'other']);
  assert.deepEqual(removed.wordTimingDrafts, {});
  assert.equal(removed.selectedId, 'other');
  assert.equal(removed.selectedWordIndex, undefined);
});

test('cutting a draft fragment leaves the remaining partial boundaries in order', () => {
  const line: LyricLine = { id: 'draft', ...lyricTextFields('rain/bow over'), startSeconds: 2, endSeconds: 5, words: [] };
  const result = deleteLyricWord([line], { draft: [{ startSeconds: 2 }, { endSeconds: 3 }, {}] }, ref('draft', 1));
  assert.ok(result);
  assert.equal(result.lines[0].text, 'rain over');
  assert.deepEqual(result.lines[0].words, []);
  assert.equal(result.wordTimingDrafts.draft[0].startSeconds, 2);
  assert.equal(result.wordTimingDrafts.draft[1].endSeconds, undefined);
});

test('moving a word reorders the lyric without moving or resizing the neighboring words', () => {
  const line = timed('cue', 0, 4, [word('a ', 1, 1.25), word('b ', 2, 2.25), word('c', 3, 3.25)]);
  const result = placeLyricWord([line], {}, ref('cue', 2), { at: 1.5, duration: 10, newLineId: 'new' });
  assert.ok(result);
  assert.equal(result.lines[0].text, 'a c b');
  assert.deepEqual(result.lines[0].words, [line.words[0], word('c ', 1.5, 1.75), word('b', 2, 2.25)]);
  assert.equal(result.selectedId, 'cue');
  assert.equal(result.selectedWordIndex, 1);
  assert.deepEqual(result.affectedIds, ['cue']);
});

test('moving a word into a different cue preserves each cue singer and all other word timings', () => {
  const before = { ...timed('first', 0, 3, [word('get ', 0.5, 0.75), word('off', 1, 1.375)]), singer: 2 as const };
  const after = { ...timed('next', 4, 6, [word('the ', 4, 4.25), word('stage', 5, 5.25)]), singer: 3 as const };
  const result = placeLyricWord([before, after], {}, ref('first', 1), { at: 4.5, duration: 10, newLineId: 'new' });
  assert.ok(result);
  assert.equal(result.lines[0].text, 'get');
  assert.equal(result.lines[0].singer, 2);
  assert.equal(result.lines[1].text, 'the off stage');
  assert.equal(result.lines[1].singer, 3);
  assert.deepEqual(result.lines[1].words, [after.words[0], word('off ', 4.5, 4.875), after.words[1]]);
  assert.equal(result.selectedId, 'next');
  assert.deepEqual(result.affectedIds, ['first', 'next']);
});

test('copy and paste keep an exact fractional playhead time, including in a cue gap', () => {
  const first = { ...timed('first', 1, 3, [word('copy ', 1.5, 1.875), word('me', 2, 2.5)]), singer: 2 as const };
  const last = timed('last', 8, 10, [word('final', 8, 10)]);
  const clip = copyLyricWord([first, last], {}, ref('first', 0));
  assert.ok(clip);
  const at = 6.543217;
  const gap = placeLyricWord([first, last], {}, clip, { at, duration: 10, newLineId: 'pasted' });
  assert.ok(gap);
  assert.deepEqual(gap.lines.map(line => line.id), ['first', 'pasted', 'last']);
  assert.equal(gap.lines[0], first);
  assert.equal(gap.lines[2], last);
  assert.deepEqual(gap.lines[1].words, [word('copy', at, at + .375)]);
  assert.equal(gap.lines[1].singer, 2);
  assert.equal(gap.selectedWordIndex, 0);

  const nearEnd = placeLyricWord([first, last], {}, clip, { at: 9.875, duration: 10, newLineId: 'pasted' });
  assert.ok(nearEnd);
  assert.deepEqual(nearEnd.lines[1].words, [word('final ', 8, 10), word('copy', 9.875, 10)]);
  assert.deepEqual(nearEnd.affectedIds, ['last']);
});

test('pasting into an existing partial draft preserves unknown timing fields', () => {
  const line: LyricLine = { id: 'draft', text: 'a b', startSeconds: 1, endSeconds: 3, words: [] };
  const drafts = { draft: [{ startSeconds: 1 }, { startSeconds: 2, endSeconds: 3 }] };
  const result = placeLyricWord([line], drafts, { text: 'new', duration: .375 }, { at: 1.5, duration: 5, newLineId: 'new' });
  assert.ok(result);
  assert.equal(result.lines[0].text, 'a new b');
  assert.deepEqual(result.lines[0].words, []);
  assert.equal(result.wordTimingDrafts.draft[0].endSeconds, undefined);
  assert.deepEqual(result.wordTimingDrafts.draft[1], { startSeconds: 1.5, endSeconds: 1.875 });
  assert.deepEqual(result.wordTimingDrafts.draft[2], drafts.draft[1]);
  assert.equal(result.selectedWordIndex, 1);
});
