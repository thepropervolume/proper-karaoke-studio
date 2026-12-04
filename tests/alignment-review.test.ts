import assert from 'node:assert/strict';
import test from 'node:test';
import { alignmentReviewCues, pruneAlignmentReview, reviewAuditionSpan, updateAlignmentReview } from '../src/domain/alignment-review';
import { validateProject } from '../src/domain/project-file.mjs';
import type { LyricLine } from '../src/domain/project';

const cue = (id: string, startSeconds = 1): LyricLine => ({
  id, startSeconds, endSeconds: startSeconds + 1, words: [], text: 'A line to sing',
});

test('one-cue AI Sync refreshes its own flag and preserves other cues for review', () => {
  const first = cue('first'), middle = cue('middle', 4), last = cue('last', 7);
  const wholeSong = updateAlignmentReview(new Map(), [first, middle, last], [1, 2]);
  const retimed = cue('middle', 4.25);
  const scoped = updateAlignmentReview(wholeSong, [retimed], []);
  assert.deepEqual(alignmentReviewCues([first, retimed, last], scoped).map(item => item.index), [2]);
  const stillSuspect = updateAlignmentReview(scoped, [retimed], [0]);
  assert.deepEqual(alignmentReviewCues([first, retimed, last], stillSuspect).map(item => item.index), [1, 2]);
});

test('editing a flagged cue or replacing a project hides stale timing flags', () => {
  const first = cue('first'), second = cue('second', 4);
  const review = updateAlignmentReview(new Map(), [first, second], [0, 1]);
  const edited = [first, { ...second, startSeconds: 4.2 }];
  assert.deepEqual(alignmentReviewCues(edited, review).map(item => item.line.id), ['first']);
  assert.deepEqual([...pruneAlignmentReview(edited, review).keys()], ['first']);
  assert.equal(pruneAlignmentReview([cue('first'), cue('second')], review).size, 0);
});

test('cue audition includes the surrounding audio and respects recording bounds', () => {
  assert.deepEqual(reviewAuditionSpan({ startSeconds: 5, endSeconds: 6 }, 30), { start: 4.2, end: 6.8 });
  assert.deepEqual(reviewAuditionSpan({ startSeconds: 0, endSeconds: .2 }, .4), { start: 0, end: .4 });
  assert.deepEqual(reviewAuditionSpan({ startSeconds: 5, endSeconds: 24 }, 30), { start: 4.2, end: 16.2 });
});

test('projects retain manual cue flags in cue-sheet order and omit invalid IDs', () => {
  const project = { schema: 'com.thepropervolume.karaoke-studio', version: 1, title: 'Song', artist: '',
    durationSeconds: 10, stems: [], lyrics: [cue('first'), cue('second', 4), { ...cue('empty', 7), text: '' }],
    flaggedCueIds: ['second', 'missing', 'empty', 'second', 'first', false] };
  const normalized = validateProject(project, 'song.json.psj');
  assert.deepEqual(normalized.flaggedCueIds, ['first', 'second']);
  const reopened = validateProject(JSON.parse(JSON.stringify(normalized)), 'song.json.psj');
  assert.deepEqual(reopened.flaggedCueIds, ['first', 'second']);
  assert.equal(validateProject({ ...project, flaggedCueIds: ['missing'] }, 'song.json.psj').flaggedCueIds, undefined);
});
