/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutLyrics, normalizeLyricStyle } from '../src/domain/lyric-style';
import { toRenderTiming, type LyricLine } from '../src/domain/project';
import { normalizeVideoPresentation, videoTimeline } from '../src/domain/video-presentation';
import { paintKaraFunLyrics } from '../src/shared/from-booth/display/karafun-lyrics';

const line = (id: string, startSeconds: number, endSeconds: number): LyricLine => ({ id, text: 'Sing here', startSeconds, endSeconds, words: [] });
const cueTimes = ({ entries }: ReturnType<typeof layoutLyrics>) =>
  entries.map(({ leadInCue }) => leadInCue ? [leadInCue.startSeconds, leadInCue.endSeconds] : null);

test('lead-in cues default to four seconds of silence and are independent of countdown bars', () => {
  assert.deepEqual(normalizeLyricStyle().leadInCue, { enabled: true, minimumGap: 4 });
  const lines = [line('first', 6, 7), line('short gap', 8, 9), line('four-second gap', 13, 14)];
  const standard = layoutLyrics(lines, 15);
  assert.deepEqual(standard.bars, []);
  assert.deepEqual(cueTimes(standard), [[4.5, 6], null, [11.75, 13]]);
  assert.deepEqual(cueTimes(layoutLyrics(lines, 15, { leadInCue: { enabled: true, minimumGap: 5 } })),
    [[4.5, 6], null, null]);
  assert.deepEqual(cueTimes(layoutLyrics(lines, 15, { leadInCue: { enabled: false, minimumGap: 4 } })), [[4.5, 6], null, null]);
  assert.deepEqual(cueTimes(layoutLyrics(lines, 15, undefined, 'cdg')), [null, null, null]);
});

test('lead-in cues use sung word timestamps and ignore overlapping lines', () => {
  const lines = [line('first', 1, 7), line('second', 6, 11), line('overlap', 9, 12)];
  lines[0].words = [{ text: lines[0].text, startSeconds: 1, endSeconds: 2 }];
  lines[1].words = [{ text: lines[1].text, startSeconds: 7, endSeconds: 10 }];
  assert.deepEqual(cueTimes(layoutLyrics(lines, 14)), [[-.5, 1], [5.75, 7], null]);
});

test('the first cue gets the full approach with only the required audio delay', () => {
  const opening = normalizeVideoPresentation({ titleCard: { enabled: true, placement: 'opening', duration: 2 } });
  for (const onset of [0, .5, 1.5, 4, 8]) {
    const cues = [line('first', onset, onset + 1)];
    assert.deepEqual(cueTimes(layoutLyrics(cues, 10)), [[onset - 1.5, onset]]);
    for (const presentation of [undefined, opening]) {
      const plan = videoTimeline(cues, 10, presentation);
      const openingEnd = plan.openingTitle?.end ?? 0;
      assert.equal(plan.audioStart, Math.max(0, openingEnd + 1.5 - onset));
      assert.equal(plan.lyricStart, Math.max(openingEnd, plan.audioStart + Math.min(onset - 1.5, Math.max(0, onset - 3.5))));
      assert.equal(plan.firstVocal, plan.audioStart + onset);
      assert.equal(cues[0].startSeconds, onset);
    }
  }
});

test('the singer preview moves the cursor into the first letter and immediately hands off to lyric fill', () => {
  const marker: number[][] = [];
  const textPositions: number[] = [];
  const context = {
    setTransform() {}, clearRect() {}, save() {}, restore() {}, beginPath() {}, fill() {}, stroke() {}, rect() {}, clip() {}, strokeText() {},
    fillText(_text: string, x: number) { textPositions.push(x); },
    measureText(text: string) { return { width: text.length * 30 }; },
    roundRect(...bounds: number[]) { marker.push(bounds); },
  };
  const canvas = { width: 1920, height: 1080, getContext: () => context } as unknown as HTMLCanvasElement;
  const timing = toRenderTiming([line('first', 0, 1)], 8);
  for (const time of [-1.5, -.75, -.001, 0, .15]) paintKaraFunLyrics(canvas, timing, time);
  assert.equal(marker.length, 3);
  const [first, middle, last] = marker;
  assert(first[0] < middle[0] && middle[0] < last[0]);
  assert.deepEqual(first.slice(1), last.slice(1));
  assert(last[0] + last[2] < textPositions[0] && textPositions[0] - last[0] - last[2] < 5);
  assert(last[3] > last[2] * 4);
});
