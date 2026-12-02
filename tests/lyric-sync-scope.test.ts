import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseAlignmentStem, isIsolatedAlignmentStem } from '../src/domain/alignment-source';
import { contiguousCueSelection, cueFromPlayhead } from '../src/domain/lyric-sync-scope';
import type { LyricLine } from '../src/domain/project';

test('AI Sync prefers an isolated lead and preserves the explicit source', () => {
  const original = { id: 'mix', name: 'Original Mix', path: '/songs/song.wav', role: 'lead' as const };
  const vocals = { id: 'vocals', path: '/models/separated/vocals.wav', role: 'other' as const };
  const lead = { id: 'lead', path: '/songs/song_(Lead Vocals)_model.wav', role: 'lead' as const };
  const backing = { id: 'back', name: 'Vocals', role: 'backing' as const };
  const instrumental = { id: 'instrumental', role: 'instrumental' as const };
  const stems = [original, backing, vocals, lead, instrumental];
  assert.equal(chooseAlignmentStem(stems), lead);
  assert.equal(chooseAlignmentStem(stems, original.id), original);
  assert.equal(chooseAlignmentStem(stems, 'missing'), lead);
  assert.equal(chooseAlignmentStem([original, vocals]), vocals);
  assert.equal(chooseAlignmentStem([instrumental, backing, { ...original, role: 'other' }])?.id, original.id);
  assert.equal(isIsolatedAlignmentStem(original), false);
  assert.equal(isIsolatedAlignmentStem(backing), false);
  assert.equal(isIsolatedAlignmentStem({ ...lead, path: '/song.tpv.json.stems/take1/Track A.wav' }), true);
});

const cues: LyricLine[] = [1, 5, 9, 15].map((startSeconds, index) => ({
  id: 'cue-' + index, text: 'Cue ' + (index + 1), startSeconds, endSeconds: startSeconds + 2, words: [],
}));

test('section sync selects a single cue or a contiguous cue range', () => {
  const scope = (ids: string[], focused = 0) => contiguousCueSelection(cues, new Set(ids), focused);
  assert.deepEqual(scope([], 2), { startIndex: 2, endIndex: 2 });
  assert.deepEqual(scope(['cue-2', 'cue-1']), { startIndex: 1, endIndex: 2 });
  assert.deepEqual(scope(['cue-2', 'removed']), { startIndex: 2, endIndex: 2 });
  assert.equal(scope(['cue-0', 'cue-2']), null);
  assert.equal(scope([], -1), null);
});

test('playhead sync includes the current cue or starts at the next cue in a break', () => {
  assert.equal(cueFromPlayhead(cues, 0), 0);
  assert.equal(cueFromPlayhead(cues, 1), 0);
  assert.equal(cueFromPlayhead(cues, 5.75), 1);
  assert.equal(cueFromPlayhead(cues, 7), 2);
  assert.equal(cueFromPlayhead(cues, 17), -1);
});
