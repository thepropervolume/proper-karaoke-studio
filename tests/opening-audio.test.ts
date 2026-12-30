/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import test from 'node:test';
import yauzl from 'yauzl';
import { projectVisuals } from '../src/cli/project-visuals.mjs';
import { CdgPlayer } from '../src/domain/cdg';
import { defaultLyricStyle, layoutLyrics } from '../src/domain/lyric-style';
import { toAss } from '../src/domain/lyrics-formats';
import { loadProject, projectSchema, saveProject } from '../src/domain/project-file.mjs';
import { normalizeVideoPresentation, videoCountdownBar, videoTimeline } from '../src/domain/video-presentation';
import { runExportQueue } from '../src/main/export-queue.cjs';
import { importKit } from '../src/main/kit-import.cjs';
import { exportVideo } from '../src/main/studio-operations.cjs';

const line = (start: number, word = start) => ({
  id: 'cue', text: 'Start here', startSeconds: start, endSeconds: word + 1,
  words: [{ text: 'Start here', startSeconds: word, endSeconds: word + 1 }],
});

test('countdown uses actual lyric onset and available space after opening assets', () => {
  const style = { ...defaultLyricStyle, countdownBar: { ...defaultLyricStyle.countdownBar, enabled: true } };
  const card = normalizeVideoPresentation({ titleCard: { enabled: true, placement: 'opening', duration: 5 } });
  const plan = (start: number) => videoTimeline([line(start)], 20, card, style);
  for (const start of [0, 1.5, 6.5, 7, 10.999]) {
    const timeline = plan(start);
    assert.equal(videoCountdownBar(timeline, style), null);
    assert.equal(timeline.audioStart, Math.max(0, 6.5 - start));
    const ass = toAss('Song', '', 20, [line(start)], 'video', style, { offset: timeline.audioStart, openingCountdown: null });
    assert.ok(!ass.includes('\\clip('), 'the full-song bar cannot leak through a short opening');
  }
  const long = videoCountdownBar(plan(11), style);
  assert.deepEqual([long?.start, long?.end], [5, 11]);
  const delayed = [line(8, 8.25)];
  const layout = layoutLyrics(delayed, 20, style);
  assert.equal(layout.bars[0].end, 8.25);
  assert.ok(layout.entries[0].showAt <= layout.entries[0].leadInCue!.startSeconds - 2);
  assert.equal(videoCountdownBar(videoTimeline(delayed, 20, undefined, style), style)?.end, 8.25);
});

test('four clicks reserve exactly the missing beats and stay off for legacy projects', () => {
  const settings = normalizeVideoPresentation({ openingAudio: { fourClicks: true } });
  assert.equal(videoTimeline([line(1)], 4).clicks, null);
  assert.equal(videoTimeline([], 4, settings).clicks, null);
  const plan = videoTimeline([line(.5)], 4, settings);
  assert.equal(plan.audioStart, 1.5);
  assert.deepEqual(plan.clicks, { start: 0, beat: .5 });
  assert.deepEqual(videoTimeline([line(5)], 8, settings, undefined, 60).clicks, { start: 1, beat: 1 });
});

function ffmpeg(...args: string[]) {
  const result = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 0, result.stderr?.toString());
  return result.stdout;
}

const enabled = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { windowsHide: true }).stdout?.includes(' subtitles ') &&
  spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { windowsHide: true }).stdout?.includes(' libmp3lame ');

function envelope(file: string) {
  const rate = 12000;
  const pcm = ffmpeg('-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-');
  return (seconds: number, length = .03) => {
    let peak = 0;
    const from = Math.max(0, Math.round(rate * seconds));
    const end = Math.min(pcm.length / 4, from + Math.round(rate * length));
    for (let i = from; i < end; i++) peak = Math.max(peak, Math.abs(pcm.readFloatLE(i * 4)));
    return peak;
  };
}

test('CLI appearance values drive opening audio, MP3+G alignment, click timing and portable kits', {
  skip: !enabled, timeout: 90000,
}, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'karastudio-opening-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const source = join(folder, 'source.wav'), intro = join(folder, 'intro.wav');
  const duration = 2;
  ffmpeg('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', String(duration), source);
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=500:duration=3', intro);
  const file = join(folder, 'sample.json.psj');
  const stems = [{ id: 'stem', path: source, name: 'Instrumental', role: 'instrumental', volume: 1, voice: '', durationSeconds: duration }];
  const lyrics = [line(.5)];
  await saveProject(file, { schema: projectSchema, version: 1, title: 'Test', artist: 'Studio', bpm: 96,
    durationSeconds: duration, stems, lyrics });
  await projectVisuals('presentation', { positional: [], options: { project: file, set: [
    'openingAudio.path=' + intro, 'openingAudio.fourClicks=true', 'openingAudio.overlapSong=false',
  ] } });
  const project = await loadProject(file);
  assert.deepEqual(project.videoPresentation.openingAudio, { path: intro, fourClicks: true, overlapSong: false });
  assert.equal(JSON.parse(await readFile(file, 'utf8')).videoPresentation.openingAudio.path, 'intro.wav');
  const { mp4, mp3g, tpvkit } = await runExportQueue({ project, directory: folder, formats: ['mp4', 'mp3g', 'tpvkit'],
    ffmpegPath: 'ffmpeg', videoOptions: { resolution: '720p' } });
  const peak = envelope(mp4);
  assert.ok(peak(.05) > .03 && peak(1.94) > .03, 'opening track plays while the song is delayed');
  assert.ok(peak(2.05, .95) < .005, 'opening track stops at the song start');
  const zip = await yauzl.openPromise(mp3g, { lazyEntries: true });
  const files = new Map<string, Buffer>();
  for await (const entry of zip.eachEntry()) files.set(entry.fileName.split('.').at(-1)!, await buffer(await zip.openReadStreamPromise(entry)));
  assert.equal(new CdgPlayer(files.get('cdg')!).durationSeconds, 4, 'paired graphics include two seconds of lead');
  const audio = join(folder, 'paired.mp3');
  await writeFile(audio, files.get('mp3')!);
  const mp3Peak = envelope(audio);
  for (const time of [0, .625, 1.25, 1.875]) {
    assert.ok(mp3Peak(time - .01, .05) > .12, 'count-in beat present on MP3+G at ' + time);
    assert.ok(peak(time - .01, .05) > .12, 'count-in beat present on MP4 at ' + time);
    assert.ok(mp3Peak(time + .1, .4) < .005, 'no opening track in MP3+G');
  }
  assert.ok(mp3Peak(2.47, .5) < .005, 'no fifth click');
  const restored = (await importKit(tpvkit, join(folder, 'again.json.psj'))).project;
  assert.equal(restored.videoPresentation.openingAudio.fourClicks, true);
  assert.deepEqual(await readFile(restored.videoPresentation.openingAudio.path), await readFile(intro));
  const overlap = join(folder, 'overlap.mp4');
  await exportVideo({ ...project, duration, resolution: '720p', ffmpegPath: 'ffmpeg',
    videoPresentation: { openingAudio: { path: intro, overlapSong: true } } }, overlap);
  const overlapPeak = envelope(overlap);
  assert.ok(overlapPeak(.05) > .03 && overlapPeak(2.2) > .03, 'opening track can overlap the song');
});
