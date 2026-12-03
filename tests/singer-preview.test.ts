import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultLyricStyle, layoutLyrics, singerLyricColors } from '../src/domain/lyric-style.ts';
import { toRenderTiming, type LyricLine } from '../src/domain/project.ts';
import { type LyricSinger } from '../src/domain/singers.ts';
import { paintKaraFunLyrics } from '../src/shared/from-booth/display/karafun-lyrics.ts';

const style = { ...defaultLyricStyle, font: 'serif' as const, linesPerScreen: 2 };
const singers = [
  { name: 'Alex', color: '#db3088' },
  { name: 'Sam', color: '#11b8ff' },
  { name: 'Morgan', color: '#ff9d32' },
  { name: 'Riley', color: '#62d9b3' },
];

function cue(singer: LyricSinger, startSeconds: number, endSeconds: number, label = String(singer)): LyricLine {
  return { id: label, text: 'Verse ' + label, singer, startSeconds, endSeconds, words: [] };
}

test('four overlapping singers remain visible on separate rows with shared sizing and distinct ink', () => {
  const lines = [cue(1, 1, 4), cue(2, 1, 4), cue(3, 1, 4), cue(4, 1, 4)];
  const plan = layoutLyrics(lines, 8, style, 'video', singers);
  assert.equal(new Set(plan.entries.map(entry => entry.centerY)).size, 4);
  assert.equal(new Set(plan.entries.map(entry => entry.fontSize)).size, 1);
  const timing = toRenderTiming(lines, 8, style, singers);
  assert.deepEqual(timing.tracks.map(track => track.caption), singers.map(singer => singer.name));
  assert.deepEqual(timing.pages.map(page => page.activeColor), singers.map(singer => singer.color));
  assert.equal(new Set(timing.pages.map(page => page.inactiveColor)).size, 4);
  assert.ok(timing.pages.every(page => page.startSeconds <= 1 && page.endSeconds >= 4));
});

test('a continuing duet line keeps its row while shorter lines reuse the other row', () => {
  const lines = [cue(1, 1, 12), cue(2, 2, 3, 'short1'), cue(2, 4, 5, 'short2'), cue(2, 6, 7, 'short3')];
  const plan = layoutLyrics(lines, 15, style, 'video', singers);
  const [long, first, second, third] = plan.entries;
  assert.equal(long.words.at(-1)?.endSeconds, 12);
  assert.notEqual(long.centerY, first.centerY);
  assert.equal(first.centerY, second.centerY);
  assert.equal(second.centerY, third.centerY);
});

test('Studio keeps the configured color when the active singer has no singer-one cues', () => {
  const timing = toRenderTiming([{ ...cue(4, 1, 4), text: 'Verse' }], 8, style, singers);
  const [page] = timing.pages;
  const fills: string[] = [];
  const context = {
    font: '', fillStyle: '',
    setTransform() {}, clearRect() {}, save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, strokeText() {},
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText() { fills.push(this.fillStyle); },
  };
  const canvas = { width: 640, height: 360, getContext: () => context } as unknown as HTMLCanvasElement;
  paintKaraFunLyrics(canvas, timing, 2, { respectPageColors: true, primarySingerColor: '#000001' });
  assert.deepEqual(fills, [page.inactiveColor, singers[3].color]);
  assert.deepEqual(singerLyricColors(style, 1), { activeColor: style.highlightColor, inactiveColor: style.textColor });
});
