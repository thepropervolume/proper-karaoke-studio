/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { mediaMetadata, metadataFromOptions, songMetadata } from '../src/domain/song-metadata';
import { parseLyricsFile, toLyricsJson, toLrc, toTitleAss } from '../src/domain/lyrics-formats';
import { normalizeVideoPresentation } from '../src/domain/video-presentation';
import { validateProject, projectSchema } from '../src/domain/project-file.mjs';
import { recordActivity, readActivity, shouldNotify } from '../src/main/activity.cjs';
import { listen, request } from '../src/main/app-control.cjs';

const tags = { bpm: 104.5, key: 'F# minor', djCode: 'AB-01', trackNumber: '007', studio: 'North [01]' };
const lines = [{ id: 'a', text: 'Test', startSeconds: 1, endSeconds: 2, words: [] }];

test('production fields and an unbuilt draft round trip separately from timed cues', () => {
  const project = validateProject({ schema: projectSchema, version: 1, ...tags, title: 'Song', artist: 'Artist',
    durationSeconds: 4, lyrics: lines, lyricsDraft: 'in progress\nsecond line', stems: [] }, 'test.json.psj');
  const reopened = validateProject(JSON.parse(JSON.stringify(project)), 'test.json.psj');
  assert.deepEqual(songMetadata(reopened), tags);
  assert.equal(reopened.lyricsDraft, 'in progress\nsecond line');
  assert.equal(reopened.lyrics[0].text, 'Test');
  assert.deepEqual(songMetadata(parseLyricsFile('test.lrc', toLrc('Song', 'Artist', lines, tags))), tags);
  assert.deepEqual(songMetadata(parseLyricsFile('test.json', toLyricsJson('Song', 'Artist', 4, lines, undefined, tags))), tags);
});

test('production options validate values, support clearing and only expose public tags', () => {
  assert.throws(() => metadataFromOptions({ bpm: '0' }), { exitCode: 2 });
  assert.throws(() => songMetadata({ key: 'C\n[ti:other]' }));
  assert.equal(metadataFromOptions({ 'track-number': '002', studio: '' }, tags).studio, undefined);
  assert.equal(metadataFromOptions({ 'track-number': '002' }, tags).trackNumber, '002');
  assert.ok(mediaMetadata(tags, 'mp3').includes('TBPM=104.5'));
  assert.ok(mediaMetadata(tags, 'mp4').includes('track=007'));
  assert.ok(mediaMetadata(tags, 'mp4').includes('dj_code=AB-01'));
  const card = normalizeVideoPresentation().titleCard;
  assert.doesNotMatch(toTitleAss('Song', 'Artist', card, undefined, undefined, tags), /104\.5 BPM/);
  const ass = toTitleAss('Song', 'Artist', { ...card, showTempoKey: true }, undefined, undefined, tags);
  assert.match(ass, /104\.5 BPM/);
  assert.match(ass, /F# minor/);
  assert.doesNotMatch(ass, /AB-01/);
});

test('activity entries omit private payloads and respect notification settings', async t => {
  const profile = await mkdtemp(join(tmpdir(), 'studio-log-'));
  t.after(() => rm(profile, { recursive: true, force: true }));
  recordActivity(profile, 'Desktop', 'Save project', 'success');
  recordActivity(profile, 'CLI', 'https://private.invalid/?key=abc', 'error');
  recordActivity(profile, 'CLI', 'Export MP4', 'error');
  assert.deepEqual(readActivity(profile).map(row => row.operation), ['Save project', 'Export MP4']);
  assert.equal(readActivity(profile, 1)[0].level, 'error');
  assert.equal(shouldNotify('errors', 'success'), false);
  assert.equal(shouldNotify('errors', 'error'), true);
  assert.equal(shouldNotify('off', 'error'), false);
  assert.equal(shouldNotify('all', 'success'), true);
});

test('desktop control is scoped to the profile and passes through the busy guard', async t => {
  const profile = await mkdtemp(join(tmpdir(), 'studio-ipc-'));
  t.after(() => rm(profile, { recursive: true, force: true }));
  let busy = true;
  const close = listen(profile, action => ({ status: action === 'logs' ? 'opened' : busy ? 'busy' : 'accepted' }));
  try {
    for (let i = 0; i < 100 && await request(profile, 'logs') !== 'opened'; i++) await wait(15);
    assert.equal(await request(profile, 'quit'), 'busy');
    assert.equal(await request(profile, 'force'), 'unavailable');
    assert.equal(await request(join(profile, 'other'), 'quit'), 'unavailable');
    busy = false;
    assert.equal(await request(profile, 'quit'), 'accepted');
  } finally { close(); }
  assert.equal(await request(profile, 'quit'), 'unavailable');
});
