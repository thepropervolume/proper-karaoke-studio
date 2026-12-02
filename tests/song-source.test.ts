import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import songs from '../src/main/song-source.cjs';

const hasYtDlp = spawnSync('yt-dlp', ['--version'], { windowsHide: true }).status === 0;
const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;

test('song URL validation requires a web link and preserves signed queries', () => {
  const signed = 'https://example.com/video.mp4?signature=one%2Btwo&size=42';
  assert.equal(songs.validateSongUrl('  ' + signed + '  '), signed);
  for (const value of ['file:///song.mp4', 'ytsearch:Song title', '--exec', 'https://', 'https://example.com/song\n.mp4']) {
    assert.throws(() => songs.validateSongUrl(value), /HTTP or HTTPS song URL/);
  }
  assert.throws(() => songs.validateSongUrl('https://friend:private@example.com/audio'), /embedded username or password/);
});

test('yt-dlp converts one web video to a WAV and keeps URL secrets out of errors', {
  skip: !hasYtDlp || !hasFfmpeg, timeout: 30_000,
}, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tpv source audio '));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 3 }));
  const source = join(directory, 'fixture.mp4');
  const fixture = spawnSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=32x32:r=10:d=0.4',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.4', '-c:v', 'mpeg4',
    '-c:a', 'aac', '-aac_coder', 'twoloop', '-shortest', source,
  ], { windowsHide: true, timeout: 10_000 });
  assert.equal(fixture.status, 0, String(fixture.stderr));
  const media = await readFile(source);
  const seen: string[] = [];
  const server = createServer((request, response) => {
    seen.push(request.url ?? '');
    if (request.url === '/playlist') {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end('<html><title>Local playlist</title><video controls src="/audio.mp4?item=first"></video><video controls src="/audio.mp4?item=second"></video></html>');
      return;
    }
    if (!request.url?.startsWith('/audio.mp4?')) {
      response.writeHead(403).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': media.length });
    response.end(request.method === 'HEAD' ? undefined : media);
  });
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await new Promise<void>((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  const url = base + '/audio.mp4?token=sample-private-query&version=2';
  const outputDirectory = join(directory, 'first song');
  const file = await songs.downloadSongAudio({ url, directory: outputDirectory });
  assert.equal(file, join(outputDirectory, 'source.wav'));
  const audio = await readFile(file);
  assert.equal(audio.subarray(0, 4).toString(), 'RIFF');
  assert.equal(audio.subarray(8, 12).toString(), 'WAVE');
  assert.ok(audio.length > 10_000);
  assert.ok(seen.includes('/audio.mp4?token=sample-private-query&version=2'));
  assert.deepEqual(await readdir(outputDirectory), ['source.wav']);

  await assert.rejects(songs.downloadSongAudio({ url, directory: outputDirectory }), /already contains source.wav/);
  assert.deepEqual(await readFile(file), audio);
  const playlistDirectory = join(directory, 'first playlist song');
  await songs.downloadSongAudio({ url: base + '/playlist', directory: playlistDirectory });
  assert.ok(seen.includes('/audio.mp4?item=first'));
  assert.ok(!seen.includes('/audio.mp4?item=second'));
  const failedDirectory = join(directory, 'failed download');
  await assert.rejects(songs.downloadSongAudio({ url: base + '/private.mp4?token=sample-private-query', directory: failedDirectory }),
    (error: Error) => /yt-dlp failed/.test(error.message) && !error.message.includes('sample-private-query'));
  assert.deepEqual(await readdir(failedDirectory), []);
});
