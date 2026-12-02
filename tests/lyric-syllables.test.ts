/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { LyricLine } from '../src/domain/project';
import { lyricTextFields, lyricTimingTokens } from '../src/domain/lyric-timing-text';
import { suggestLyricSyllables } from '../src/domain/lyric-syllables';

function cue(timingText: string, words: LyricLine['words'] = []): LyricLine {
  return { id: 'example', startSeconds: 10, endSeconds: 40, words, ...lyricTextFields(timingText) };
}

test('suggests English spelling breaks while retaining spacing, punctuation, and case', () => {
  const original = cue('  “PERFECT,” beautiful!  a\\/b');
  const result = suggestLyricSyllables(original, 'en-US');
  assert.equal(result.splitWords, 2);
  assert.equal(result.line.timingText, '  “PER/FECT,” beau/ti/ful!  a\\/b');
  assert.equal(result.line.text, original.text);
  assert.deepEqual(result.line.words, []);
  assert.equal(result.line.startSeconds, original.startSeconds);
  assert.equal(result.line.endSeconds, original.endSeconds);
  assert.deepEqual(lyricTimingTokens(result.line), ['  “PER', 'FECT,” ', 'beau', 'ti', 'ful!  ', 'a/b']);
});

test('keeps manually split timed words and divides only each new word interval evenly', () => {
  const manualFirst = { text: 'Per', startSeconds: 10, endSeconds: 10.2 };
  const manualSecond = { text: 'fect ', startSeconds: 10.2, endSeconds: 11.8 };
  const kept = { text: 'day.', startSeconds: 21, endSeconds: 30 };
  const original = cue('Per/fect beautiful day.', [manualFirst, manualSecond,
    { text: 'beautiful ', startSeconds: 12, endSeconds: 18 }, kept]);
  const result = suggestLyricSyllables(original);
  assert.equal(result.splitWords, 1);
  assert.equal(result.line.timingText, 'Per/fect beau/ti/ful day.');
  assert.deepEqual(result.line.words, [manualFirst, manualSecond,
    { text: 'beau', startSeconds: 12, endSeconds: 14 }, { text: 'ti', startSeconds: 14, endSeconds: 16 },
    { text: 'ful ', startSeconds: 16, endSeconds: 18 }, kept]);
  assert.strictEqual(result.line.words[1], manualSecond);
  assert.strictEqual(result.line.words.at(-1), kept);
  assert.strictEqual(suggestLyricSyllables(result.line).line, result.line);
});

test('treats imported word fragments as existing splits even without timing text', () => {
  const start = { text: 'Pe', startSeconds: 10, endSeconds: 11 };
  const end = { text: 'rfect ', startSeconds: 11, endSeconds: 15 };
  const original = cue('Perfect darling', [start, end, { text: 'darling', startSeconds: 16, endSeconds: 18 }]);
  const result = suggestLyricSyllables(original);
  assert.equal(result.splitWords, 1);
  assert.equal(result.line.timingText, 'Pe/rfect dar/ling');
  assert.deepEqual(result.line.words.slice(0, 2), [start, end]);
  assert.equal(result.line.words[2].endSeconds, 17);
});

test('leaves unsupported languages and untrustworthy cue representations alone', () => {
  const english = cue('Beautiful');
  const punctuated = cue('café well-known couldn’t beautiful\\/darling');
  const invalid = cue('Beautiful', [{ text: 'different', startSeconds: 10, endSeconds: 11 }]);
  const blank = cue('  ');
  for (const original of [punctuated, invalid, blank]) assert.strictEqual(suggestLyricSyllables(original).line, original);
  assert.deepEqual(suggestLyricSyllables(english, 'fr'), { line: english, splitWords: 0 });
});
