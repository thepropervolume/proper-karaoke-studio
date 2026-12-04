/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSong } from '../src/cli/song-create.mjs';
import { loadProject } from '../src/domain/project-file.mjs';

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
      const downloaded = join(folder, 'source.wav');
      await copyFile(audio, downloaded);
      return downloaded;
    },
    separate: { adapter: 'audio-separator', run: async (source: string, outputDirectory: string) => {
      stages.push('separate');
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
});
