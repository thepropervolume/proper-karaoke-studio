/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectCommand } from '../src/cli/project-commands.mjs';
import { loadProject, projectSchema, saveProject } from '../src/domain/project-file.mjs';
import { copyBlocks, moveBlocks, pasteBlocks, removeBlocks, uniqueBlocks } from '../src/domain/waveform-selection';
import type { LyricLine } from '../src/domain/project';

const first: LyricLine = {
  id: 'first', singer: 2, startSeconds: 1, endSeconds: 5, text: 'Around the bend', timingText: 'A/round the bend',
  words: [
    { text: 'A', startSeconds: 1.1, endSeconds: 1.2 },
    { text: 'round ', startSeconds: 1.2, endSeconds: 2.1 },
    { text: 'the ', startSeconds: 2.4, endSeconds: 3 },
    { text: 'bend', startSeconds: 4, endSeconds: 4.8 },
  ],
};
const second: LyricLine = { id: 'second', text: 'Next stop', startSeconds: 8, endSeconds: 11, words: [] };
const lines = [first, second];
const drafts = { second: [{ startSeconds: 8.5 }, { endSeconds: 10.5 }] };
const refs = [{ lineId: 'first', wordIndex: 0 }, { lineId: 'first', wordIndex: 1 }, { lineId: 'second' }];

test('mixed selection moves once by a shared bounded delta, preserving all unselected timing', () => {
  assert.deepEqual(uniqueBlocks([...refs, refs[0], { lineId: 'first' }]), [{ lineId: 'second' }, { lineId: 'first' }]);
  const moved = moveBlocks(lines, drafts, refs, 4.5, 11.25)!;
  assert.equal(moved.delta, .25);
  assert.equal(moved.lines[0].words[0].startSeconds, 1.35);
  assert.equal(moved.lines[0].words[1].endSeconds, 2.35);
  assert.equal(moved.lines[0].words[2].startSeconds, 2.4);
  assert.equal(moved.lines[0].text, first.text);
  assert.equal(moved.lines[0].timingText, first.timingText);
  assert.equal(moved.lines[1].endSeconds, 11.25);
  assert.deepEqual(moved.wordTimingDrafts.second, [{ startSeconds: 8.75 }, { endSeconds: 10.75 }]);
  const negative = moveBlocks(lines, drafts, refs, -5, 20)!;
  assert.equal(negative.delta, -1.1);
  assert.equal(negative.lines[0].words[0].startSeconds, 0);
  assert.equal(negative.lines[0].startSeconds, 0);
  assert.equal(negative.lines[1].startSeconds, 6.9);
  assert.equal(first.words[0].startSeconds, 1.1);
  assert.equal(moveBlocks(lines, drafts, [{ lineId: 'missing' }], 1, 30), null);
  assert.equal(moveBlocks(lines, drafts, [{ lineId: 'first', wordIndex: 12 }], 1, 30), null);
});

test('dragging a word group across siblings updates lyric order and the selected word indexes', () => {
  const moved = moveBlocks(lines, drafts, refs.slice(0, 2), 5, 20)!;
  assert.equal(moved.lines[0].text, 'the bend Around');
  assert.equal(moved.lines[0].timingText, 'the bend A/round');
  assert.equal(moved.lines[0].endSeconds, 7.1);
  assert.deepEqual(moved.selected.map(ref => ref.wordIndex), [2, 3]);
  assert.equal(moved.lines[1], second);
});

test('cut/paste creates new cue IDs and retains relative spacing, singer, syllables and drafts', () => {
  const clip = copyBlocks(lines, drafts, refs)!;
  assert.equal(clip.lines[0].text, 'Around');
  assert.equal(clip.lines[0].timingText, 'A/round');
  assert.equal(pasteBlocks(lines, drafts, clip, 16, 20), null);
  const cut = removeBlocks(lines, drafts, refs)!;
  assert.equal(cut.lines.length, 1);
  assert.equal(cut.lines[0].text, 'the bend');
  assert.equal(cut.lines[0].words[0].startSeconds, 2.4);
  assert.deepEqual(cut.wordTimingDrafts, {});
  const pasted = pasteBlocks(cut.lines, cut.wordTimingDrafts, clip, 12.345, 30)!;
  const [original, a, b] = pasted.lines;
  assert.equal(original.id, first.id);
  assert.notEqual(a.id, first.id);
  assert.notEqual(b.id, second.id);
  assert.equal(a.startSeconds, 12.345);
  assert.equal(a.words[0].startSeconds, 12.345);
  assert.equal(a.singer, 2);
  assert.equal(a.timingText, 'A/round');
  assert.equal(b.startSeconds, 19.245);
  assert.deepEqual(pasted.wordTimingDrafts[b.id], [{ startSeconds: 19.745 }, { endSeconds: 21.745 }]);
  assert.equal(pasteBlocks(lines, drafts, clip, 12.345, 30)!.lines.length, 4);
});

test('CLI find, regex replace, move, copy and signed song shift persist the same timed edits', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'studio-lyrics-selection-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const project = join(directory, 'sample.json.psj');
  await saveProject(project, { schema: projectSchema, version: 1, title: 'Test', artist: 'Studio', durationSeconds: 32,
    lyrics: lines, wordTimingDrafts: drafts, stems: [] }, { createOnly: true });
  const run = (action: string, positional: string[], options = {}) =>
    projectCommand('lyrics', action, { positional, options: { project, ...options } });
  const original = await readFile(project, 'utf8');
  const { matches } = await run('find', ['ROUND']);
  assert.equal(matches[0].word, 2);
  assert.equal(matches[0].startSeconds, 1.2);
  assert.equal((await run('find', ['ROUND'], { 'case-sensitive': true })).matches.length, 0);
  await assert.rejects(run('replace', ['[', 'test'], { regex: true }), /regular expression/i);
  await assert.rejects(run('move', ['1:88'], { 'offset-ms': '120' }), /timed word/);
  await assert.rejects(run('copy', ['1', '2'], { at: '30' }), /does not fit/);
  assert.equal(await readFile(project, 'utf8'), original);
  assert.equal((await run('replace', ['(b)end', '$1ridge'], { regex: true })).changedLines, 1);
  assert.equal((await run('move', ['1:1', 'first:2', '2'], { 'offset-ms': '+50' })).offsetMs, 50);
  await run('copy', ['1:1', '1:2', '2'], { at: '00:13.000' });
  await run('shift', [], { 'offset-ms': '-125' });
  const updated = await loadProject(project);
  assert.equal(updated.lyrics.length, 4);
  assert.equal(updated.lyrics[0].text, 'Around the bridge');
  assert.equal(updated.lyrics[0].words[0].startSeconds, 1.025);
  assert.equal(updated.lyrics[2].text, 'Around');
  assert.equal(updated.lyrics[2].startSeconds, 12.875);
  assert.equal(updated.lyrics[3].startSeconds, 19.775);
});
