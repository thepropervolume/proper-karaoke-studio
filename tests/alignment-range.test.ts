/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import operations from '../src/main/studio-operations.cjs';
import flaggedAlignment from '../src/main/flagged-alignment.cjs';
import { alignFlaggedProject } from '../src/cli/standalone-lyrics.mjs';
import { loadProject, saveProject } from '../src/domain/project-file.mjs';

const ffmpegAvailable = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;
const sampleRate = 16_000;

async function track(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'tpv-range-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const audioPath = join(folder, 'track.wav');
  const bytes = Buffer.alloc(44 + 2 * sampleRate * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(2 * sampleRate, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  for (let index = 0; index < 2 * sampleRate; index++) {
    const sample = index >= sampleRate * 0.5 && index < sampleRate ? 2000 : -1000;
    bytes.writeInt16LE(sample, 44 + index * 2);
  }
  await writeFile(audioPath, bytes);
  return { audioPath, language: 'en', lyrics: ['One line'] };
}

test('full-song alignment still uses the original input and needs no FFmpeg crop', async t => {
  const source = await track(t);
  const request = await operations.prepareAlignmentInput(source, 'whisperx');
  const expected = { duration: 2, words: [{ word: 'One', start: 0.1, end: 0.4 }] };
  const result = await operations.runAlignmentRange(request, 'not-a-real-ffmpeg', clip => {
    assert.deepEqual(clip, { ...source, engine: 'whisperx' });
    return expected;
  });
  assert.equal(result, expected);
});

test('the local singing pipeline forwards progress and review lines for the supplied lyrics', async t => {
  const source = await track(t);
  const script = join(dirname(source.audioPath), 'aligner.cjs');
  const expected = { duration: 2, words: [
    { word: 'One', start: 0.1, end: 0.4 },
    { word: 'line', start: 0.5, end: 0.8 },
  ], reviewLineIndexes: [0] };
  await writeFile(script, `
    const fs = require('node:fs');
    const arg = key => process.argv[process.argv.indexOf('--' + key) + 1];
    if (arg('engine') !== 'singing-ctc' || JSON.parse(fs.readFileSync(arg('input'))).lyrics[0] !== 'One line') process.exit(2);
    console.error('Studio alignment progress: ' + JSON.stringify({ message: 'Analyzing singing…', progress: 0.5 }));
    fs.writeFileSync(arg('output'), ${JSON.stringify(JSON.stringify(expected))});
  `);
  const progress: unknown[] = [];
  const result = await operations.alignLyrics(source, script, () => process.execPath, 'singing-ctc', event => progress.push(event));
  assert.deepEqual(result, expected);
  assert.deepEqual(progress, [{ phase: 'aligning', message: 'Analyzing singing…', progress: 0.5 }]);
  await assert.rejects(operations.prepareAlignmentInput({ ...source, language: 'es' }, 'singing-ctc'), /supported by Singing Aligner/);
  await assert.rejects(operations.prepareAlignmentInput({ ...source, range: { startSeconds: 0, endSeconds: 601 } }, 'singing-ctc'), /ten minutes/);
});

test('range alignment crops PCM precisely and shifts timestamps to the original track', { skip: !ffmpegAvailable }, async t => {
  const source = await track(t);
  const request = await operations.prepareAlignmentInput({ ...source, range: { startSeconds: 0.5, endSeconds: 1 } }, 'whisperx');
  let scratch = '';
  const result = await operations.runAlignmentRange(request, 'ffmpeg', async clip => {
    scratch = dirname(clip.audioPath);
    assert.notEqual(clip.audioPath, source.audioPath);
    assert.equal(basename(clip.audioPath), basename(source.audioPath));
    assert.equal(clip.duration, 0.5);
    assert.deepEqual(clip.lyrics, ['One line']);
    const wav = await readFile(clip.audioPath);
    let chunk = 12;
    while (chunk + 8 <= wav.length && wav.toString('ascii', chunk, chunk + 4) !== 'data') {
      const size = wav.readUInt32LE(chunk + 4);
      chunk += 8 + size + (size % 2);
    }
    assert.equal(wav.readUInt32LE(chunk + 4), sampleRate);
    for (let index = chunk + 8; index < wav.length; index += 2) assert.equal(wav.readInt16LE(index), 2000);
    return { duration: 0.5, words: [{ word: 'One', start: 0.1, end: 0.4 }], reviewLineIndexes: [0] };
  });
  assert.deepEqual(result, { duration: 2, words: [{ word: 'One', start: 0.6, end: 0.9 }], reviewLineIndexes: [0] });
  await assert.rejects(stat(scratch), { code: 'ENOENT' });
});

test('Vultr keeps the song name when converting its upload to MP3', { skip: !ffmpegAvailable }, async t => {
  const source = await track(t);
  const audioPath = join(dirname(source.audioPath), 'Example Artist - Song Title.flac');
  const encoded = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', source.audioPath, '-c:a', 'flac', audioPath], { windowsHide: true });
  assert.equal(encoded.status, 0, String(encoded.stderr));
  const result = await operations.runCloudAlignment({ ...source, audioPath, engine: 'vultr', duration: 2 }, 'fixture-key', 'ffmpeg', {
    fetchImpl: async (_url, init) => {
      const file = init.body.get('file');
      assert.equal(file.name, 'Example Artist - Song Title.mp3');
      assert.equal(file.type, 'audio/mpeg');
      assert.ok(file.size > 0);
      return Response.json({ duration: 2, words: [{ text: 'One', start: 0.1, end: 0.4 }, { text: 'line', start: 0.4, end: 0.9 }] });
    },
  });
  assert.equal(result.words.length, 2);
});

test('invalid audio ranges and out-of-clip results preserve the source and remove scratch files', { skip: !ffmpegAvailable }, async t => {
  const source = await track(t);
  const input = await readFile(source.audioPath);
  const prepared = (startSeconds: number, endSeconds: number, engine = 'whisperx') =>
    operations.prepareAlignmentInput({ ...source, range: { startSeconds, endSeconds } }, engine);
  await assert.rejects(prepared(1, 0), /start and end in order/);
  await assert.rejects(prepared(0, 0.05), /at least 0.1 seconds/);
  await assert.rejects(prepared(0, 301, 'qwen'), /five minutes/);
  await assert.rejects(operations.runAlignmentRange(await prepared(1, 3), 'ffmpeg', () => assert.fail('must not align')), /past the selected track/);
  let scratch = '';
  await assert.rejects(operations.runAlignmentRange(await prepared(0, 0.5), 'ffmpeg', clip => {
    scratch = dirname(clip.audioPath);
    return { duration: 0.5, words: [{ word: 'One', start: 0.1, end: 0.8 }] };
  }), /outside the selected audio section/);
  await assert.rejects(stat(scratch), { code: 'ENOENT' });
  assert.deepEqual(await readFile(source.audioPath), input);
});

test('flagged sync hands the aligner separate cropped audio and only flagged lyric text', { skip: !ffmpegAvailable }, async t => {
  const source = await track(t);
  const cues = [
    { id: 'early', text: 'One', startSeconds: .18, endSeconds: .4, words: [] },
    { id: 'leave', text: 'Unrelated', startSeconds: .6, endSeconds: 1.2, words: [] },
    { id: 'late', text: 'Three', startSeconds: 1.48, endSeconds: 1.8, words: [] },
  ];
  const flagged = flaggedAlignment.flaggedAlignmentInput({ cues, ids: ['late', 'early'] });
  const plan = flaggedAlignment.prepareFlaggedAlignment(flagged, 2, 'vultr');
  assert.equal(plan.jobs.length, 2);
  const request = await operations.prepareAlignmentInput({ ...source, lyrics: ['One', 'Three'] }, 'vultr');
  const inputs: { lyrics: string[]; duration: number }[] = [];
  const result = await flaggedAlignment.alignFlaggedSections(plan, request, 'ffmpeg', clip => {
    assert.notEqual(clip.audioPath, source.audioPath);
    inputs.push({ lyrics: clip.lyrics, duration: clip.duration });
    if (clip.lyrics[0] === 'Three') throw new Error('Could not align late section.');
    return { duration: clip.duration, words: [{ word: 'One', start: .18, end: .38 }] };
  }, () => {}, () => true);
  assert.deepEqual(inputs, [{ lyrics: ['One'], duration: .6 }, { lyrics: ['Three'], duration: .8 }]);
  assert.deepEqual(result, {
    sections: [{ startIndex: 0, endIndex: 0, duration: 2, words: [{ word: 'One', start: .18, end: .38 }] }],
    issues: [{ startIndex: 2, endIndex: 2, message: 'Could not align late section.' }],
  });
});

test('CLI flagged alignment updates only marked cues and persists unresolved flags', { skip: !ffmpegAvailable }, async t => {
  const { audioPath } = await track(t);
  const file = join(dirname(audioPath), 'fixture.json.psj');
  const lyrics = [
    { id: 'early', text: 'One', startSeconds: .15, endSeconds: .4, words: [] },
    { id: 'leave', text: 'Unrelated', startSeconds: .6, endSeconds: 1.2, words: [] },
    { id: 'late', text: 'Three', startSeconds: 1.48, endSeconds: 1.8, words: [] },
  ];
  await saveProject(file, { schema: 'com.thepropervolume.karaoke-studio', version: 1, title: '', artist: '', durationSeconds: 2,
    lyrics, stems: [], flaggedCueIds: ['early', 'late'] });
  const result = await alignFlaggedProject({ file, audio: audioPath, language: 'en', engine: 'whisperx', ffmpegPath: 'ffmpeg' }, clip => {
    if (clip.lyrics[0] === 'Three') throw new Error('Could not align late cue.');
    return { duration: clip.duration, words: [{ word: 'One', start: .21, end: .38 }] };
  });
  assert.equal(result.alignedCues, 1);
  assert.deepEqual(result.flaggedCueIds, ['late']);
  assert.deepEqual(result.issues, [{ firstCue: 3, lastCue: 3, message: 'Could not align late cue.' }]);
  const saved = await loadProject(file);
  assert.equal(saved.lyrics[0].startSeconds, .21);
  assert.deepEqual(saved.lyrics.slice(1), lyrics.slice(1));
  assert.deepEqual(saved.flaggedCueIds, ['late']);
});
