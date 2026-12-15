import assert from 'node:assert/strict';
import test from 'node:test';
import type { LyricLine } from '../src/domain/project';
import { editWaveformTiming, mapCueTime } from '../src/domain/waveform-timing';

const lyric: LyricLine = {
  id: 'line', text: 'Karaoke time', singer: 2, startSeconds: 2, endSeconds: 6,
  words: [
    { text: 'Ka', startSeconds: 2.25, endSeconds: 2.75 },
    { text: 'raoke', startSeconds: 3, endSeconds: 4 },
    { text: ' time', startSeconds: 4.5, endSeconds: 5.5 },
  ],
};

function bounds({ startSeconds, endSeconds }: Pick<LyricLine, 'startSeconds' | 'endSeconds'>) {
  return [startSeconds, endSeconds];
}

test('moving a cue preserves all word and syllable intervals at both song boundaries', () => {
  const atStart = editWaveformTiming(lyric, { type: 'move' }, -10, 10);
  assert.deepEqual(bounds(atStart), [0, 4]);
  assert.deepEqual(atStart.words.map(bounds), [[.25, .75], [1, 2], [2.5, 3.5]]);
  const atEnd = editWaveformTiming(lyric, { type: 'move' }, 10, 10);
  assert.deepEqual(bounds(atEnd), [6, 10]);
  assert.deepEqual(atEnd.words.map(bounds), [[6.25, 6.75], [7, 8], [8.5, 9.5]]);
  assert.equal(atEnd.singer, lyric.singer);
});

test('both cue edges resize word and draft boundaries around the opposite edge', () => {
  const left = editWaveformTiming(lyric, { type: 'start' }, 2, 10);
  assert.deepEqual(bounds(left), [4, 6]);
  assert.deepEqual(left.words.map(bounds), [[4.125, 4.375], [4.5, 5], [5.25, 5.75]]);
  const right = editWaveformTiming(lyric, { type: 'end' }, 10, 10);
  assert.deepEqual(bounds(right), [2, 10]);
  assert.deepEqual(right.words.map(bounds), [[2.5, 3.5], [4, 6], [7, 9]]);
  assert.equal(mapCueTime(lyric, right, 4.25), 6.5);
});

test('moving or resizing a single syllable leaves the cue bounds and other words alone', () => {
  const move = editWaveformTiming(lyric, { type: 'move', wordIndex: 1 }, 2, 10);
  assert.deepEqual(bounds(move), bounds(lyric));
  assert.deepEqual(bounds(move.words[1]), [3.5, 4.5]);
  assert.equal(move.words[0], lyric.words[0]);
  assert.equal(move.words[2], lyric.words[2]);
  const left = editWaveformTiming(lyric, { type: 'start', wordIndex: 1 }, -2, 10);
  assert.deepEqual(bounds(left.words[1]), [2.75, 4]);
  const right = editWaveformTiming(lyric, { type: 'end', wordIndex: 1 }, -4, 10);
  assert.deepEqual(bounds(right.words[1]), [3, 3.001]);
});

test('word editing preserves an existing imported overlap and ignores a stationary pointer', () => {
  const imported = { ...lyric, words: lyric.words.map((word, i) => i === 0 ? { ...word, endSeconds: 3.25 } : word) };
  assert.equal(editWaveformTiming(imported, { type: 'move', wordIndex: 1 }, -.2, 10), imported);
  const moved = editWaveformTiming(imported, { type: 'move', wordIndex: 1 }, .1, 10);
  assert.deepEqual(bounds(moved.words[1]), [3.1, 4.1]);
  assert.equal(editWaveformTiming(lyric, { type: 'end' }, .0002, 10), lyric);
});
