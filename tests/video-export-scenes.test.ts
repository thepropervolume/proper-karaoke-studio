/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { defaultLyricStyle, layoutLyrics } from '../src/domain/lyric-style';
import { normalizeVideoPresentation, videoTimeline } from '../src/domain/video-presentation';
import { videoScenesAt } from '../src/domain/video-scene-transitions';
import { describeLyricFont } from '../src/main/lyric-fonts.cjs';
import { exportVideo } from '../src/main/studio-operations.cjs';

const hasLibass = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { windowsHide: true }).stdout?.includes(' subtitles ');
const line = (startSeconds: number, endSeconds: number) => ({ id: 'line', text: 'Sing this line', startSeconds, endSeconds, words: [] });

function ffmpeg(args: string[]) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { windowsHide: true, timeout: 30000 });
  if (result.status !== 0) throw new Error(result.error?.message || result.stderr.toString());
  return result.stdout;
}

function frame(file: string, time: string, crop: string) {
  return ffmpeg(['-ss', time, '-i', file, '-frames:v', '1', '-vf', `crop=${crop}`, '-c:v', 'rawvideo',
    '-threads', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
}

test('the backdrop continues until a closing sequence that ends on the final audio frame', { skip: !hasLibass, timeout: 90000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'tpv-closing-scenes-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const song = join(root, 'song.wav'), ending = join(root, 'ending.mp4'), output = join(root, 'scenes.mp4');
  ffmpeg(['-f', 'lavfi', '-i', 'sine=duration=4.5', song]);
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=0.8', '-c:v', 'libx264', ending]);
  const style = normalizeVideoPresentation({
    titleCard: { enabled: true, placement: 'closing', duration: 1, backgroundSource: 'solid', backgroundColor: '#ff0000',
      backgroundOpacity: 1, enter: 'cut', exit: 'cut' },
    closingAnimation: { path: ending, duration: .8, enter: 'cross-dissolve', exit: 'fade', transitionDuration: .3 },
  });
  const lyrics = [line(1, 2)];
  const timeline = videoTimeline(lyrics, 4.5, style);
  const boundary = timeline.closingAnimation!.start;
  assert.deepEqual(videoScenesAt(timeline, style, boundary + .15).map(scene => scene.kind), ['closingTitle', 'closingAnimation']);
  await exportVideo({ title: 'Title', artist: '', duration: 4.5, stems: [{ path: song, volume: 1 }], ffmpegPath: 'ffmpeg',
    backgroundColor: '#00ff00', resolution: '720p', videoPresentation: style, lyrics }, output);
  const color = (time: number) => [...frame(output, time.toFixed(4), '2:2:80:60').subarray(0, 3)];
  assert.ok(color(2.55)[1] > 220, 'green song background remains visible before the outro');
  const [red, green, blue] = color(boundary + .15);
  assert.ok(red > 65 && blue > 65 && green < 30, `title and animation blend without song green (${red},${green},${blue})`);
  assert.ok(color(boundary + .4)[2] > 220, 'the ending animation follows the title');
  const tail = color(timeline.closingAnimation!.end - .12);
  assert.ok(tail[2] > 10 && tail[2] < 220 && tail[1] < 20, `ending fades to black without song green (${tail})`);
  assert.equal(timeline.closingAnimation!.end, timeline.audioEnd);
  assert.ok(color(timeline.audioEnd - .2)[2] > 100, 'no black tail while music is playing');
});

test('Auto cuts between fractional title and animation lengths without losing a frame', { skip: !hasLibass, timeout: 90000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'tpv-auto-cut-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const song = join(root, 'song.wav'), ending = join(root, 'ending.mp4'), output = join(root, 'cut.mp4');
  ffmpeg(['-f', 'lavfi', '-i', 'sine=duration=8.413', song]);
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30:d=4', '-c:v', 'libx264', ending]);
  const style = normalizeVideoPresentation({
    titleCard: { enabled: true, placement: 'closing', autoDuration: true, backgroundSource: 'solid',
      backgroundColor: '#00ff00', backgroundOpacity: 1, enter: 'cut', exit: 'cut' },
    closingAnimation: { path: ending, duration: 4, autoSpeed: true, enter: 'cut', exit: 'cut' },
  });
  const lyrics = [line(1.57, 1.95)];
  const timeline = videoTimeline(lyrics, 8.413, style);
  const cut = Math.ceil(30 * timeline.closingAnimation!.start);
  assert.equal(cut, 159);
  await exportVideo({ title: 'Test', artist: '', duration: 8.413, stems: [{ path: song, volume: 1 }], ffmpegPath: 'ffmpeg',
    resolution: '720p', videoPresentation: style, lyrics }, output);
  const color = (n: number) => frame(output, ((n - .1) / 30).toFixed(5), '2:2:80:60');
  assert.ok(color(cut - 1)[1] > 220, 'the last green title frame is present');
  assert.ok(color(cut)[0] > 220, 'the first red animation frame starts immediately');
  assert.ok(color(Math.round(30 * 8.413) - 1)[0] > 220, 'the animation lasts through the final frame');
});

test('title media and tint, independent footer, and shifted lyrics are composited at 4K', { skip: !hasLibass, timeout: 90000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'tpv-title-assets-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const song = join(root, 'song.wav'), custom = join(root, 'background.mp4'), output = join(root, 'title.mp4');
  ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=44100', '-t', '2.6', song]);
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=0.3', '-f', 'lavfi', '-i', 'sine=duration=0.3',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', custom]);
  const footerCustomFont = await describeLyricFont(resolve('public/lyric-fonts/LiberationMono-Bold.ttf'));
  const style = normalizeVideoPresentation({ titleCard: {
    enabled: true, placement: 'opening', duration: 1, enter: 'cut', exit: 'cut', backgroundSource: 'custom', backgroundPath: custom,
    backgroundColor: '#ff0000aa', backgroundOpacity: .75, backgroundLoop: true,
    footer: 'Production credit', footerFont: 'custom', footerCustomFont, footerColor: '#00ff00cc',
  } });
  const lyrics = [line(1.4, 1.9)];
  await exportVideo({ title: 'Title', artist: '', duration: 2.6, stems: [{ path: song, volume: 1 }], ffmpegPath: 'ffmpeg',
    backgroundColor: '#000000', resolution: '4k', quality: 'standard', lyricOffsetMs: 500, videoPresentation: style, lyrics,
    lyricStyle: { ...defaultLyricStyle, highlightColor: '#ff0000' } }, output);
  const report = spawnSync('ffmpeg', ['-hide_banner', '-i', output, '-map', '0:v:0', '-frames:v', '1', '-vf', 'showinfo',
    '-f', 'null', '-'], { windowsHide: true, timeout: 30000 });
  assert.equal(report.status, 0, report.stderr.toString());
  assert.match(report.stderr.toString(), /\bs:3840x2160\b/);
  const [red, green, blue] = frame(output, '0.75', '2:2:3800:70');
  assert.ok(red > 75 && blue > 75 && green < 30, `looped title media blends under the tint (${red},${green},${blue})`);
  const footer = frame(output, '0.75', '1100:160:1370:1820');
  const hasGreen = footer.some((channel, index) => index % 3 === 1 && channel > 150 && footer[index - 1] < 50 && footer[index + 1] < 50);
  assert.ok(hasGreen, 'the independently styled footer appears in the lower title area');
  const audio = ffmpeg(['-ss', '0.10', '-i', output, '-vn', '-t', '0.12', '-ac', '1', '-f', 's16le', '-']);
  assert.ok(audio.length > 0 && audio.every(sample => sample === 0), 'audio from the custom title background is muted');
  const redPixels = (time: string) => frame(output, time, '1000:210:1420:970')
    .some((channel, index, samples) => index % 3 === 0 && channel > 150 && samples[index + 1] < 70 && samples[index + 2] < 70);
  const cursorX = (time: string) => frame(output, time, '3840:2:0:1080')
    .findIndex((channel, index, samples) => index % 3 === 0 && channel > 150 && samples[index + 1] < 70 && samples[index + 2] < 70) / 3;
  const early = cursorX('1.20'), later = cursorX('1.90');
  assert.ok(early > 0 && later > early + 100, 'the exported cursor moves toward the lyric before onset');
  // The card and 1.5-second approach put the shifted 1.9-second cue at 2.5 on the output clock.
  assert.ok(!redPixels('2.10'), 'positive offset defers highlighting beyond the original start');
  assert.ok(redPixels('2.75'), 'the line highlights after the shifted onset');
  assert.equal(lyrics[0].startSeconds, 1.4, 'export does not modify the project cues');
});

test('MP4 samples show translucent singer marks only at the start of visible row runs', { skip: !hasLibass, timeout: 90000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'tpv-video-singer-indicators-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const song = join(root, 'song.wav'), output = join(root, 'indicator.mp4');
  ffmpeg(['-f', 'lavfi', '-i', 'sine=duration=4.4', song]);
  const lyrics = [
    { ...line(1.5, 3), id: 'lead', text: 'First singer' },
    { ...line(1.6, 3), id: 'same', text: 'Same singer' },
    { ...line(2.0, 4), id: 'switch', text: 'Second singer', singer: 2 as const },
  ];
  const style = { ...defaultLyricStyle, backgroundColor: '#22222280', singerColors: [
    { color: '#ff000080', upcomingColor: '#ffaa0080' }, { color: '#0088ff99', upcomingColor: '#0099ff80' },
  ] };
  const plan = layoutLyrics(lyrics, 4.4, style);
  const scale = 2 / 3;
  const sampleY = (y: number) => 2 * Math.floor(y * scale / 2);
  const x = 2 * Math.floor((plan.entries[0].singerIndicator!.x + plan.entries[0].singerIndicator!.width / 2) * scale / 2);
  const sample = (index: number, time: string) => frame(output, time, `2:2:${x}:${sampleY(plan.entries[index].centerY)}`).subarray(0, 3);
  await exportVideo({ title: 'Duet', artist: '', duration: 4.4, stems: [{ path: song, volume: 1 }], ffmpegPath: 'ffmpeg',
    resolution: '720p', lyricStyle: style, lyrics }, output);
  const [waitingRed, waitingGreen] = sample(0, '1.20');
  const [activeRed, activeGreen, activeBlue] = sample(0, '1.85');
  const [duplicateRed, duplicateGreen, duplicateBlue] = sample(1, '1.85');
  const [secondRed, , secondBlue] = sample(2, '1.85');
  assert.ok(waitingRed > 90 && waitingRed < 180 && waitingGreen < 50, `sung red before onset ${sample(0, '1.20')}`);
  assert.ok(activeRed > 90 && activeRed < 180 && activeGreen < 50 && activeBlue < 50, `active red ${sample(0, '1.85')}`);
  assert.ok([duplicateRed, duplicateGreen, duplicateBlue].every(channel => channel > 8 && channel < 25), `no marker on the second row ${sample(1, '1.85')}`);
  assert.ok(secondBlue > 85 && secondBlue < 175 && secondRed < 40, `second singer blue ${sample(2, '1.85')}`);
});

test('a zero-onset lyric after a title gets a silent count-in on the output clock', { skip: !hasLibass, timeout: 90000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'tpv-zero-onset-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const song = join(root, 'song.wav'), output = join(root, 'count-in.mp4');
  ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=8', song]);
  const lyrics = [line(.5, 1.5)];
  const presentation = normalizeVideoPresentation({ titleCard: {
    enabled: true, placement: 'opening', duration: 1, exit: 'cross-dissolve',
  } });
  await exportVideo({ title: 'Song', artist: '', duration: 8, stems: [{ path: song, volume: 1 }], ffmpegPath: 'ffmpeg',
    resolution: '720p', lyricOffsetMs: -500, videoPresentation: presentation, lyrics }, output);
  const hasAccent = (time: string) => frame(output, time, '1280:160:0:280')
    .some((channel, index, rgb) => index % 3 === 0 && channel > 145 && rgb[index + 1] < 65 && rgb[index + 2] > 70);
  assert.ok(hasAccent('2.46'), 'the cursor is visible on the last frame before onset');
  assert.ok(!hasAccent('2.50'), 'the cursor is gone on the onset frame');
  assert.ok(hasAccent('2.53'), 'lyric fill begins on the next frame');
  const audio = (time: string) => ffmpeg(['-ss', time, '-i', output, '-vn', '-t', '0.02', '-ac', '1', '-f', 's16le', '-']);
  const before = audio('2.40');
  assert.ok(before.length && before.every(sample => sample === 0), 'the full count-in is silent');
  assert.ok(audio('2.53').some(sample => sample !== 0), 'the audio starts just after the cursor reaches the lyric');
  assert.equal(lyrics[0].startSeconds, .5);
});
