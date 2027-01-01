/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { defaultLyricStyle } from '../src/domain/lyric-style';
import { toAss } from '../src/domain/lyrics-formats';
import { toPortableKitProject, type LyricLine, type StudioProject } from '../src/domain/project';
import {
  normalizeVideoPresentation, videoCountdownBar, videoTimeline,
} from '../src/domain/video-presentation';
import { videoLogoIntervals, videoScenes, videoScenesAt } from '../src/domain/video-scene-transitions';
import kit from '../src/main/kit-import.cjs';
import ops from '../src/main/studio-operations.cjs';

const line = (startSeconds: number, endSeconds: number): LyricLine =>
  ({ id: 'cue', text: 'A fixture song', startSeconds, endSeconds, words: [] });

test('existing logo padding migrates and signed margins can cross the canvas edge', () => {
  const old = normalizeVideoPresentation({ logo: { offsetX: 7.5, offsetY: 3 } }).logo;
  assert.deepEqual([old.marginX, old.marginY, old.showOnAnimations], [7.5, 3, false]);
  const custom = normalizeVideoPresentation({ logo: { marginX: -12, marginY: -40, showOnAnimations: true } }).logo;
  assert.deepEqual([custom.marginX, custom.marginY, custom.showOnAnimations], [-12, -30, true]);
});

test('opening assets fit under existing lead-in before pushing song audio', () => {
  const presentation = normalizeVideoPresentation({
    openingAnimation: { path: 'opener.mp4', duration: 4, speed: 2 },
    closingAnimation: { path: 'closer.webm', duration: 2, speed: .5 },
    titleCard: { enabled: true, duration: 5 },
  });
  const style = { ...defaultLyricStyle, countdownBar: { ...defaultLyricStyle.countdownBar, enabled: true } };
  const generous = videoTimeline([line(20, 25)], 43, presentation, style);
  assert.equal(generous.audioStart, 0);
  assert.deepEqual(generous.openingTitle, { start: 2, end: 7 });
  assert.deepEqual(generous.closingTitle, { start: 34, end: 39 });
  assert.deepEqual(generous.closingAnimation, { start: 39, end: 43 });
  assert.deepEqual(videoScenesAt(generous, presentation, 33).map(scene => scene.kind), ['song']);
  assert.equal(videoScenesAt(generous, presentation, 42).at(-1)?.kind, 'closingAnimation');
  assert.equal(generous.duration, 43);
  const scenePlan = videoScenes(generous, presentation);
  assert.deepEqual(videoLogoIntervals(scenePlan, presentation.logo), [{ start: 2, end: 39 }]);
  assert.deepEqual(videoLogoIntervals(scenePlan, { ...presentation.logo, showOnAnimations: true }), [{ start: 0, end: 43 }]);
  assert.deepEqual([videoCountdownBar(generous, style)?.start, videoCountdownBar(generous, style)?.end], [7, 20]);
  const short = videoTimeline([line(1, 2)], 3, presentation, style);
  assert.equal(short.audioStart, 7.5);
  assert.equal(short.audioEnd, 10.5);
  assert.equal(short.lyricStart, 7);
  assert.equal(short.duration, 18.68);
  assert.equal(videoScenesAt(short, presentation, 7.5).at(-1)?.kind, 'song');
  const countdown = videoCountdownBar(short, style);
  assert.equal(countdown, null);
  const ass = toAss('Song', 'Artist', 3, [line(1, 2)], 'video', style, { offset: short.audioStart, openingCountdown: countdown });
  assert.match(ass, /Dialogue: 4,0:00:07\.00,0:00:09\.68/);
  assert.doesNotMatch(ass, /\\clip\(/);
});

test('Auto fits each side independently using visible lyrics, preserving fixed values and the recording', () => {
  const clip = { path: 'clip.mp4', duration: 6, autoSpeed: true, speed: 1.75 };
  const settings = normalizeVideoPresentation({
    titleCard: { enabled: true, duration: 1.5, autoDuration: true, enter: 'cross-dissolve', exit: 'cross-dissolve' },
    openingAnimation: clip, closingAnimation: clip,
  });
  const long = videoTimeline([line(30, 35)], 65, settings);
  assert.equal(long.audioStart, 0);
  assert.deepEqual(long.openingTitle, { start: 6, end: 10 });
  assert.deepEqual(long.closingTitle, { start: 55, end: 59 });
  assert.deepEqual(long.closingAnimation, { start: 59, end: 65 });
  assert.deepEqual(long.speeds, { openingAnimation: 1, closingAnimation: 1 });
  assert.deepEqual(videoScenesAt(long, settings, 54.9).map(s => s.kind), ['song']);
  assert.equal(videoScenesAt(long, settings, 54.9)[0].elapsed + videoScenesAt(long, settings, 54.9)[0].mediaStart, 54.9);
  const middle = videoTimeline([line(11, 15)], 45, settings);
  assert.equal(middle.lyricStart, 7.5);
  assert.deepEqual(middle.openingTitle, { start: 4.5, end: 7.5 });
  assert.equal(middle.speeds.openingAnimation, 6 / 4.5);
  assert.equal(middle.speeds.closingAnimation, 1);
  const short = videoTimeline([line(1, 9)], 10, settings);
  assert.deepEqual(short.speeds, { openingAnimation: 2, closingAnimation: 2 });
  assert.deepEqual(short.openingTitle, { start: 3, end: 5 });
  assert.equal(short.audioStart, 5.5);
  assert.ok(Math.abs(short.closingTitle!.start - short.lyricEnd) < 1e-9);
  assert.ok(Math.abs(short.duration - short.lyricEnd - 5) < 1e-9);
  assert.ok(!videoScenesAt(short, settings, short.lyricEnd - .01).some(s => s.kind.startsWith('closing')));
  assert.equal(settings.titleCard.duration, 1.5);
  assert.equal(settings.openingAnimation.speed, 1.75);
});

test('Auto respects independent bounds, fixed companions, optional clips and one-sided placements', () => {
  const presentation = normalizeVideoPresentation({
    titleCard: { enabled: true, placement: 'closing', autoDuration: true, minDuration: 1, maxDuration: 5 },
    openingAnimation: { path: 'start.mp4', duration: 8, autoSpeed: true, minSpeed: 1.25, maxSpeed: 2.5 },
    closingAnimation: { path: 'end.mp4', duration: 6, speed: 1.5 },
  });
  const result = videoTimeline([line(8.5, 13.82)], 21, presentation);
  assert.equal(result.openingTitle, null);
  assert.equal(result.speeds.openingAnimation, 1.6);
  assert.deepEqual(result.closingTitle, { start: 14, end: 17 });
  assert.equal(result.speeds.closingAnimation, 1.5);
  assert.equal(result.duration, 21);
  const card = videoTimeline([line(2, 15)], 22, normalizeVideoPresentation({ titleCard: presentation.titleCard }));
  assert.deepEqual(card.closingTitle, { start: 17, end: 22 });
  assert.equal(card.closingAnimation, null);
  const video = videoTimeline([line(2, 15)], 22, normalizeVideoPresentation({ closingAnimation: presentation.openingAnimation }));
  assert.equal(video.closingTitle, null);
  assert.equal(video.closingAnimation!.end, 22);
  assert.equal(video.speeds.closingAnimation, 1.25);
  const unchanged = videoTimeline([line(2, 15)], 22);
  assert.equal(unchanged.duration, 22);
  assert.equal(unchanged.closingTitle, null);
  assert.equal(unchanged.closingAnimation, null);
});

test('presentation transitions use bounded in/out intervals and can be previewed consistently', () => {
  const presentation = normalizeVideoPresentation({
    titleCard: { enabled: true, placement: 'opening', duration: 2, enter: 'slide-right', exit: 'fade', transitionDuration: 5 },
  });
  const timeline = videoTimeline([line(5, 8)], 9, presentation);
  const entering = videoScenesAt(timeline, presentation, .25);
  assert.deepEqual(entering.map(({ kind, elapsed, opacity, translateX }) => ({ kind, elapsed, opacity, translateX })), [
    { kind: 'openingTitle', elapsed: .25, opacity: 1, translateX: 75 },
  ]);
  const exiting = videoScenesAt(timeline, presentation, 1.5);
  assert.deepEqual(exiting.map(({ kind, elapsed, opacity, translateX }) => ({ kind, elapsed, opacity, translateX })), [
    { kind: 'openingTitle', elapsed: 1.5, opacity: 1, translateX: 0 },
    { kind: 'song', elapsed: 0, opacity: .5, translateX: 0 },
  ]);
  assert.equal(timeline.closingTitle, null);
});

function ffmpeg(args: string[]) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { windowsHide: true, timeout: 30000 });
  if (result.status !== 0) throw new Error(result.error?.message || result.stderr.toString());
  return result.stdout;
}

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;
test('FFmpeg composites a transparent SVG logo with negative margins only over the titles and song', { skip: !hasFfmpeg, timeout: 90000 }, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'tpv-presentation-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const song = join(folder, 'song.wav'), logo = join(folder, 'logo.svg');
  const intro = join(folder, 'intro.mp4'), outro = join(folder, 'outro.mp4');
  ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', song]);
  await writeFile(logo, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50"><rect width="32" height="40" fill="yellow"/></svg>');
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30:d=0.8', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=0.8',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', intro]);
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=0.6', '-c:v', 'libx264', outro]);
  const presentation = normalizeVideoPresentation({
    logo: { path: logo, corner: 'top-left', width: 10, marginX: -2, marginY: -2, opacity: .8 },
    openingAnimation: { path: intro, duration: .8, speed: 2, muted: false, enter: 'slide-left', exit: 'fade', transitionDuration: .12 },
    closingAnimation: { path: outro, duration: .6, enter: 'fade', exit: 'slide-right', transitionDuration: .12 },
    titleCard: { enabled: true, duration: 1, backgroundColor: '#006600', enter: 'fade', exit: 'slide-right', transitionDuration: .12 },
  });
  const audioStem = { id: 'stem', path: song, name: 'Original audio', role: 'instrumental' as const, volume: 1, voice: '', durationSeconds: 3 };
  const project: StudioProject = { schema: 'com.thepropervolume.karaoke-studio', version: 1,
    title: 'Test Song', artist: 'Studio', durationSeconds: 3, stems: [audioStem], lyrics: [line(.5, 1.1)], videoPresentation: presentation };
  const output = join(folder, 'complete.mp4');
  await ops.exportVideo({ resolution: '1080p', // Pixel samples below use 1920 × 1080 coordinates.
     title: project.title, artist: project.artist, duration: 3, stems: [audioStem],
    ffmpegPath: 'ffmpeg', videoPresentation: presentation, lyrics: project.lyrics }, output);
  const sample = (time: string, x = 700, y = 100) => [...ffmpeg(['-ss', time, '-i', output,
    '-frames:v', '1', '-vf', `crop=2:2:${x}:${y}`, '-c:v', 'rawvideo', '-threads', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']).subarray(0, 3)];
  const rgb = (time: string, channel: number) => sample(time)[channel] ?? 0;
  assert.ok(rgb('0.20', 0) > 220, 'opening video appears');
  assert.ok(rgb('0.44', 1) < 68, 'the title fades in from the underlying video');
  assert.ok(rgb('0.85', 1) > 70 && rgb('0.85', 0) < 15, 'opening title is composited');
  assert.ok(rgb('4.30', 1) > 70, 'closing title appears after the last lyric');
  assert.ok(rgb('5.05', 2) > 220, 'closing animation follows the closing title');
  assert.ok(sample('5.33', 1740, 100)[2] > 220, 'the right edge still shows the animation during the final slide');
  const yellow = sample('0.85', 60, 60);
  assert.ok(yellow[0] > 180 && yellow[1] > 180, 'logo stays visible over the title');
  assert.ok(sample('0.85', 112, 60)[0] < 15, 'transparent SVG shows the title backdrop and logo crosses the frame edge');
  assert.ok(sample('3.00', 60, 60)[1] > 180, 'logo stays visible over the song');
  assert.ok(sample('0.20', 60, 60)[1] < 15, 'opening animation hides the logo by default');
  assert.ok(sample('5.05', 60, 60)[2] > 220, 'closing animation hides the logo by default');
  assert.ok(sample('5.33', 60, 60)[0] < 15, 'animation has no logo');
  const audioSamples = (time: string) => ffmpeg(['-ss', time, '-i', output, '-vn', '-t', '0.03', '-ac', '1', '-f', 's16le', '-']);
  assert.ok(audioSamples('0.20').some(sample => sample > 50), 'unmuted intro audio is mixed');
  assert.ok(audioSamples('0.85').every(sample => sample === 0), 'song waits when the intro cannot fit');
  assert.ok(audioSamples('5.31').some(sample => sample > 50), 'remaining song audio plays under the final animation');

  const pack = join(folder, 'portable.tpvkit');
  const portable = toPortableKitProject(project);
  await ops.exportKit({ manifest: JSON.stringify(portable), lyrics: {}, stems: [audioStem], videoPresentation: presentation }, pack);
  const reopened = await kit.importKit(pack, join(folder, 'restored.tpv.json'));
  const restored = reopened.project.videoPresentation;
  assert.equal(restored.titleCard.duration, 1);
  assert.equal(restored.openingAnimation.speed, 2);
  for (const name of ['logo', 'openingAnimation', 'closingAnimation'] as const) {
    assert.deepEqual(await readFile(restored[name].path), await readFile(presentation[name].path!));
  }
});
