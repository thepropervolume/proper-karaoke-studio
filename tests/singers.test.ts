import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { projectCommand } from '../src/cli/project-commands.mjs';
import { parseLyricsFile, toLyricsJson } from '../src/domain/lyrics-formats';
import { loadProject, projectSchema, validateProject } from '../src/domain/project-file.mjs';
import { activeSingerCount, getLyricSinger, getStudioSinger, normalizeSingers, singerSlots } from '../src/domain/singers';

const cue = { id: 'verse', text: 'Verse', startSeconds: 1, endSeconds: 2, words: [] };
const project = { schema: projectSchema, version: 1, title: 'Song', artist: 'Artist', durationSeconds: 5, stems: [], lyrics: [cue] };

test('legacy cues use Singer 1’s highlight and extra default colors remain distinct', () => {
  const legacy = validateProject({ ...project, lyricStyle: { highlightColor: '#0eb7ff' } }, 'song.tpv.json');
  assert.equal(legacy.singers, undefined);
  assert.equal(legacy.lyrics[0].singer, undefined);
  assert.equal(getLyricSinger(legacy.lyrics[0]), 1);
  assert.equal(activeSingerCount(legacy.lyrics, legacy.singers), 1);
  const singers = singerSlots.map(slot => getStudioSinger(slot, legacy.singers, legacy.lyricStyle.highlightColor));
  assert.deepEqual(singers[0], { name: 'Singer 1', color: '#0eb7ff' });
  assert.equal(new Set(singers.map(singer => singer.color)).size, 4);
});

test('project normalization preserves valid assignments and bounds the roster', () => {
  const singers = normalizeSingers([{ name: ' Solo ', color: '#FE0ACE' }, {}, null, {}, { name: 'Fifth', color: '#000000' }], '#123456');
  assert.equal(singers.length, 4);
  assert.deepEqual(singers[0], { name: 'Solo', color: '#fe0ace' });
  assert.equal(singers[2].name, 'Singer 3');
  const valid = validateProject({ ...project, singers, lyrics: [
    { ...cue, singer: 4 }, { ...cue, id: 'other', singer: 5 }, { ...cue, id: 'other-2', singer: '2' },
  ] }, 'song.tpv.json');
  assert.deepEqual(valid.lyrics.map(line => line.singer), [4, undefined, undefined]);
  assert.equal(activeSingerCount(valid.lyrics), 4);
  assert.equal(activeSingerCount([], valid.singers), 4);
  assert.deepEqual(valid.singers, singers);
});

test('lyric JSON carries singer assignments and roster through CLI import and project reload', async t => {
  const root = await mkdtemp(join(tmpdir(), 'karastudio-singers-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const projectPath = join(root, 'song.tpv.json');
  const lyricPath = join(root, 'lyrics.json');
  const singers = [{ name: 'Alex', color: '#d5167a' }, { name: 'Sam', color: '#335577' }];
  const json = toLyricsJson('Song', 'Artist', 5, [{ ...cue, singer: 2 }], singers);
  const imported = parseLyricsFile(lyricPath, json);
  assert.equal(imported.lines[0].singer, 2);
  assert.deepEqual(imported.singers, singers);
  await writeFile(lyricPath, json);
  const run = (group: string, action: string, positional: string[] = []) =>
    projectCommand(group, action, { positional, options: { project: projectPath } });
  await run('project', 'init');
  await run('lyrics', 'import', [lyricPath]);
  const reopened = await loadProject(projectPath);
  assert.equal(reopened.lyrics[0].singer, 2);
  assert.deepEqual(reopened.singers, singers);
});
