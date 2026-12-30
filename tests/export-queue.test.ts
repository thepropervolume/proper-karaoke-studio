/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { checkFormats, type ExportProgress } from '../src/domain/export-formats';
import { normalizeVideoPresentation } from '../src/domain/video-presentation';
import { runExportQueue } from '../src/main/export-queue.cjs';
import { validatePng } from '../src/main/export-image.cjs';

async function workspace(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'studio-queue-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const project = {
  schema: 'com.thepropervolume.karaoke-studio', version: 1, title: 'Example', artist: 'Studio',
  bpm: 120, key: 'C', djCode: 'QA', trackNumber: '003', studio: 'Test studio',
  durationSeconds: 2, stems: [],
  lyrics: [{ text: 'Demo', id: 'line', startSeconds: 1, endSeconds: 1.5, words: [] }],
};

test('batch preflights existing outputs and never replaces source files', async t => {
  const directory = await workspace(t), file = join(directory, 'Studio - Example.json');
  const args = { directory, formats: ['lrc', 'json'], project };
  assert.throws(() => checkFormats([]));
  assert.throws(() => checkFormats(['cdg', 'cdg']));
  assert.throws(() => checkFormats(['__proto__']));
  await writeFile(file, 'important');
  await assert.rejects(runExportQueue(args), /already exists/);
  let conflicts: string[] = [];
  assert.equal(await runExportQueue({ ...args, confirmReplace: async (paths: string[]) => { conflicts = paths; return false; } }), null);
  assert.deepEqual(conflicts, [file]);
  await assert.rejects(runExportQueue({ ...args, protectedFiles: [file], overwrite: true }), /different from project/);
  assert.deepEqual(await readdir(directory), ['Studio - Example.json']);
  assert.equal(await readFile(file, 'utf8'), 'important');
});

test('a truncated overlay fails before FFmpeg launches, preserves an existing video and allows remaining exports', async t => {
  const directory = await workspace(t), file = join(directory, 'Studio - Example.mp4');
  const logo = join(directory, 'damaged.png');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  await writeFile(logo, png);
  await validatePng(logo);
  await writeFile(logo, png.subarray(0, -6));
  await writeFile(file, 'prior video');
  const steps: ExportProgress[] = [];
  const videoPresentation = normalizeVideoPresentation({ logo: { path: logo } });
  const options = { project: { ...project, stems: [{ path: 'unused.wav', volume: 1 }], videoPresentation },
    directory, formats: ['json', 'mp4', 'lrc'], videoOptions: { lyricOffsetMs: 250 }, ffmpegPath: join(directory, 'absent-ffmpeg'),
    overwrite: true, onProgress: (step: ExportProgress) => steps.push(step) };
  await assert.rejects(runExportQueue(options), /Saved JSON, LRC.*overlay logo.*damaged\.png.*Re-save/);
  assert.equal(await readFile(file, 'utf8'), 'prior video');
  assert.deepEqual(await readFile(logo), png.subarray(0, -6));
  assert.deepEqual(steps.filter(step => step.state !== 'running').map(step => [step.format, step.state]),
    [['json', 'complete'], ['mp4', 'failed'], ['lrc', 'complete']]);
  const json = JSON.parse(await readFile(join(directory, 'Studio - Example.json'), 'utf8'));
  assert.equal(json.lyrics[0].startSeconds, 1.25);
  assert.equal(json.studio, project.studio);
  assert.equal(project.lyrics[0].startSeconds, 1);
  assert.match(await readFile(join(directory, 'Studio - Example.lrc'), 'utf8'), /\[bpm:120\]/);
  const badChecksum = Buffer.from(png);
  badChecksum[42] ^= 4;
  await writeFile(logo, badChecksum);
  await assert.rejects(validatePng(logo), /checksum/);
});

const media = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { windowsHide: true }).stdout?.includes(' subtitles ');
function fixture(parameters: string[]) {
  const result = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', ...parameters], { windowsHide: true, timeout: 20000 });
  assert.equal(result.status, 0, result.stderr?.toString());
}

test('exports ordered CD+G, MP4, kit, paired MP3 and timed files with measured progress', { skip: !media, timeout: 90000 }, async t => {
  const directory = await workspace(t), song = join(directory, 'tone.wav'), logo = join(directory, 'mark.png');
  fixture(['-f', 'lavfi', '-i', 'anullsrc=r=44100', '-t', '2', song]);
  fixture(['-f', 'lavfi', '-i', 'color=blue:s=64x64', '-frames:v', '1', '-threads', '1', logo]);
  const steps: ExportProgress[] = [];
  const formats = ['cdg', 'mp4', 'tpvkit', 'mp3g', 'srt'];
  const videoPresentation = normalizeVideoPresentation({ logo: { path: logo } });
  const outputs = await runExportQueue({
    project: { ...project, stems: [{ name: 'Tone', path: song, volume: 1 }], videoPresentation },
    directory, formats, videoOptions: { resolution: '720p' }, ffmpegPath: 'ffmpeg',
    onProgress: (step: ExportProgress) => steps.push(step),
  });
  assert.deepEqual(Object.keys(outputs), formats);
  assert.deepEqual(steps.filter(step => step.state === 'complete' && step.fraction === 1).map(step => step.format), formats);
  for (const format of formats) {
    assert.ok((await stat(outputs[format])).size > 0);
    if (format !== 'srt') assert.ok(steps.some(step => step.format === format && step.state === 'running' && (step.fraction ?? 0) > 0), format);
  }
  for (const extension of ['jpg', 'gif']) {
    const bad = join(directory, 'bad.' + extension);
    fixture(['-f', 'lavfi', '-i', 'color=green:s=64x64', '-frames:v', '1', '-threads', '1', bad]);
    await writeFile(bad, (await readFile(bad)).subarray(0, -2));
    await assert.rejects(runExportQueue({
      project: { ...project, stems: [{ path: song, volume: 1 }], backgroundPath: bad },
      directory, formats: ['mp4'], ffmpegPath: 'ffmpeg', overwrite: true,
    }), /backdrop.*bad\.(?:jpg|gif)/);
  }
});
