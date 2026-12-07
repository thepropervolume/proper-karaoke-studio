import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { acquireSongLyrics } from '../src/cli/song-lyrics.mjs';

async function scratch(context: TestContext) {
  const directory = await mkdtemp(path.join(tmpdir(), 'karastudio-song-lyrics-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('song lookup formats plain lyrics, keeps the provenance, and does not use provider timestamps', async context => {
  const directory = await scratch(context);
  const result = await acquireSongLyrics({
    directory, artist: 'Artist', title: 'Song', duration: 190, source: 'lrclib', album: 'Album', timing: 'align',
    ktoolsHome: 'chosen tools', ktoolsPython: 'chosen python', formatting: { minLength: 3, targetLength: 6, maxLength: 8 },
  }, {
    async download(request: Record<string, string | number | boolean>) {
      const outputDirectory = String(request.outputDirectory);
      assert.deepEqual(request, {
        artist: 'Artist', title: 'Song', duration: 190, source: 'lrclib', album: 'Album', outputDirectory,
        ktoolsHome: 'chosen tools', python: 'chosen python', noFormat: true,
      });
      assert.equal(path.basename(outputDirectory), 'lyric-sources');
      const provider = path.join(outputDirectory, 'LRCLIB');
      await mkdir(provider);
      const plain = path.join(provider, 'raw.txt');
      const timed = path.join(provider, 'old.lrc');
      const manifest = path.join(outputDirectory, 'summary.json');
      await Promise.all([
        writeFile(plain, '[Verse 1]\nHold on A/B\n'),
        writeFile(timed, '[01:23.00]Wrong edit\n'),
        writeFile(manifest, '{"recording":"some catalog version"}\n'),
      ]);
      return { plain_file: plain, synced_file: timed, manifest_file: manifest,
        source: 'LRCLIB', warnings: ['Several editions matched.'] };
    },
  });
  assert.deepEqual(result.lines.map((line: { text: string }) => line.text), ['Hold', 'on A/B']);
  assert.equal(result.acquisition.mode, 'fetched');
  assert.equal(result.acquisition.provider, 'LRCLIB');
  assert.deepEqual(result.acquisition.warnings, ['Several editions matched.']);
  assert.equal(await readFile(result.acquisition.file, 'utf8'), 'Hold\non A/B\n');
  assert.equal(await readFile(result.acquisition.plain, 'utf8'), '[Verse 1]\nHold on A/B\n');
  assert.equal(await readFile(result.acquisition.manifest, 'utf8'), '{"recording":"some catalog version"}\n');
});

test('explicit timed lyrics bypass lookup and are required for timing to be kept', async context => {
  const directory = await scratch(context);
  const lyricFile = path.join(directory, 'provided.lrc');
  await writeFile(lyricFile, '[00:04.00]First line\n[00:08.00]Next line\n');
  const download = async () => { assert.fail('Unexpected lyric lookup.'); };
  const lyrics = await acquireSongLyrics({ directory, lyricFile, timing: 'keep' }, { download });
  assert.deepEqual(lyrics.acquisition, { mode: 'provided', file: lyricFile });
  assert.equal(lyrics.lines[0].startSeconds, 4);
  await assert.rejects(acquireSongLyrics({ directory, timing: 'keep' }, { download }), /explicitly supplied timed --lyrics/);
});

test('song lookup does not accept a returned lyric file outside the sources directory', async context => {
  const directory = await scratch(context);
  const outside = path.join(directory, 'outside.txt');
  await writeFile(outside, 'This is not a source lyric file.\n');
  await assert.rejects(acquireSongLyrics({ directory, timing: 'align' }, {
    async download({ outputDirectory }: { outputDirectory: string }) {
      const manifest = path.join(outputDirectory, 'summary.json');
      await writeFile(manifest, '{}');
      return { plain_file: outside, manifest_file: manifest };
    },
  }), /outside the song output directory/);
  assert.equal(await readFile(outside, 'utf8'), 'This is not a source lyric file.\n');
});
