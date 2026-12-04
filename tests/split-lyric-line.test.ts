/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { lyricTimingInput, lyricTextFields } from '../src/domain/lyric-timing-text';
import type { LyricLine } from '../src/domain/project';
import { applyLyricLineSplit, planLyricLineSplit } from '../src/domain/split-lyric-line';

const word = (text: string, startSeconds: number, endSeconds: number) => ({ text, startSeconds, endSeconds });
const timingText = 'per/fect and \\/ still be/lieve';
const original: LyricLine = {
  id: 'one', singer: 2, ...lyricTextFields(timingText), startSeconds: 1, endSeconds: 10,
  words: [word('per', 1.2, 1.5), word('fect ', 1.5, 2), word('and ', 2.5, 3),
    word('/ ', 4, 4.5), word('still ', 5, 6), word('be', 6, 7), word('lieve', 7, 8)],
};

test('split a timed cue in a gap without changing sung word or syllable timings', () => {
  const plan = planLyricLineSplit(original, 3.25);
  assert.ok(plan);
  const [first, second] = applyLyricLineSplit(plan, 'two');
  assert.equal(plan.position, 3.25);
  assert.deepEqual([first.id, first.singer, first.startSeconds, first.endSeconds], ['one', 2, 1, 3.25]);
  assert.deepEqual([second.id, second.singer, second.startSeconds, second.endSeconds], ['two', 2, 3.25, 10]);
  assert.equal(first.text, 'perfect and');
  assert.equal(second.text, '/ still believe');
  assert.equal(lyricTimingInput(first), 'per/fect and');
  assert.equal(lyricTimingInput(second), '\\/ still be/lieve');
  assert.deepEqual(first.words, [original.words[0], original.words[1], word('and', 2.5, 3)]);
  assert.deepEqual(second.words, original.words.slice(3));
});

test('snap inside a sung word to the closest safe split without breaking its syllables', () => {
  const plan = planLyricLineSplit(original, 1.51);
  assert.ok(plan);
  assert.equal(plan.position, 2);
  assert.equal(plan.before.text, 'perfect');
  assert.equal(plan.before.words.length, 2);
  assert.equal(plan.after.words[0].startSeconds, 2.5);
});

test('accept imported timings with leading whitespace attached to the next word', () => {
  const line: LyricLine = { ...original, text: 'hello world', timingText: undefined,
    words: [word('hello', 2, 4), word(' world', 4, 7)] };
  const plan = planLyricLineSplit(line, 4);
  assert.ok(plan);
  assert.deepEqual(plan.before.words, [word('hello', 2, 4)]);
  assert.deepEqual(plan.after.words, [word('world', 4, 7)]);
});

test('split untimed words at the playhead using the estimated text boundary', () => {
  const plan = planLyricLineSplit({ ...original, words: [] }, 7.1);
  assert.ok(plan);
  assert.equal(plan.position, 7.1);
  assert.deepEqual([plan.before.text, plan.after.text], ['perfect and / still', 'believe']);
  assert.equal(lyricTimingInput(applyLyricLineSplit(plan, 'two')[1]), 'be/lieve');
  assert.deepEqual([plan.before.words, plan.after.words], [[], []]);
});

test('refuse a split at a cue edge, inside one word, or over unfinished word timing', () => {
  for (const time of [0, 1, 10, 11, NaN]) assert.equal(planLyricLineSplit(original, time), null);
  assert.equal(planLyricLineSplit({ ...original, text: 'perfect', timingText: 'per/fect', words: [] }, 2), null);
  assert.equal(planLyricLineSplit({ ...original, words: [] }, 2, [{}]), null);
  assert.equal(planLyricLineSplit({ ...original, words: [word('per', 3, 2)] }, 2), null);
});

test('a split is unavailable when each word overlaps the next', () => {
  const line: LyricLine = { ...original, text: 'hello world', timingText: undefined,
    words: [word('hello ', 2, 5), word('world', 4, 7)] };
  assert.equal(planLyricLineSplit(line, 4.5), null);
});
