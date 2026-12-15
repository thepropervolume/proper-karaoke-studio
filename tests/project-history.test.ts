/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createProjectHistory } from '../src/domain/project-history';

test('project undo restores a whole action, including cue review flags and words', () => {
  const original = { timing: [1, 2, 3], words: [1.3, 2.9], review: new Set<string>() };
  const aligned = { timing: [0, 2.5, 4], words: [1.8, 3.6], review: new Set(['cue-2']) };
  const history = createProjectHistory(original);
  history.record(aligned);
  assert.equal(history.canUndo, true);
  assert.equal(history.canRedo, false);
  assert.equal(history.move(-1), true);
  assert.equal(history.current, original);
  assert.equal(history.canRedo, true);
  assert.equal(history.move(1), true);
  assert.equal(history.current, aligned);
  assert.equal(history.move(-1), true);
  history.record({ ...original, timing: [0, 1, 2] });
  assert.equal(history.canRedo, false);
});

test('a continuous edit is one history entry and returning to its initial value drops it', () => {
  const history = createProjectHistory('Untitled');
  history.beginGroup();
  history.record('N');
  history.record('New');
  history.record('Untitled');
  assert.equal(history.canUndo, false);
  history.record('New');
  history.record('New song');
  history.endGroup();
  history.record('Renamed');
  assert.equal(history.move(-1), true);
  assert.equal(history.current, 'New song');
  assert.equal(history.move(-1), true);
  assert.equal(history.current, 'Untitled');
  assert.equal(history.move(-1), false);
});

test('saving preserves project history and opening a different project clears it', () => {
  const history = createProjectHistory('first');
  history.beginGroup();
  history.record('second');
  history.replaceCurrent('second (saved)');
  history.record('third');
  assert.equal(history.move(-1), true);
  assert.equal(history.current, 'second (saved)');
  assert.equal(history.move(-1), true);
  assert.equal(history.current, 'first');
  history.reset('opened');
  assert.equal(history.current, 'opened');
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, false);
});
