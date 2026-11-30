/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutLyrics, normalizeLyricStyle } from '../src/domain/lyric-style';
import { toRenderTiming, type LyricLine } from '../src/domain/project';
import { paintKaraFunLyrics } from '../src/shared/from-booth/display/karafun-lyrics';

const line = (id: string, startSeconds: number, endSeconds: number): LyricLine => ({ id, text: 'Sing here', startSeconds, endSeconds, words: [] });

test('lead-in cues default to four seconds of silence and are independent of countdown bars', () => {
  assert.deepEqual(normalizeLyricStyle().leadInCue, { enabled: true, minimumGap: 4 });
  const lines = [line('first', 6, 7), line('short gap', 8, 9), line('four-second gap', 13, 14)];
  const cueTimes = ({ entries }: ReturnType<typeof layoutLyrics>) => entries.map(entry => entry.leadInCue);
  const standard = layoutLyrics(lines, 15);
  assert.deepEqual(standard.bars, []);
  assert.deepEqual(cueTimes(standard), [{ startSeconds: 4.75, endSeconds: 6 }, null, { startSeconds: 11.75, endSeconds: 13 }]);
  assert.deepEqual(cueTimes(layoutLyrics(lines, 15, { leadInCue: { enabled: true, minimumGap: 5 } })),
    [{ startSeconds: 4.75, endSeconds: 6 }, null, null]);
  assert.deepEqual(cueTimes(layoutLyrics(lines, 15, { leadInCue: { enabled: false, minimumGap: 4 } })), [null, null, null]);
  assert.deepEqual(cueTimes(layoutLyrics(lines, 15, undefined, 'cdg')), [null, null, null]);
});

test('lead-in cues use sung word timestamps and ignore overlapping lines', () => {
  const lines = [line('first', 1, 7), line('second', 6, 11), line('overlap', 9, 12)];
  lines[0].words = [{ text: lines[0].text, startSeconds: 1, endSeconds: 2 }];
  lines[1].words = [{ text: lines[1].text, startSeconds: 7, endSeconds: 10 }];
  assert.deepEqual(layoutLyrics(lines, 14).entries.map(entry => entry.leadInCue),
    [null, { startSeconds: 5.75, endSeconds: 7 }, null]);
});

test('the singer preview places the marker beside the lyric and hides it when singing starts', () => {
  const marker: number[][] = [];
  const textPositions: number[] = [];
  const context = {
    setTransform() {}, clearRect() {}, save() {}, restore() {}, beginPath() {}, fill() {}, rect() {}, clip() {}, strokeText() {},
    fillText(_text: string, x: number) { textPositions.push(x); },
    measureText(text: string) { return { width: text.length * 30 }; },
    roundRect(...bounds: number[]) { marker.push(bounds); },
  };
  const canvas = { width: 1920, height: 1080, getContext: () => context } as unknown as HTMLCanvasElement;
  const timing = toRenderTiming([line('first', 6, 7)], 8);
  paintKaraFunLyrics(canvas, timing, 5.8);
  assert.equal(marker.length, 1);
  assert(marker[0][0] + marker[0][2] < textPositions[0]);
  assert(marker[0][3] > marker[0][2] * 4);
  paintKaraFunLyrics(canvas, timing, 6);
  assert.equal(marker.length, 1);
});
