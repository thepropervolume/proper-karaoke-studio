import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addProjectStems, projectCommand } from '../src/cli/project-commands.mjs';
import { loadProject, projectRevision, projectSchema, saveProject } from '../src/domain/project-file.mjs';
import { separatedStemRole } from '../src/domain/separated-stem-role';

test('project commands retain media references, metadata, and editable lyric cues', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tpv-studio-project-test-'));
  try {
    const projectPath = join(directory, 'song.tpv.json');
    const songPath = join(directory, 'song.wav');
    const lyricsPath = join(directory, 'lyrics.txt');
    await assert.rejects(loadProject(projectPath), { code: 'ENOENT' });
    await writeFile(songPath, 'test audio fixture');
    await writeFile(lyricsPath, '\uFEFFFirst line\nSecond line\n');
    const run = (group: string, action: string, positional: string[] = [], options = {}) =>
      projectCommand(group, action, { positional, options: { project: projectPath, ...options } }, {
        async probeAudio(file: string) {
          assert.equal(file, songPath);
          return 8;
        },
      });

    await run('project', 'init', [], { title: 'Studio CLI', artist: 'TPV' });
    await assert.rejects(run('project', 'init'), /already exists/);
    await run('stems', 'add', [songPath], { role: 'lead', volume: '0.7' });
    await run('lyrics', 'import', [lyricsPath]);
    await run('lyrics', 'line', ['2'], { start: '00:04.000', end: '7.5' });
    await run('lyrics', 'word', ['2', '1'], { start: '4.2', end: '4.8' });
    const project = await loadProject(projectPath);
    assert.equal(project.title, 'Studio CLI');
    assert.equal(project.durationSeconds, 8);
    assert.equal(project.stems[0].role, 'lead');
    assert.equal(project.stems[0].volume, 0.7);
    assert.equal(project.lyrics[0].text, 'First line');
    assert.deepEqual(project.lyrics[1].words[0], { text: 'Second ', startSeconds: 4.2, endSeconds: 4.8 });

    await run('stems', 'edit', [project.stems[0].id], { voice: 'Primary vocal' });
    await assert.rejects(saveProject(projectPath, project, { expectedRevision: projectRevision(project) }), /changed on disk/);
    await assert.rejects(projectCommand('lyrics', 'import', {
      positional: [lyricsPath], options: { project: projectPath },
    }, { expectedRevision: projectRevision(project) }), /changed on disk/);
    await run('stems', 'remove', ['1']);
    assert.deepEqual((await loadProject(projectPath)).stems, []);
    assert.equal(await readFile(songPath, 'utf8'), 'test audio fixture');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('lyric shift applies one bounded signed offset to the selected lines and their word timings', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tpv-studio-shift-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const project = join(directory, 'song.tpv.json');
  const initial = await saveProject(project, {
    schema: projectSchema, version: 1, title: 'Studio CLI', artist: 'TPV', durationSeconds: 7, stems: [],
    lyrics: [
      { id: 'first', text: 'First', startSeconds: 1, endSeconds: 2, words: [{ text: 'First', startSeconds: 1.1, endSeconds: 1.8 }] },
      { id: 'second', text: 'Second', startSeconds: 2, endSeconds: 3, words: [] },
      { id: 'third', text: 'Third', startSeconds: 5, endSeconds: 6, words: [] },
    ],
    wordTimingDrafts: { second: [{ startSeconds: 2.1 }] },
  }, { createOnly: true });
  const shift = (positional: string[], offset: string, expectedRevision?: string) => projectCommand('lyrics', 'shift', {
    positional, options: { project, 'offset-ms': offset },
  }, { expectedRevision });
  const moved = await shift(['first', '2', '2'], '-2000');
  assert.equal(moved.offsetMs, -1000);
  assert.equal(moved.shiftedLines, 2);
  assert.deepEqual(moved.project.lyrics.map(line => line.startSeconds), [0, 1, 5]);
  assert.deepEqual(moved.project.lyrics[0].words, [{ text: 'First', startSeconds: .1, endSeconds: .8 }]);
  assert.deepEqual(moved.project.wordTimingDrafts, { second: [{ startSeconds: 1.1 }] });
  const before = await readFile(project, 'utf8');
  await assert.rejects(shift([], '0.25'), /signed whole number/);
  await assert.rejects(shift(['nothing'], '500'), /No line matches/);
  await assert.rejects(shift(['all'], '250', projectRevision(initial)), /changed on disk/);
  assert.equal(await readFile(project, 'utf8'), before);
  const all = await shift([], '+5000');
  assert.equal(all.offsetMs, 1000);
  assert.equal(all.shiftedLines, 3);
  assert.deepEqual(all.project.lyrics.map(line => line.endSeconds), [2, 3, 7]);
  assert.equal((await shift(['all'], '1')).shiftedLines, 0);
});

test('lyric resize scales nested words and unfinished timings without touching other cues', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tpv-studio-resize-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const project = join(directory, 'song.json.psj');
  const initial = await saveProject(project, {
    schema: projectSchema, version: 1, title: 'Studio CLI', artist: 'TPV', durationSeconds: 14, stems: [],
    lyrics: [
      { id: 'timed', text: 'Syllable', timingText: 'Syl/la/ble', startSeconds: 2, endSeconds: 6, words: [
        { text: 'Syl', startSeconds: 2.5, endSeconds: 3.5 },
        { text: 'la', startSeconds: 3.5, endSeconds: 4.5 },
        { text: 'ble', startSeconds: 5, endSeconds: 6 },
      ] },
      { id: 'draft', text: 'Draft cue', startSeconds: 6, endSeconds: 8, words: [] },
    ],
    flaggedCueIds: ['timed'],
    wordTimingDrafts: { draft: [{ startSeconds: 6.25, endSeconds: 7 }, {}] },
  }, { createOnly: true });
  const resize = (line: string, bounds: { start?: string; end?: string }) => projectCommand('lyrics', 'resize', {
    positional: [line], options: { project, ...bounds },
  });
  const timed = (await resize('1', { start: '00:08', end: '12' })).project;
  assert.deepEqual(timed.lyrics[0].words, [
    { text: 'Syl', startSeconds: 8.5, endSeconds: 9.5 },
    { text: 'la', startSeconds: 9.5, endSeconds: 10.5 },
    { text: 'ble', startSeconds: 11, endSeconds: 12 },
  ]);
  assert.deepEqual(timed.lyrics[1], initial.lyrics[1]);
  assert.deepEqual(timed.flaggedCueIds, ['timed']);
  const result = (await resize('draft', { end: '30' })).project;
  assert.equal(result.lyrics[1].endSeconds, 14);
  assert.deepEqual(result.wordTimingDrafts, { draft: [{ startSeconds: 7, endSeconds: 10 }, {}] });
  assert.deepEqual(result.lyrics[0], timed.lyrics[0]);
  const before = await readFile(project, 'utf8');
  await assert.rejects(resize('draft', { start: '12', end: '8' }), /end must be after its start/);
  await assert.rejects(resize('draft', {}), { exitCode: 2 });
  assert.equal(await readFile(project, 'utf8'), before);
});

test('separated tracks share role detection between the editor and CLI and accept explicit provider roles', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tpv-studio-separation-roles-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = [join(directory, 'source_(Vocals)_UVR-Instrumental.wav'), join(directory, 'drums.wav'), join(directory, 'other.wav')];
  await Promise.all(files.map(file => writeFile(file, 'audio fixture')));
  const assigned = {
    [files[0]]: separatedStemRole(files[0], 'audio-separator'),
    [files[1]]: separatedStemRole(files[1], 'demucs'),
    [files[2]]: 'backing',
  };
  const mixed = await addProjectStems({ durationSeconds: 0, stems: [] }, files, { roles: assigned, durationSeconds: 3 });
  assert.deepEqual(mixed.stems.map(stem => stem.role), ['lead', 'instrumental', 'backing']);
  assert.equal(separatedStemRole('other.wav', 'demucs'), 'instrumental');
  assert.equal(separatedStemRole('Drums.wav', 'mvsep'), 'instrumental');
  assert.equal(separatedStemRole('source_(Bass)_htdemucs.wav', 'audio-separator'), 'instrumental');
  assert.equal(separatedStemRole('other.wav', 'audio-separator'), 'other');
  assert.equal(separatedStemRole('song_(Demo vocal)_(No Vocals)_(UVR Instrumental).flac'), 'instrumental');
  assert.equal(separatedStemRole('Backing Vocals.wav'), 'backing');
  assert.equal(await addProjectStems({ durationSeconds: 0, stems: [] }, files.slice(0, 1), { durationSeconds: 3 })
    .then(project => project.stems[0].role), 'other');
});
