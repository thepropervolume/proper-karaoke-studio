import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeVideoExportOptions, offsetExportLyrics, videoResolutions } from '../src/domain/video-export-options';

test('video export defaults to 4K High and validates 4K resolution, quality and signed offsets', () => {
  assert.deepEqual(normalizeVideoExportOptions(), { resolution: '4k', quality: 'high', lyricOffsetMs: 0 });
  assert.deepEqual(normalizeVideoExportOptions({ resolution: '4k', quality: 'high', lyricOffsetMs: -250 }),
    { resolution: '4k', quality: 'high', lyricOffsetMs: -250 });
  assert.equal(videoResolutions['4k'].width, 3840);
  assert.equal(videoResolutions['4k'].height, 2160);
  assert.throws(() => normalizeVideoExportOptions({ lyricOffsetMs: .5 }), /milliseconds/);
  assert.throws(() => normalizeVideoExportOptions({ lyricOffsetMs: -60_001 }), /milliseconds/);
});

test('export offsets shift lines and words together without editing the original project', () => {
  const line = { id: 'one', text: 'Hold on', startSeconds: .2, endSeconds: 1,
    words: [{ text: 'Hold ', startSeconds: .2, endSeconds: .5 }, { text: 'on', startSeconds: .5, endSeconds: 1 }] };
  const lines = [line];
  const [later] = offsetExportLyrics(lines, 250);
  assert.deepEqual([later.startSeconds, later.words[0].endSeconds, later.endSeconds], [.45, .75, 1.25]);
  const [earlier] = offsetExportLyrics(lines, -400);
  assert.deepEqual([earlier.startSeconds, earlier.words[0].endSeconds, earlier.endSeconds], [0, .1, .6]);
  assert.deepEqual(offsetExportLyrics(lines, -1100), []);
  assert.equal(lines[0].startSeconds, .2);
  assert.equal(lines[0].words[0].endSeconds, .5);
});

test('projects remember export settings and preset application only updates selected sections', async () => {
  const { validateProject, projectSchema } = await import('../src/domain/project-file.mjs');
  const { applyAppearanceBundle } = await import('../src/cli/project-visuals.mjs');
  const initial = validateProject({ schema: projectSchema, version: 1, title: '', artist: '', lyrics: [], stems: [], durationSeconds: 0 }, 'test.psj');
  assert.deepEqual(initial.videoExportOptions, normalizeVideoExportOptions());
  const edited = applyAppearanceBundle(initial, {
    videoQuality: { quality: 'standard' }, lyricOffset: { lyricOffsetMs: -320 },
    lyricSynchronization: { alignmentEngine: 'whisperx', alignmentLanguage: 'en', apiKey: 'never', ffmpegPath: 'never' },
  });
  const reopened = validateProject(JSON.parse(JSON.stringify(edited)), 'test.psj');
  assert.deepEqual(reopened.videoExportOptions, { resolution: '4k', quality: 'standard', lyricOffsetMs: -320 });
  assert.deepEqual(reopened.audioSettings, { lyricSynchronization: { alignmentEngine: 'whisperx', alignmentLanguage: 'en' } });
  assert.deepEqual(applyAppearanceBundle(reopened, { videoResolution: { resolution: '720p' } }).videoExportOptions,
    { resolution: '720p', quality: 'standard', lyricOffsetMs: -320 });
  assert.throws(() => validateProject({ ...initial, videoExportOptions: { lyricOffsetMs: 999999 } }, 'test.psj'));
});
