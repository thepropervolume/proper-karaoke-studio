import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import test from 'node:test';
import yauzl from 'yauzl';
import { CdgPlayer } from '../src/domain/cdg';
import { exportCdgPackage } from '../src/main/studio-operations.cjs';

const hasLibass = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { windowsHide: true }).stdout?.includes(' subtitles ');
const hasMp3 = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { windowsHide: true }).stdout?.includes(' libmp3lame ');

function ffmpeg(...args: string[]) {
  const result = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { windowsHide: true });
  assert.equal(result.status, 0, result.stderr?.toString());
  return result.stdout;
}

function amplitude(pcm: Buffer, frequency: number, rate: number) {
  let inPhase = 0, quadrature = 0;
  for (let sample = 0; sample < pcm.length / 4; sample++) {
    const phase = 2 * Math.PI * frequency * sample / rate;
    const value = pcm.readFloatLE(sample * 4);
    inPhase += value * Math.cos(phase);
    quadrature += value * Math.sin(phase);
  }
  return 8 * Math.hypot(inPhase, quadrature) / pcm.length;
}

test('MP3+G archive pairs authored graphics with the backing mix on the song clock', {
  skip: !hasLibass || !hasMp3, timeout: 30000,
}, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'tpv-mp3g-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const duration = 2;
  const stems = [
    { role: 'instrumental', frequency: 440, volume: 1 },
    { role: 'backing', frequency: 660, volume: 0.5 },
    { role: 'lead', frequency: 1020, volume: 0 },
  ].map(stem => {
    const file = join(folder, stem.role + '.wav');
    ffmpeg('-f', 'lavfi', '-i', `sine=frequency=${stem.frequency}:duration=${duration}`, file);
    return { ...stem, path: file };
  });
  const lyrics = [{ id: 'one', text: 'Sing together', startSeconds: 0.4, endSeconds: 1.6, words: [] }];
  const archive = join(folder, 'karaoke.zip');
  const request = {
    artist: 'TPV/Artist', title: 'Sing: together?', ffmpegPath: 'ffmpeg', duration, stems, lyrics,
    videoPresentation: { titleCard: { enabled: true, placement: 'both', duration: 8 } },
  };
  assert.equal(await exportCdgPackage(request, archive), archive);

  const zip = await yauzl.openPromise(archive, { lazyEntries: true });
  const files = new Map<string, Buffer>();
  for await (const entry of zip.eachEntry()) {
    files.set(entry.fileName, await buffer(await zip.openReadStreamPromise(entry)));
  }
  assert.deepEqual([...files.keys()], ['TPVArtist - Sing together.cdg', 'TPVArtist - Sing together.mp3']);
  assert.equal(new CdgPlayer(files.get('TPVArtist - Sing together.cdg')!).durationSeconds, duration);
  const pairedAudio = join(folder, 'paired.mp3');
  await writeFile(pairedAudio, files.get('TPVArtist - Sing together.mp3')!);
  const rate = 8000;
  const decoded = ffmpeg('-i', pairedAudio, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-');
  assert.ok(Math.abs(decoded.length / (rate * 4) - duration) < 0.05);
  const sample = decoded.subarray(rate, 5 * rate);
  const instrumental = amplitude(sample, 440, rate);
  const backing = amplitude(sample, 660, rate);
  const lead = amplitude(sample, 1020, rate);
  assert.ok(instrumental > 0.05 && backing > 0.02 && lead < 0.005);
  assert.ok(Math.abs(backing / instrumental - 0.5) < 0.06, 'Backing vocals keep the saved gain.');

  const original = await readFile(archive);
  await assert.rejects(exportCdgPackage(request, archive), { code: 'EEXIST' });
  await assert.rejects(exportCdgPackage({ ...request, ffmpegPath: join(folder, 'missing-ffmpeg') }, archive, true),
    /could not start ffmpeg/i);
  assert.deepEqual(await readFile(archive), original);
  assert.ok((await readdir(folder)).every(name => !name.startsWith('.tpv-export-')));
});
