import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultLyricStyle, layoutLyrics, singerLyricColors } from '../src/domain/lyric-style.ts';
import { toRenderTiming, type LyricLine } from '../src/domain/project.ts';
import { type LyricSinger } from '../src/domain/singers.ts';
import { paintKaraFunLyrics } from '../src/shared/from-booth/display/karafun-lyrics.ts';
import { planSingerIndicators } from '../src/domain/singer-change-indicators.ts';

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

test('singer marks follow visible row runs and always use the sung ink', () => {
  const rows = [
    { singer: 1 as const, showAt: 0, hideAt: 2, centerY: 300, fontSize: 85 },
    { singer: 1 as const, showAt: 0, hideAt: 3, centerY: 420, fontSize: 85 },
    { singer: 2 as const, showAt: 0, hideAt: 5, centerY: 560, fontSize: 85 },
    { singer: 1 as const, showAt: 0, hideAt: 5, centerY: 700, fontSize: 85 },
  ];
  const markers = planSingerIndicators(rows, 1920);
  assert.deepEqual(markers.map(marker => marker?.ranges), [
    [{ startSeconds: 0, endSeconds: 2 }], undefined,
    [{ startSeconds: 0, endSeconds: 5 }], [{ startSeconds: 0, endSeconds: 5 }],
  ]);
  const pages = [...rows, { ...rows[0], showAt: 5, hideAt: 7 }, { ...rows[0], showAt: 8, hideAt: 10 }];
  assert.deepEqual(planSingerIndicators(pages, 1920).map(Boolean), [true, false, true, true, false, true]);
  assert.ok(markers.every(mark => !mark || mark.x + mark.width < 1920 * .035), 'marks stay outside the lead-in gutter');

  const upcoming = { ...style, linesPerScreen: 4, singerColors: [{ color: '#ff000080', upcomingColor: '#ff6600a0' }, { color: '#0000ff' }] };
  const timing = toRenderTiming([cue(1, 2, 4), cue(1, 2, 4, 'second'), cue(2, 2, 4)], 5, upcoming, singers);
  const fills: string[] = [];
  const context = {
    font: '', fillStyle: '', setTransform() {}, clearRect() {}, save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, strokeText() {},
    roundRect() {}, stroke() {}, measureText: (text: string) => ({ width: text.length * 10 }), fillText() {},
    fill() { fills.push(this.fillStyle); },
  };
  const canvas = { width: 640, height: 360, getContext: () => context } as unknown as HTMLCanvasElement;
  paintKaraFunLyrics(canvas, timing, 1.25, { respectPageColors: true });
  assert.deepEqual(fills, ['#ff000080', '#ff000080', '#0000ff'], 'one mark per singer run plus the active-color approach cursor');
  fills.length = 0;
  paintKaraFunLyrics(canvas, timing, 2.9, { respectPageColors: true });
  assert.deepEqual(fills, ['#ff000080', '#0000ff']);
  assert.ok(toRenderTiming([cue(1, 2, 4)], 5, upcoming, singers).pages.every(page => !page.lines[0].singerIndicator));
});
