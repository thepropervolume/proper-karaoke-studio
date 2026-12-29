/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { insertLyricCue } from '../src/domain/insert-lyric-cue';
import type { LyricLine } from '../src/domain/project';
import { loadProject, projectSchema, saveProject } from '../src/domain/project-file.mjs';

const first: LyricLine = { id: 'first', text: 'The sky', singer: 2, startSeconds: 2, endSeconds: 4, words: [] };
const last: LyricLine = { id: 'last', text: 'The night', startSeconds: 9, endSeconds: 10, words: [] };
const bounds = ({ startSeconds, endSeconds }: Pick<LyricLine, 'startSeconds' | 'endSeconds'>) => [startSeconds, endSeconds];

test('inserts before or after a cue using the available gap nearest the selected cue', () => {
  const before = insertLyricCue([first, last], 'last', 'before', 'new');
  const after = insertLyricCue([first, last], 'first', 'after', 'new');
  assert.ok(before);
  assert.ok(after);
  assert.deepEqual(before.lines, [first, before.line, last]);
  assert.deepEqual(after.lines, [first, after.line, last]);
  assert.deepEqual(bounds(before.line), [6, 9]);
  assert.deepEqual(bounds(after.line), [4, 7]);
  assert.equal(after.line.singer, 2);
  assert.equal(after.line.text, '');
  assert.deepEqual(after.line.words, []);
  assert.equal(after.lines[0], first);
  assert.equal(after.lines[2], last);
});

test('respects preceding overlaps and uses a zero span when no space is available', () => {
  const long = { ...first, endSeconds: 10 };
  const anchor = { ...first, id: 'overlap', startSeconds: 3 };
  const before = insertLyricCue([long, anchor, last], 'last', 'before', 'new');
  const after = insertLyricCue([long, anchor, last], 'overlap', 'after', 'new');
  assert.ok(before);
  assert.ok(after);
  assert.deepEqual(bounds(before.line), [9, 9]);
  assert.deepEqual(bounds(after.line), [9, 9]);
  assert.deepEqual(after.lines, [long, anchor, after.line, last]);
});

test('keeps new timings within short gaps at the start and end of a recording', () => {
  assert.deepEqual(bounds(insertLyricCue([first, last], 'first', 'before', 'new', 12)!.line), [0, 2]);
  assert.deepEqual(bounds(insertLyricCue([first, last], 'last', 'after', 'new', 12)!.line), [10, 12]);
  assert.deepEqual(bounds(insertLyricCue([first, last], 'last', 'after', 'new', 10)!.line), [10, 10]);
  assert.deepEqual(bounds(insertLyricCue([first, last], 'last', 'after', 'new')!.line), [10, 13]);
  assert.equal(insertLyricCue([first, last], 'missing', 'before', 'new'), null);
  assert.equal(insertLyricCue([first, last], 'last', 'after', 'first'), null);
});

test('a blank, zero-length cue survives saving and reopening a project', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'karastudio-insert-cue-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'Test.json.psj');
  const result = insertLyricCue([first, last], 'last', 'after', 'new', 10);
  assert.ok(result);
  await saveProject(path, {
    schema: projectSchema, version: 1, title: 'Test', artist: '', durationSeconds: 10, stems: [], lyrics: result.lines,
  });
  assert.deepEqual((await loadProject(path)).lyrics, result.lines);
});
