import assert from 'node:assert/strict';
import test from 'node:test';
import { moveSyllableBoundary, syllableBoundaryLimits, syllableGroups } from '../src/domain/syllable-boundaries';
import type { TimedWord } from '../src/domain/project';

const part = (text: string, startSeconds: number, endSeconds: number): TimedWord => ({ text, startSeconds, endSeconds });

test('groups only timed pieces inside the same lexical word', () => {
  const text = '  An extraordinary  word with|a/slash';
  const words = [
    part('  An ', 1, 1.5), part('ex', 1.5, 1.65), part('tra', 1.65, 1.8), part('ordinary  ', 1.8, 2.3),
    part('word ', 2.3, 2.8), part('with|', 2.8, 3), part('a/slash', 3, 3.8),
  ];
  assert.deepEqual(syllableGroups({ text, words }), [
    { first: 1, last: 3, lexicalIndex: 1, text: 'extraordinary', startSeconds: 1.5, endSeconds: 2.3 },
    { first: 5, last: 6, lexicalIndex: 3, text: 'with|a/slash', startSeconds: 2.8, endSeconds: 3.8 },
  ]);
  assert.deepEqual(syllableGroups({ text: 'Mismatched', words }), []);
  assert.deepEqual(syllableGroups({
    text: 'New discovery',
    words: [part('New dis', 1, 1.8), part('cov', 1.8, 2), part('ery', 2, 2.3)],
  }), []);
});

test('moves the two touching fragment edges and retains outer timings', () => {
  const words = [part('A ', 1, 1.5), part('per', 1.5, 1.75), part('fect ', 1.75, 2.5), part('day', 2.5, 3)];
  const [group] = syllableGroups({ text: 'A perfect day', words });
  const moved = moveSyllableBoundary(words, group, 1, 1.8753);
  assert.deepEqual(moved, [
    words[0], part('per', 1.5, 1.875), part('fect ', 1.875, 2.5), words[3],
  ]);
  assert.equal(moved[0], words[0]);
  assert.equal(moved[3], words[3]);
  assert.equal(words[1].endSeconds, 1.75);
  assert.equal(moveSyllableBoundary(words, group, 0, 1.9), words);
});

test('clamps a divider between its surrounding edges without collapsing either fragment', () => {
  const words = [part('syn', 1, 1.4), part('chro', 1.45, 1.8), part('nize', 1.8, 2)];
  const [group] = syllableGroups({ text: 'synchronize', words });
  const limits = syllableBoundaryLimits(words, group, 1)!;
  assert.ok(limits.min > words[1].startSeconds);
  assert.ok(limits.max < words[2].endSeconds);
  const right = moveSyllableBoundary(words, group, 1, 99);
  const left = moveSyllableBoundary(words, group, 1, 0);
  assert.equal(right[1].endSeconds, limits.max);
  assert.equal(right[2].startSeconds, limits.max);
  assert.equal(left[1].endSeconds, limits.min);
  assert.equal(left[2].startSeconds, limits.min);
});
