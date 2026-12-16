/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { projectCommand } from '../src/cli/project-commands.mjs';
import { projectSchema, saveProject } from '../src/domain/project-file.mjs';

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'karastudio-creative-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const project = join(directory, 'song.json.psj');
  await saveProject(project, { schema: projectSchema, version: 1, title: 'Song', artist: '', durationSeconds: 8, stems: [], lyrics: [
    { id: 'intro', text: 'Perfect day', startSeconds: 1, endSeconds: 3, words: [
      { text: 'Perfect ', startSeconds: 1, endSeconds: 2 }, { text: 'day', startSeconds: 2, endSeconds: 3 },
    ] },
    { id: 'middle', text: 'A beautiful day', startSeconds: 3, endSeconds: 5, words: [] },
    { id: 'ending', text: 'Next song', startSeconds: 7, endSeconds: 7, words: [] },
  ] }, { createOnly: true });
  const run = (group: string, action: string, positional: string[] = [], options: Record<string, string | boolean> = {}) =>
    projectCommand(group, action, { positional, options: { ...options, project } });
  return { directory, project, run };
}

test('CLI cue flags persist and follow both halves of a split', async t => {
  const { project, run } = await fixture(t);
  await run('lyrics', 'flag', ['intro', '3', '1']);
  await run('singers', 'count', ['2']);
  await run('singers', 'assign', ['2', 'intro']);
  const split = await run('lyrics', 'split', ['1'], { at: '00:01.800' });
  const [first, second] = split.project.lyrics;
  assert.equal(first.id, 'intro');
  assert.equal(first.endSeconds, 2);
  assert.equal(second.startSeconds, 2);
  assert.equal(first.text, 'Perfect');
  assert.equal(second.text, 'day');
  assert.deepEqual([first.singer, second.singer], [2, 2]);
  const { flaggedCues } = await run('lyrics', 'flags');
  assert.deepEqual(flaggedCues.map(cue => [cue.cue, cue.id]), [[1, 'intro'], [2, second.id], [4, 'ending']]);
  assert.deepEqual((await run('lyrics', 'show', [second.id])).flaggedCueIds, [second.id]);
  await run('lyrics', 'flag', ['all'], { clear: true });
  assert.deepEqual((await run('lyrics', 'flags')).flaggedCues, []);
  assert.equal(JSON.parse(await readFile(project, 'utf8')).flaggedCueIds, undefined);
});

test('CLI creates and completes word timing drafts and edits syllable dividers', async t => {
  const { run } = await fixture(t);
  const staged = await run('lyrics', 'split-words', ['middle', 'ending']);
  assert.equal(staged.project.lyrics[1].words.length, 3);
  assert.deepEqual(staged.project.wordTimingDrafts, { ending: [{}, {}] });
  await assert.rejects(run('lyrics', 'split', ['ending'], { at: '7.1' }), /draft word timings/);
  await run('lyrics', 'word', ['3', '1'], { start: '7.1' });
  assert.deepEqual((await run('lyrics', 'show', ['ending'])).wordTimingDrafts, { ending: [{ startSeconds: 7.1 }, {}] });
  await run('lyrics', 'word', ['3', '1'], { end: '7.5' });
  const completed = await run('lyrics', 'word', ['3', '2'], { start: '7.5', end: '8' });
  assert.deepEqual(completed.project.lyrics[2].words, [
    { text: 'Next ', startSeconds: 7.1, endSeconds: 7.5 }, { text: 'song', startSeconds: 7.5, endSeconds: 8 },
  ]);
  assert.equal(completed.project.wordTimingDrafts, undefined);
  const suggested = await run('lyrics', 'suggest-syllables', ['intro'], { language: 'en-US' });
  assert.equal(suggested.project.lyrics[0].timingText, 'Per/fect day');
  const moved = await run('lyrics', 'boundary', ['intro', '1'], { at: '1.65' });
  assert.equal(moved.project.lyrics[0].words[0].endSeconds, 1.65);
  assert.equal(moved.project.lyrics[0].words[1].startSeconds, 1.65);
  await assert.rejects(run('lyrics', 'boundary', ['intro', '2'], { at: '1.9' }), /within the same word/);
  await assert.rejects(run('lyrics', 'suggest-syllables', ['intro'], { language: 'fr' }), /available for English/);
});

test('CLI edits singers and backdrop looping with the same project data as the editor', async t => {
  const { directory, project, run } = await fixture(t);
  await run('singers', 'count', ['4']);
  await run('singers', 'edit', ['1'], { color: '007BFF' });
  await run('singers', 'edit', ['4'], { name: 'Harmony', color: '#d5167a', 'upcoming-color': '#da8fa780' });
  await run('singers', 'assign', ['4', '2', 'ending']);
  const { singers } = await run('singers', 'list');
  assert.deepEqual(singers[3], { slot: 4, name: 'Harmony', color: '#d5167a', upcomingColor: '#da8fa780', cues: 2 });
  const before = await readFile(project, 'utf8');
  await assert.rejects(run('singers', 'count', ['1']), /--reassign/);
  assert.equal(await readFile(project, 'utf8'), before);
  const solo = await run('singers', 'count', ['1'], { reassign: true });
  assert.ok(solo.project.lyrics.every(line => line.singer === undefined));
  assert.equal(solo.project.lyricStyle.singerColors[0].color, '#007bff');
  assert.equal(solo.project.singers, undefined);

  const background = join(directory, 'scene.png');
  await writeFile(background, 'image fixture');
  await run('project', 'backdrop', [background]);
  const once = await run('project', 'backdrop', [], { 'no-loop': true });
  assert.equal(once.project.backgroundPath, background);
  assert.equal(once.project.backgroundLoop, false);
  const looping = await run('project', 'backdrop', [], { loop: true });
  assert.equal(looping.project.backgroundPath, background);
  assert.equal(looping.project.backgroundLoop, true);
});
