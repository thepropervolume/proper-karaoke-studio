/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { planFlaggedLyricSync } from '../src/domain/flagged-lyric-sync';
import type { LyricLine } from '../src/domain/project';

function cue(id: string, startSeconds: number, endSeconds: number): LyricLine {
  return { id, text: 'Cue ' + id, startSeconds, endSeconds, words: [] };
}

test('syncs contiguous flagged lyrics together and crops each group at its own neighboring cues', () => {
  const lyrics = [cue('a', 2, 3), cue('b', 5, 6), cue('c', 6, 8), cue('d', 9, 10), cue('e', 30, 31), cue('f', 40, 42)];
  const plan = planFlaggedLyricSync(lyrics, new Set(['b', 'c', 'e', 'removed']), 150);
  assert.deepEqual(plan, { sections: [
    { startIndex: 1, endIndex: 2, startSeconds: 3, endSeconds: 9 },
    { startIndex: 4, endIndex: 4, startSeconds: 28, endSeconds: 33 },
  ], issues: [] });
  assert.deepEqual(plan.sections.map(({ startIndex, endIndex }) => lyrics.slice(startIndex, endIndex + 1).map(line => line.text)),
    [['Cue b', 'Cue c'], ['Cue e']]);
});

test('omits the long gap between adjacent marked lyrics as well as the intro and tail', () => {
  const plan = planFlaggedLyricSync([cue('a', 14, 18), cue('b', 51, 53)], new Set(['a', 'b']), 101);
  assert.deepEqual(plan.sections, [
    { startIndex: 0, endIndex: 0, startSeconds: 12, endSeconds: 20 },
    { startIndex: 1, endIndex: 1, startSeconds: 49, endSeconds: 55 },
  ]);
  assert.equal(plan.issues.length, 0);
});

test('uses close timed neighbors for an unfinished or badly drifted flagged line', () => {
  for (const selected of [cue('b', 0, 0), cue('b', 18, 19)]) {
    const plan = planFlaggedLyricSync([cue('a', 1, 2), selected, cue('c', 7, 8)], new Set(['b']), 20);
    assert.deepEqual(plan, { sections: [{ startIndex: 1, endIndex: 1, startSeconds: 2, endSeconds: 7 }], issues: [] });
  }
});

test('reports unisolateable intervals without skipping another well-bounded flag', () => {
  const plan = planFlaggedLyricSync([cue('a', 1, 8), cue('b', 3, 4), cue('c', 7, 9), cue('d', 11, 12)], new Set(['b', 'd']), 13);
  assert.deepEqual(plan.sections, [{ startIndex: 3, endIndex: 3, startSeconds: 9, endSeconds: 13 }]);
  assert.equal(plan.issues.length, 1);
  assert.match(plan.issues[0].message, /overlap.*manual audio range/);

  const duet = planFlaggedLyricSync([cue('background', 1, 20), cue('a', 4, 7), cue('b', 11, 12), cue('c', 14, 15)], new Set(['b']), 20);
  assert.deepEqual(duet.sections, []);
  assert.match(duet.issues[0].message, /Another cue overlaps/);
});

test('keeps flags with estimated times or missing audio bounds available for manual action', () => {
  for (const [lines, duration] of [
    [[cue('a', 0, 5), cue('b', 5, 10), cue('c', 10, 15)], 15],
    [[cue('a', 1, 2), cue('b', 0, 0), cue('c', 98, 99)], 100],
    [[cue('a', 1, 2), cue('b', 9, 10)], NaN],
  ] as const) {
    const plan = planFlaggedLyricSync(lines, new Set(['b']), duration);
    assert.deepEqual(plan.sections, []);
    assert.equal(plan.issues[0].startIndex, 1);
  }
});
