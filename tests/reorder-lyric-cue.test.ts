/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { LyricLine } from '../src/domain/project';
import { reorderLyricCue } from '../src/domain/reorder-lyric-cue';

const pickup: LyricLine = { id: 'pickup', text: 'The', startSeconds: 0, endSeconds: 1, words: [] };
const first: LyricLine = {
  id: 'first', text: 'sky opens', timingText: 'sky o|pens', singer: 2, startSeconds: 2, endSeconds: 6,
  words: [
    { text: 'sky', startSeconds: 2.5, endSeconds: 3.5 },
    { text: ' o', startSeconds: 4, endSeconds: 5 },
    { text: 'pens', startSeconds: 5, endSeconds: 6 },
  ],
};
const second: LyricLine = { id: 'second', text: 'Light returns', startSeconds: 7, endSeconds: 10, words: [] };
const third: LyricLine = { id: 'third', text: 'The morning', startSeconds: 11, endSeconds: 13, words: [] };
const last: LyricLine = { id: 'last', text: 'again', startSeconds: 16, endSeconds: 17, words: [] };

const bounds = ({ startSeconds, endSeconds }: Pick<LyricLine, 'startSeconds' | 'endSeconds'>) => [startSeconds, endSeconds];

test('dragging a cue down reorders the range while preserving slots, singers, and syllable relationships', () => {
  const cues = [pickup, first, second, third, last];
  const draft = [{ startSeconds: 8, endSeconds: 9 }, {}];
  const drafts = { second: draft, last: [{}] };
  const result = reorderLyricCue(cues, drafts, 'first', 'third');
  assert.ok(result);
  assert.deepEqual(result.lines.map(({ id }) => id), ['pickup', 'second', 'third', 'first', 'last']);
  assert.deepEqual(result.lines.map(bounds), cues.map(bounds));
  assert.equal(result.lines[0], pickup);
  assert.equal(result.lines[4], last);
  assert.equal(result.lines[3].singer, 2);
  assert.equal(result.lines[3].timingText, 'sky o|pens');
  assert.deepEqual(result.lines[3].words.map(bounds), [[11.25, 11.75], [12, 12.5], [12.5, 13]]);
  assert.deepEqual(result.wordTimingDrafts.second, [{ startSeconds: 2 + 4 / 3, endSeconds: 2 + 8 / 3 }, {}]);
  assert.equal(result.wordTimingDrafts.last, drafts.last);
  assert.deepEqual(drafts.second, [{ startSeconds: 8, endSeconds: 9 }, {}]);
});

test('dragging a cue up preserves an unfinished word boundary and existing overlap between slots', () => {
  const overlap = { ...second, startSeconds: 5, endSeconds: 7 };
  const result = reorderLyricCue([first, overlap, third], { second: [{}, { endSeconds: 6.5 }] }, 'third', 'first');
  assert.ok(result);
  assert.deepEqual(result.lines.map(({ id }) => id), ['third', 'first', 'second']);
  assert.deepEqual(result.lines.map(bounds), [[2, 6], [5, 7], [11, 13]]);
  assert.deepEqual(result.lines[1].words.map(bounds), [[5.25, 5.75], [6, 6.5], [6.5, 7]]);
  assert.deepEqual(result.wordTimingDrafts.second, [{}, { endSeconds: 12.5 }]);
});

test('a zero-length slot can receive a timed cue without collapsing its words', () => {
  const untimed = { ...second, startSeconds: 0, endSeconds: 0 };
  const result = reorderLyricCue([untimed, first], {}, 'first', 'second');
  assert.ok(result);
  assert.deepEqual(result.lines.map(bounds), [[0, 4], [2, 6]]);
  assert.deepEqual(result.lines[0].words.map(bounds), [[.5, 1.5], [2, 3], [3, 4]]);
});

test('untimed lyrics reorder without adding timings and a missing or unchanged position has no edit', () => {
  const untimed = [second, third].map(line => ({ ...line, startSeconds: 0, endSeconds: 0 }));
  const drafts = { second: [{}, {}] };
  const result = reorderLyricCue(untimed, drafts, 'second', 'third');
  assert.ok(result);
  assert.equal(result.lines[0], untimed[1]);
  assert.equal(result.lines[1], untimed[0]);
  assert.equal(result.wordTimingDrafts, drafts);
  assert.equal(reorderLyricCue(untimed, drafts, 'second', 'second'), null);
  assert.equal(reorderLyricCue(untimed, drafts, 'missing', 'second'), null);
  assert.equal(reorderLyricCue(untimed, drafts, 'second', 'missing'), null);
});
