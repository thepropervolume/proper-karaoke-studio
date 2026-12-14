import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import songs from '../src/main/song-source.cjs';
import imports from '../src/main/song-import.cjs';
import { loadProject } from '../src/domain/project-file.mjs';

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

test('yt-dlp resolves a CLI override, profile environment, packaged tool, then PATH', async t => {
  const root = await mkdtemp(join(tmpdir(), 'tpv-bundled-downloader-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'media-tools'));
  const bundled = join(root, 'media-tools', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  await writeFile(bundled, '', { mode: 0o700 });
  const settings = { resources: root, moduleDirectory: root, env: {} };
  assert.equal(await songs.resolveYtDlp('explicit-ytdlp', settings), 'explicit-ytdlp');
  assert.equal(await songs.resolveYtDlp(undefined, { ...settings, env: { KARASTUDIO_YT_DLP: 'profile-ytdlp' } }), 'profile-ytdlp');
  assert.equal(await songs.resolveYtDlp(undefined, settings), bundled);
  assert.equal(await songs.resolveYtDlp(undefined, { resources: '', moduleDirectory: join(root, 'missing'), env: {} }), 'yt-dlp');
});

test('song import uses track metadata and never treats uploader as the artist', () => {
  assert.deepEqual(songs.songImportDetails({ title: 'Source page', track: 'Real song', artists: ['First', 'Second'] }),
    { title: 'Real song', artist: 'First, Second', suggestedDetails: false });
  assert.deepEqual(songs.songImportDetails({ title: 'https://example.com/media?secret=test', uploader: 'Random channel' }),
    { title: 'Imported Song', artist: '', suggestedDetails: true });
  assert.deepEqual(songs.songImportDetails({ title: 'Page', artist: 'Default' }, { title: 'Override', artist: 'Also override' }),
    { title: 'Override', artist: 'Also override', suggestedDetails: false });
});

test('source filenames retain readable artist and title while staying portable', () => {
  assert.equal(songs.songBaseName({ artist: 'Sigur Rós', title: 'Stefán' }), 'Sigur Rós - Stefán');
  assert.equal(songs.songBaseName({ artist: 'AC/DC', title: 'Back in Black' }), 'AC-DC - Back in Black');
  assert.equal(songs.songBaseName({ title: 'CON.' }), '_CON');
  assert.equal(songs.songBaseName({ title: 'Title Only' }), 'Title Only');
  assert.equal(songs.songBaseName({ title: '...' }), 'Imported Song');
  assert.ok(Buffer.byteLength(songs.songBaseName({ title: '🎵'.repeat(100) })) <= 220);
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
  let slowRequest: () => void;
  const sawSlowRequest = new Promise<void>(resolve => { slowRequest = resolve; });
  const server = createServer((request, response) => {
    seen.push(request.url ?? '');
    if (request.url === '/slow.mp4') { slowRequest(); return; }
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
  const library = join(directory, 'library');
  const libraryAlias = join(directory, 'library alias');
  await mkdir(library);
  await symlink(library, libraryAlias, process.platform === 'win32' ? 'junction' : 'dir');
  const outputDirectory = join(libraryAlias, 'first song');
  const sourceRequest = { url, directory: outputDirectory, artist: 'Example Artist', title: 'Example Song' };
  const file = await songs.downloadSongAudio(sourceRequest);
  assert.equal(file, join(outputDirectory, 'Example Artist - Example Song.wav'));
  const audio = await readFile(file);
  assert.equal(audio.subarray(0, 4).toString(), 'RIFF');
  assert.equal(audio.subarray(8, 12).toString(), 'WAVE');
  assert.ok(audio.length > 10_000);
  assert.ok(seen.includes('/audio.mp4?token=sample-private-query&version=2'));
  assert.deepEqual(await readdir(outputDirectory), ['Example Artist - Example Song.wav']);

  await assert.rejects(songs.downloadSongAudio(sourceRequest), { code: 'EEXIST' });
  assert.deepEqual(await readFile(file), audio);
  const playlistDirectory = join(directory, 'first playlist song');
  await songs.downloadSongAudio({ url: base + '/playlist', directory: playlistDirectory });
  assert.ok(seen.includes('/audio.mp4?item=first'));
  assert.ok(!seen.includes('/audio.mp4?item=second'));
  const failedDirectory = join(directory, 'failed download');
  await assert.rejects(songs.downloadSongAudio({ url: base + '/private.mp4?token=sample-private-query', directory: failedDirectory }),
    (error: Error) => /yt-dlp failed/.test(error.message) && !error.message.includes('sample-private-query'));
  assert.deepEqual(await readdir(failedDirectory), []);

  const importFolder = join(directory, 'new project');
  const result = await imports.importSong({ url, directory: importFolder, artist: 'Example Artist', title: 'Example Song' });
  assert.equal(result.audio, join(importFolder, 'Example Artist - Example Song.wav'));
  assert.equal(result.project, join(importFolder, 'song.json.psj'));
  const project = await loadProject(result.project);
  assert.equal(project.artist, 'Example Artist');
  assert.equal(project.title, 'Example Song');
  assert.equal(project.stems[0].path, result.audio);
  assert.equal(project.stems[0].role, 'other');
  assert.equal(project.stems[0].volume, 1);
  assert.match(await readFile(result.project, 'utf8'), /"path": "Example Artist - Example Song\.wav"/);
  assert.doesNotMatch(await readFile(result.project, 'utf8'), /sample-private-query/);
  await assert.rejects(imports.importSong({ url, directory: importFolder }), /already exists/);
  await assert.rejects(imports.importSong({ url: base + '/playlist', directory: join(directory, 'no playlist project') }), /playlist/);

  const cancelFolder = join(directory, 'canceled song');
  const controller = new AbortController();
  const resultPromise = assert.rejects(imports.importSong({ url: base + '/slow.mp4', directory: cancelFolder, signal: controller.signal }), /canceled/);
  await sawSlowRequest;
  controller.abort();
  await resultPromise;
  assert.ok(!(await readdir(directory)).includes('canceled song'));
});
