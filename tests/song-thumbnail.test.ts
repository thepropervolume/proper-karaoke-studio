/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { exportSongThumbnail, titleThumbnailFrame } from '../src/cli/song-thumbnail.mjs';
import { defaultLyricStyle } from '../src/domain/lyric-style';
import { normalizeVideoPresentation, videoTimeline } from '../src/domain/video-presentation';
import { videoScenesAt } from '../src/domain/video-scene-transitions';
import { exportVideo } from '../src/main/studio-operations.cjs';

const hasFfmpeg = Boolean(spawnSync('ffmpeg', ['-hide_banner', '-filters'], { windowsHide: true }).stdout?.includes(' subtitles '));
const lyrics = [{ id: 'one', text: 'Sing along', startSeconds: 1, endSeconds: 2, words: [] }];

function ffmpeg(args: string[]) {
  const result = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
  assert.equal(result.status, 0, result.error?.message || result.stderr?.toString());
  return result.stdout;
}

test('thumbnail uses a settled title, preferring opening and supporting closing-only projects', () => {
  const both = normalizeVideoPresentation({
    titleCard: { enabled: true, placement: 'both', duration: 2, enter: 'fade', exit: 'cross-dissolve', transitionDuration: .6 },
    openingAnimation: { path: 'opening.mp4', duration: 2, exit: 'fade' },
    closingAnimation: { path: 'closing.mp4', duration: 2, enter: 'cross-dissolve', transitionDuration: .8 },
  });
  const openingTimeline = videoTimeline(lyrics, 4, both);
  const opening = titleThumbnailFrame(openingTimeline, both);
  const visibleOpening = videoScenesAt(openingTimeline, both, opening.timeSeconds);
  assert.equal(opening.scene, 'openingTitle');
  assert.deepEqual(visibleOpening.map(scene => [scene.kind, scene.opacity]), [['openingTitle', 1]]);

  const closing = normalizeVideoPresentation({ ...both, titleCard: { ...both.titleCard, placement: 'closing' } });
  const closingTimeline = videoTimeline(lyrics, 4, closing);
  const ending = titleThumbnailFrame(closingTimeline, closing);
  assert.equal(ending.scene, 'closingTitle');
  assert.deepEqual(videoScenesAt(closingTimeline, closing, ending.timeSeconds).map(scene => [scene.kind, scene.opacity]), [['closingTitle', 1]]);

  const disabled = normalizeVideoPresentation();
  assert.throws(() => titleThumbnailFrame(videoTimeline(lyrics, 4, disabled), disabled), /Enable an opening or closing title screen/);
});

test('song thumbnail captures the rendered title and logo as a 1280 by 720 JPEG', { skip: !hasFfmpeg, timeout: 90000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'tpv-thumbnail-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const audio = join(root, 'audio.wav'), intro = join(root, 'intro.mp4'), logo = join(root, 'logo.png');
  const video = join(root, 'video.mp4'), destination = join(root, 'thumbnail.jpg');
  ffmpeg(['-f', 'lavfi', '-i', 'sine=sample_rate=44100:duration=3', audio]);
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=green:s=160x90:r=30:d=1', '-c:v', 'libx264', intro]);
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=blue:s=80x80', '-frames:v', '1', '-threads', '1', '-update', '1', logo]);
  const presentation = normalizeVideoPresentation({
    logo: { path: logo, corner: 'top-left', width: 15, marginX: 5, marginY: 5 },
    titleCard: { enabled: true, placement: 'opening', duration: 1.5, textColor: '#ffffff', backgroundSource: 'solid',
      backgroundColor: '#ff0000', backgroundOpacity: 1, enter: 'cross-dissolve', exit: 'cross-dissolve' },
    openingAnimation: { path: intro, duration: 0 },
  });
  const project = { title: 'Night Shift', artist: 'The Test Band', durationSeconds: 3, lyrics, lyricStyle: defaultLyricStyle,
    stems: [{ path: audio, volume: 1 }], videoPresentation: presentation };
  const videoOptions = { resolution: '720p', lyricOffsetMs: -500 };
  await exportVideo({ ...project, ...videoOptions, ffmpegPath: 'ffmpeg', duration: project.durationSeconds }, video);
  const sample = (time: string) => ffmpeg(['-ss', time, '-i', video, '-vn', '-t', '0.05', '-ac', '1', '-f', 's16le', '-']);
  const leadIn = sample('3.30');
  assert.ok(leadIn.length > 0 && leadIn.every(byte => byte === 0), 'the source audio is delayed until after the title');
  assert.ok(sample('3.70').some(byte => byte !== 0), 'the full audio starts after the delayed opening');
  const result = await exportSongThumbnail(project, video, destination, videoOptions);
  assert.equal(result.scene, 'openingTitle');
  assert.ok(result.timeSeconds > 1 && result.timeSeconds < 2.5, 'use the title after the actual intro duration');
  assert.deepEqual((await readFile(destination)).subarray(0, 2), Buffer.from([0xff, 0xd8]));
  const pixels = ffmpeg(['-i', destination, '-frames:v', '1', '-pix_fmt', 'rgb24', '-c:v', 'rawvideo', '-threads', '1',
    '-vf', 'crop=1280:720', '-f', 'rawvideo', '-']);
  assert.equal(pixels.length, 1280 * 720 * 3);
  const rgb = (x: number, y: number) => [...pixels.subarray((y * 1280 + x) * 3, (y * 1280 + x) * 3 + 3)];
  const [red, green, blue] = rgb(1100, 100);
  assert.ok(red > 220 && green < 35 && blue < 35, 'the title background remains in the thumbnail');
  const [r, g, b] = rgb(100, 100);
  assert.ok(b > 220 && r < 35 && g < 35, 'the corner logo remains in the thumbnail');
  const text = pixels.some((red, index) => index % 3 === 0 && red > 220 && pixels[index + 1] > 220 && pixels[index + 2] > 220);
  assert.ok(text, 'the title text remains in the thumbnail');
});
