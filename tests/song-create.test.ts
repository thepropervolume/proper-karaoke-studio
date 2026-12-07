/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSong } from '../src/cli/song-create.mjs';
import { readSongBranding } from '../src/cli/song-branding.mjs';
import { exportSongPackage } from '../src/cli/song-package.mjs';
import { applyProjectVisuals } from '../src/cli/project-visuals.mjs';
import { loadProject } from '../src/domain/project-file.mjs';
import { newLyricLines } from '../src/domain/project.ts';

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;

test('song creation aligns on the lead, retains the stems, and saves an exportable karaoke mix', { skip: !hasFfmpeg }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'tpv-create-song-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const audio = join(root, 'input.wav'), lyricFile = join(root, 'lyrics.txt');
  const madeAudio = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=3', audio], { windowsHide: true });
  assert.equal(madeAudio.status, 0, madeAudio.stderr?.toString());
  await writeFile(lyricFile, 'Sing here\nSing again');
  const directory = join(root, 'first job');
  const stages: string[] = [];
  const request = { directory, title: 'Our Title', artist: 'Our Artist', lyricFile, timing: 'align', alignSource: 'lead',
    ffmpegPath: 'ffmpeg', backingVolume: .25, videoOptions: { resolution: '720p' }, backgroundLoop: true };
  const dependencies = {
    acquire: async (folder: string) => {
      stages.push('acquire');
      const downloaded = join(folder, 'Our Artist - Our Title.wav');
      await copyFile(audio, downloaded);
      return downloaded;
    },
    separate: { adapter: 'audio-separator', run: async (source: string, outputDirectory: string) => {
      stages.push('separate');
      assert.ok(source.endsWith('Our Artist - Our Title.wav') || source === audio);
      const files = ['Instrumental.wav', 'Lead.wav', 'Backing.wav', 'Notes.wav'].map(file => join(outputDirectory, file));
      for (const file of files) await copyFile(source, file);
      return { files, outputDirectory };
    } },
    align: { language: 'en', run: async (input: { audioPath: string; language: string; lyrics: string[] }) => {
      stages.push('align');
      assert.equal(input.audioPath, join(directory, 'stems', 'Lead.wav'));
      assert.deepEqual(input.lyrics, ['Sing here', 'Sing again']);
      return { words: ['Sing', 'here', 'Sing', 'again'].map((word, index) => ({ word, start: .3 + index * .5, end: .6 + index * .5 })),
        reviewLineIndexes: [1] };
    } },
    styleProject: (project: object) => ({ ...project, lyricStyle: { highlightColor: '#0077ff' } }),
    render: async (_project: object, _options: object, _ffmpeg: string, file: string, overwrite: boolean) => {
      stages.push('render');
      assert.equal(overwrite, false);
      const project = await loadProject(join(directory, 'song.json.psj'));
      assert.deepEqual(project.stems.map(stem => [stem.role, stem.volume]), [
        ['instrumental', 1], ['lead', 0], ['backing', .25], ['other', 0],
      ]);
      assert.equal(project.lyrics[0].startSeconds, .3);
      assert.deepEqual(project.flaggedCueIds, [project.lyrics[1].id]);
      assert.equal(project.title, 'Our Title');
      assert.equal(project.lyricStyle.highlightColor, '#0077ff');
      await writeFile(file, 'fixture export');
    },
  };
  const result = await createSong(request, dependencies);
  assert.deepEqual(stages, ['acquire', 'separate', 'align', 'render']);
  assert.deepEqual(result.alignment?.reviewLines, [2]);
  await Promise.all([result.video, result.project, result.audio, ...result.stems.map(stem => stem.path)].map(file => access(file)));
  await assert.rejects(createSong(request, dependencies), /already exists/);
  assert.equal(stages.length, 4);

  const failed = join(root, 'render failed');
  await assert.rejects(createSong({ ...request, audio, directory: failed, alignSource: 'original' }, {
    ...dependencies, align: { ...dependencies.align, run: async ({ audioPath }: { audioPath: string }) => {
      assert.equal(audioPath, audio);
      return { words: ['Sing', 'here', 'Sing', 'again'].map((word, index) => ({ word, start: .3 + index * .5, end: .6 + index * .5 })) };
    } },
    render: async () => { throw new Error('Encoder failed'); },
  }), /Encoder failed.*project is saved/);
  await access(join(failed, 'song.json.psj'));
  await assert.rejects(access(join(failed, 'karaoke.mp4')), { code: 'ENOENT' });

  const failedSync = join(root, 'alignment failed');
  await assert.rejects(createSong({ ...request, audio, directory: failedSync }, {
    ...dependencies, align: { ...dependencies.align, run: async () => { throw new Error('Sync failed'); } },
  }), /Sync failed.*project is saved.*lyrics align/);
  assert.equal((await loadProject(join(failedSync, 'song.json.psj'))).stems.length, 4);

  const failedLookup = join(root, 'lookup failed');
  await assert.rejects(createSong({ ...request, lyricFile: undefined, directory: failedLookup }, {
    ...dependencies, getLyrics: async () => { throw new Error('Lookup unavailable'); },
  }), /Lookup unavailable.*project is saved/);
  const recovered = await loadProject(join(failedLookup, 'song.json.psj'));
  assert.equal(recovered.stems[0].path, join(failedLookup, 'Our Artist - Our Title.wav'));
  assert.equal(recovered.stems[0].name, 'Original Recording');
  assert.equal(recovered.lyrics.length, 0);
});

test('a branded song job assembles a review package and can rerender it from the saved project', { skip: !hasFfmpeg, timeout: 60_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'tpv-review-package-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const audio = join(root, 'input.wav');
  const madeAudio = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=5', audio], { windowsHide: true });
  assert.equal(madeAudio.status, 0, madeAudio.stderr?.toString());
  const brandFile = join(root, 'tpv.json');
  await writeFile(brandFile, JSON.stringify({ style: 'lyric style.json', presentation: 'title.json' }));
  await writeFile(join(root, 'lyric style.json'), JSON.stringify({ highlightColor: '#601ce9' }));
  await writeFile(join(root, 'title.json'), JSON.stringify({ titleCard: { enabled: true, placement: 'opening', duration: 1.5 } }));
  const branding = await readSongBranding(brandFile);
  const directory = join(root, 'Karaoke Session');
  const videoOptions = { resolution: '720p', lyricOffsetMs: -250 };
  const result = await createSong({ directory, title: 'Fixture Song', artist: 'Test Artist', audio, timing: 'align',
    alignSource: 'lead', backingVolume: .5, videoOptions, ffmpegPath: 'ffmpeg' }, {
    acquire: async () => { throw new Error('Unexpected audio download'); },
    getLyrics: async ({ directory: destination }) => {
      assert.equal(destination, directory);
      return { lines: newLyricLines('One line\nAnother line', 0), acquisition: { mode: 'fetched' } };
    },
    separate: { adapter: 'audio-separator', run: async (source: string, outputDirectory: string) => {
      const files = ['Instrumental.wav', 'Backing Vocals.wav', 'Lead Vocals.wav'].map(file => join(outputDirectory, file));
      for (const file of files) await copyFile(source, file);
      return { files, outputDirectory };
    } },
    align: { language: 'en', smart: async ({ audioPath }: { audioPath: string }, _lines: unknown, isolatedVocal: boolean) => {
      assert.equal(audioPath, join(directory, 'stems', 'Lead Vocals.wav'));
      assert.equal(isolatedVocal, true);
      return { words: ['One', 'line', 'Another', 'line'].map((word, index) => ({ word, start: 3 + index * .4, end: 3.3 + index * .4 })),
        repairedLineCount: 1, reviewLineIndexes: [1] };
    } },
    styleProject: (project: object) => applyProjectVisuals(project, { styleFile: branding.style, presentationFile: branding.presentation }),
    renderPackage: exportSongPackage,
  });
  const manifest = JSON.parse(await readFile(result.manifest, 'utf8'));
  assert.equal(manifest.status, 'needs-review');
  assert.equal(manifest.backingStemsInMix, 1);
  assert.equal(manifest.wordTimedCues, 2);
  assert.equal(manifest.reviewCues[0].number, 2);
  assert.equal(manifest.timing.lyricOffsetMs, -250);
  assert.match(await readFile(result.lyrics, 'utf8'), /<00:02\.75>/);
  await Promise.all(Object.values(manifest.outputs).map(file => access(join(directory, 'review', file as string))));
  const project = await loadProject(result.project);
  assert.equal(project.lyrics[0].startSeconds, 3);
  assert.equal(project.lyricStyle.highlightColor, '#601ce9');
  const retry = await exportSongPackage({ project, directory: join(directory, 'second review'), ffmpegPath: 'ffmpeg', videoOptions });
  assert.equal(retry.status, 'needs-review');
  assert.notEqual(retry.video, result.video);
  await assert.rejects(exportSongPackage({ project, directory: join(directory, 'review'), ffmpegPath: 'ffmpeg', videoOptions }), /already exists/);
});
