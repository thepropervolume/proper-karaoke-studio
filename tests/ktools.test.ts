import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

const { downloadLyrics, lookupLyricDraft } = createRequire(import.meta.url)('../src/main/ktools.cjs');

async function stubKtools(context: TestContext, contents: string) {
  const ktoolsHome = await mkdtemp(join(tmpdir(), 'Studio ktools test '));
  context.after(() => rm(ktoolsHome, { recursive: true, force: true }));
  const excluded = new Set(['GENIUS_ACCESS_TOKEN', 'APIKEY_GENIUSLYRICS_ACCESSTOKEN']);
  const env = Object.fromEntries(Object.keys(process.env).filter(name => !excluded.has(name.toUpperCase()))
    .map(name => [name, process.env[name]]));
  context.mock.property(process, 'env', { ...env, KARASTUDIO_CREDENTIALS_DIR: ktoolsHome });
  await mkdir(join(ktoolsHome, 'python'));
  // Use Node as the child interpreter so this test exercises the CLI contract without a Python install.
  await writeFile(join(ktoolsHome, 'python', 'tpv_karaoke_lyrics.py'), contents);
  return { ktoolsHome, python: process.execPath, outputDirectory: join(ktoolsHome, 'output') };
}

test('passes literal lyric lookup arguments and keeps selection details', async context => {
  const stub = await stubKtools(context, `
    const args = process.argv.slice(2);
    const selection = { text_version_count: 2 };
    console.log(JSON.stringify({
      success: true, plain_file: 'lyrics.txt', manifest_file: 'lyrics.json', args,
      metadata: { selection }, warnings: ['Multiple versions matched.'],
    }));
  `);
  const result = await downloadLyrics({ ...stub, artist: 'A & B', title: '- Élégie', album: 'Record', duration: 180, source: 'lrclib' });
  assert.deepEqual(result.args, [
    '--quiet', '--json', '--artist=A & B', '--track=- Élégie', `--output-dir=${stub.outputDirectory}`,
    '--source=lrclib', '--album=Record', '--duration=180',
  ]);
  assert.equal(result.metadata.selection.text_version_count, 2);
  assert.deepEqual(result.warnings, ['Multiple versions matched.']);
});

test('passes the Genius profile token to ktools through its environment and redacts echoed diagnostics', async context => {
  const stub = await stubKtools(context, `
    const token = process.env.GENIUS_ACCESS_TOKEN;
    if (token !== 'private-fixture-token' || process.argv.join(' ').includes(token)) process.exit(2);
    console.log(JSON.stringify({ success: false, errors: ['Rejected ' + token] }));
    process.exit(1);
  `);
  await writeFile(join(stub.ktoolsHome, 'genius.credentials'), 'private-fixture-token');
  await assert.rejects(downloadLyrics({ ...stub, artist: 'Artist', title: 'Song', source: 'genius' }), error => {
    assert.match(String(error), /Rejected \[redacted\]/);
    return !String(error).includes('private-fixture-token');
  });
});

test('reports the ktools error from a failed lookup', async context => {
  const stub = await stubKtools(context, `
    console.log(JSON.stringify({ success: false, errors: ['No exact artist/title match.'] }));
    process.exitCode = 1;
  `);
  await assert.rejects(downloadLyrics({ ...stub, artist: 'Artist', title: 'Song' }), /No exact artist\/title match/);
});

const candidateLookup = `
  const fs = require('node:fs');
  const path = require('node:path');
  const args = process.argv.slice(2);
  if (!args.includes('--json') || !args.includes('--no-format')) process.exit(1);
  const directory = args.find(arg => arg.startsWith('--output-dir=')).slice('--output-dir='.length);
  fs.writeFileSync(path.join(__dirname, 'lookup-directory.txt'), directory);
  const first = path.join(directory, 'first.txt'), second = path.join(directory, 'second.txt');
  fs.writeFileSync(first, 'First test verse');
  fs.writeFileSync(second, 'Second test verse');
  console.log(JSON.stringify({
    success: true, plain_file: first, manifest_file: path.join(directory, 'lyrics.json'),
    results: [
      { source: 'LRCLIB', plain_file: first, metadata: { trackName: 'Track', artistName: 'Artist', albumName: 'Album', duration: 181, selection: { text_version_count: 3 } } },
      { source: 'Genius', plain_file: second },
    ],
  }));
`;

test('looks up provider versions, runs the configured formatter and removes temporary files', async context => {
  const stub = await stubKtools(context, candidateLookup);
  await writeFile(join(stub.ktoolsHome, 'python', 'tpv_karaoke_format_lyrics.py'), `
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    if (args.slice(1).join(',') !== '--min-length=8,--target-length=18,--max-length=24') process.exit(1);
    console.log(fs.readFileSync(args[0], 'utf8').replace(' test ', '\\n'));
  `);
  const progress: string[] = [];
  const result = await lookupLyricDraft({
    ...stub, artist: 'Artist', title: 'Track', format: { minLength: 8, targetLength: 18, maxLength: 24 },
    onProgress: (phase: string) => progress.push(phase),
  });
  assert.deepEqual(progress, ['finding', 'formatting']);
  assert.equal(result.editionCount, 3);
  assert.deepEqual(result.candidates.map((candidate: { text: string; formatted: boolean; album: string; duration?: number }) =>
    [candidate.text, candidate.formatted, candidate.album, candidate.duration]),
  [['First\nverse', true, 'Album', 181], ['Second\nverse', true, '', undefined]]);
  const temporary = await readFile(join(stub.ktoolsHome, 'python', 'lookup-directory.txt'), 'utf8');
  await assert.rejects(stat(temporary), { code: 'ENOENT' });
});

test('keeps usable lyrics when the formatter fails', async context => {
  const stub = await stubKtools(context, candidateLookup);
  await writeFile(join(stub.ktoolsHome, 'python', 'tpv_karaoke_format_lyrics.py'), 'process.exitCode = 2;');
  const result = await lookupLyricDraft({ ...stub, artist: 'Artist', title: 'Track' });
  assert.equal(result.candidates[0].text, 'First test verse');
  assert.equal(result.candidates[0].formatted, false);
});

test('stops a canceled lookup before using fetched text', async context => {
  const stub = await stubKtools(context, candidateLookup);
  const controller = new AbortController();
  await assert.rejects(lookupLyricDraft({
    ...stub, artist: 'Artist', title: 'Track', signal: controller.signal,
    onProgress(phase: string) { if (phase === 'formatting') controller.abort(); },
  }), { name: 'AbortError' });
  const temporary = await readFile(join(stub.ktoolsHome, 'python', 'lookup-directory.txt'), 'utf8');
  await assert.rejects(stat(temporary), { code: 'ENOENT' });
});

test('rejects lyric manifest paths outside the temporary folder', async context => {
  const stub = await stubKtools(context, `
    console.log(JSON.stringify({ success: true, plain_file: __filename, manifest_file: __filename }));
  `);
  await assert.rejects(lookupLyricDraft({ ...stub, artist: 'Artist', title: 'Track' }), /outside its temporary folder/);
});
