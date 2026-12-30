/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { applyProjectVisuals } from '../src/cli/project-visuals.mjs';
import { defaultLyricStyle } from '../src/domain/lyric-style';
import { toAss } from '../src/domain/lyrics-formats';
import { toRenderTiming, type LyricLine } from '../src/domain/project';
import { defaultTitleCard, videoCountdownBar, videoTimeline } from '../src/domain/video-presentation';
import appearance from '../src/main/appearance-presets.cjs';
import { exportVideo } from '../src/main/studio-operations.cjs';

const duration = 9.5;
const lyrics: LyricLine[] = [
  { id: 'first', text: 'Sing now', startSeconds: .5, endSeconds: 1.5, words: [] },
  { id: 'short-gap', text: 'Stay here', startSeconds: 2, endSeconds: 2.8, words: [] },
  { id: 'long-gap', text: 'Sing again', startSeconds: 7, endSeconds: 8.5, words: [] },
];
const lyricStyle = {
  ...defaultLyricStyle, highlightColor: '#ff00ff',
  leadInCue: { enabled: true, minimumGap: 3 },
  progressBar: { ...defaultLyricStyle.progressBar, enabled: true, y: 94, width: 70, height: 5,
    fillColor: '#00ff00', trackColor: '#0000ff' },
  countdownBar: { ...defaultLyricStyle.countdownBar, enabled: true, minimumBreak: 4, y: 72, width: 30, height: 7,
    fillColor: '#00ffff', trackColor: '#ffff00' },
};

async function loadFixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'tpv-preset-render-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const presets = appearance.createAppearancePresets(join(directory, 'profile'));
  const { preset } = await presets.save({ kind: 'appearance', name: 'Production style', style: {
    lyrics: lyricStyle,
    title: { ...defaultTitleCard, enabled: true, duration: 1, placement: 'opening', enter: 'cut', exit: 'cut' },
  } });
  const file = join(directory, 'appearance.json');
  await presets.export('appearance', preset.id, file);
  const project = await applyProjectVisuals({ lyrics }, { appearanceFile: file });
  return { directory, project };
}

test('preset cue and bar settings reach the singer preview and MP4 output clock', async t => {
  const { project } = await loadFixture(t);
  const { lyricStyle: applied, videoPresentation } = project;
  const preview = toRenderTiming(lyrics, duration, applied);
  assert.deepEqual(preview.pages.map(({ lines: [line] }) => line.leadInCue &&
    [line.leadInCue.startSeconds, line.leadInCue.endSeconds]), [[-1, .5], undefined, [5.75, 7]]);
  assert.deepEqual(preview.bars.map(({ start, end, style }) => [start, end, style.fillColor, style.y]),
    [[0, duration, '#00ff00', 94], [2.98, 7, '#00ffff', 72]]);
  assert.deepEqual(applied.leadInCue, lyricStyle.leadInCue);

  const timeline = videoTimeline(lyrics, duration, videoPresentation, applied);
  assert.equal(timeline.audioStart, 2);
  const ass = toAss('Sample', '', duration, lyrics, 'video', applied, {
    offset: timeline.audioStart, openingCountdown: videoCountdownBar(timeline, applied),
  });
  const windows = (tag: string) => [...new Set(ass.split('\n').filter(row => row.includes(tag))
    .map(row => row.split(',').slice(1, 3).join('–')))];
  assert.deepEqual(windows('\\move('), ['0:00:01.00–0:00:02.50', '0:00:07.75–0:00:09.00']);
  assert.deepEqual(windows('\\clip('), ['0:00:02.00–0:00:11.50', '0:00:04.98–0:00:09.00']);

  const cdgAss = toAss('Sample', '', duration, lyrics, 'cdg', applied);
  assert.doesNotMatch(cdgAss, /\\move\(|\\clip\(/);
});

const hasLibass = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { windowsHide: true }).stdout?.includes(' subtitles ');

function ffmpeg(args: string[]) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { windowsHide: true, timeout: 30000 });
  if (result.status !== 0) throw new Error(result.error?.message || result.stderr.toString());
  return result.stdout;
}

test('the restored progress, countdown, and lead-in effects appear in the exported video', { skip: !hasLibass, timeout: 90000 }, async t => {
  const { directory, project } = await loadFixture(t);
  const song = join(directory, 'song.wav'), output = join(directory, 'karaoke.mp4');
  ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', String(duration), song]);
  await exportVideo({ title: 'Sample', artist: '', lyrics, duration, stems: [{ path: song, volume: 1 }], ffmpegPath: 'ffmpeg',
    resolution: '720p', quality: 'standard', backgroundColor: '#000000',
    lyricStyle: project.lyricStyle, videoPresentation: project.videoPresentation }, output);

  const frame = (time: string, crop: string) => ffmpeg(['-ss', time, '-i', output, '-frames:v', '1', '-vf', `crop=${crop}`,
    '-c:v', 'rawvideo', '-threads', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
  const pixel = (time: string, x: number, y: number) => frame(time, `2:2:${x}:${y}`).subarray(0, 3);
  const [greenRed, green, greenBlue] = pixel('6.6', 260, 676);
  const [blueRed, blueGreen, blue] = pixel('6.6', 980, 676);
  assert.ok(green > 180 && greenRed < 60 && greenBlue < 60, 'the progress bar fills from the left with the preset color');
  assert.ok(blue > 180 && blueRed < 60 && blueGreen < 60, 'the rest of the progress bar uses the preset track color');

  for (const time of ['6.6', '8.2']) {
    const [red, green, blue] = pixel(time, 490, 518);
    assert.ok(red < 60 && green > 180 && blue > 180, `preset countdown fill is visible at ${time}s`);
  }
  assert.ok(pixel('1.8', 490, 518).every(channel => channel < 60), 'short opening skips the countdown');
  assert.ok(pixel('9.0', 490, 518).every(channel => channel < 60), 'countdown ends on the sung onset');
  assert.ok(pixel('4.4', 490, 518).every(channel => channel < 60), 'countdown is hidden between short lyric gaps');

  const hasMarker = (time: string) => frame(time, '1280:230:0:240').some((red, index, pixels) =>
    index % 3 === 0 && red > 150 && pixels[index + 1] < 70 && pixels[index + 2] > 150);
  assert.ok(hasMarker('1.5'), 'the moving lead-in is visible before the first sung word');
  assert.ok(hasMarker('8.2'), 'the moving lead-in is visible again after the long gap');
});
