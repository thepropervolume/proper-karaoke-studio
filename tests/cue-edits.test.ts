/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { projectCommand } from '../src/cli/project-commands.mjs';
import { mergeAdjacentCues, removeLyricCue, selectCueSpan } from '../src/domain/cue-edits';
import { lyricTimingInput } from '../src/domain/lyric-timing-text';
import { projectSchema, saveProject } from '../src/domain/project-file.mjs';
import type { LyricLine } from '../src/domain/project';

const first: LyricLine = { id: 'first', text: 'Perfect', timingText: 'Per/fect', startSeconds: 1, endSeconds: 2, singer: 2, words: [
  { text: 'Per', startSeconds: 1.1, endSeconds: 1.5 }, { text: 'fect', startSeconds: 1.5, endSeconds: 1.95 },
] };
const second: LyricLine = { id: 'second', text: 'day/night', startSeconds: 3, endSeconds: 4, singer: 3, words: [
  { text: 'day/night', startSeconds: 3.1, endSeconds: 3.8 },
] };
const third: LyricLine = { id: 'third', text: 'Keep this', startSeconds: 5, endSeconds: 6, words: [] };

test('merging adjacent cues retains syllables, literal slashes, the time gap, and the earlier singer', () => {
  const source = [first, second, third];
  const result = mergeAdjacentCues(source, {}, 0);
  assert(result);
  assert.deepEqual(result.lines.map(line => line.id), ['first', 'third']);
  assert.equal(result.lines[1], third);
  assert.equal(result.removed, second);
  assert.equal(result.line.text, 'Perfect day/night');
  assert.equal(lyricTimingInput(result.line), 'Per/fect day\\/night');
  assert.deepEqual([result.line.singer, result.line.startSeconds, result.line.endSeconds], [2, 1, 4]);
  assert.deepEqual(result.line.words, [first.words[0], { ...first.words[1], text: 'fect ' }, second.words[0]]);
  assert.deepEqual(result.wordTimingDrafts, {});
  assert.equal(mergeAdjacentCues(source, {}, -1), null);
  assert.equal(mergeAdjacentCues(source, {}, 2), null);
});

test('merging incomplete timings keeps entered boundaries and leaves the other fields blank', () => {
  const unfinished = { ...second, text: 'Twin sun', words: [] };
  const drafts = { second: [{ startSeconds: 3.14 }, {}], third: [{}, {}] };
  const result = mergeAdjacentCues([first, unfinished, third], drafts, 0);
  assert(result);
  assert.deepEqual(result.line.words, []);
  assert.deepEqual(result.wordTimingDrafts, { first: [
    { startSeconds: 1.1, endSeconds: 1.5 }, { startSeconds: 1.5, endSeconds: 1.95 },
    { startSeconds: 3.14, endSeconds: undefined }, { startSeconds: undefined, endSeconds: undefined },
  ], third: drafts.third });
  assert.equal(lyricTimingInput(result.line), 'Per/fect Twin sun');
  const bothUntimed = mergeAdjacentCues([unfinished, third], {}, 0);
  assert.equal(bothUntimed?.line.text, 'Twin sun Keep this');
  assert.deepEqual(bothUntimed?.wordTimingDrafts, {});
});

test('deleting a cue removes only its timing draft and chooses the nearest surviving cue', () => {
  const lines = [first, second, third];
  const drafts = { second: [{}], third: [{}, {}] };
  assert.deepEqual(removeLyricCue(lines, drafts, 'second'), { lines: [first, third], wordTimingDrafts: { third: drafts.third }, selectedId: 'third' });
  assert.equal(removeLyricCue(lines, drafts, 'third')?.selectedId, 'second');
  assert.equal(removeLyricCue([first], {}, 'first')?.selectedId, undefined);
  assert.equal(removeLyricCue(lines, drafts, 'absent'), null);
});

test('extending a cue range works in either direction and can shrink without losing the earlier selection', () => {
  const fourth = { ...third, id: 'fourth' };
  const lines = [first, second, third, fourth];
  const base = new Set(['first']);
  assert.deepEqual([...selectCueSpan(lines, base, 3, 1)], ['first', 'second', 'third', 'fourth']);
  assert.deepEqual([...selectCueSpan(lines, base, 3, 2)], ['first', 'third', 'fourth']);
  assert.deepEqual([...base], ['first']);
});

test('CLI merges with either neighbor, follows review flags, and deletes or dismisses cues', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'karastudio-cue-edits-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const project = join(directory, 'sample.json.psj');
  await saveProject(project, { schema: projectSchema, version: 1, title: 'Song', artist: '', durationSeconds: 8, stems: [],
    lyrics: [first, second, third], flaggedCueIds: ['second', 'third'], wordTimingDrafts: { third: [{}, {}] } });
  const run = (action: string, positional: string[] = [], options = {}) => projectCommand('lyrics', action, { positional, options: { project, ...options } });
  await assert.rejects(run('merge', ['first', 'previous']), /no previous neighbor/);
  await assert.rejects(run('merge', ['third', 'next']), /no next neighbor/);
  const merged = await run('merge', ['second', 'previous']);
  assert.deepEqual(merged.project.flaggedCueIds, ['first', 'third']);
  assert.equal(merged.project.lyrics[0].words.length, 3);
  const deleted = await run('delete', ['third']);
  assert.deepEqual(deleted.project.flaggedCueIds, ['first']);
  assert.equal(deleted.project.wordTimingDrafts, undefined);
  const dismissed = await run('flag', ['all'], { clear: true });
  assert.equal(dismissed.project.flaggedCueIds, undefined);
  assert.deepEqual((await run('flags')).flaggedCues, []);
});
