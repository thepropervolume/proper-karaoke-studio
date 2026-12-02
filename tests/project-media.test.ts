/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadProject, projectRevision, projectSchema } from '../src/domain/project-file.mjs';
import { nativeProjectPath, projectMediaPath } from '../src/domain/project-media.mjs';

const originalShare = process.platform === 'win32' ? '/home/linux/Dropbox/' : 'Z:\\Users\\Windows\\Dropbox\\';
const foreignMedia = (relative: string) => originalShare + relative.replaceAll('/', process.platform === 'win32' ? '/' : '\\');

test('normalization preserves qualified foreign paths and uses the project folder for relative assets', () => {
  const folder = path.resolve('fixtures', 'Song');
  const foreign = foreignMedia('Common/stage.mp4');
  assert.equal(nativeProjectPath(foreign), false);
  assert.equal(projectMediaPath(foreign, folder), foreign);
  assert.equal(projectMediaPath('../Media/lead.wav', folder), path.resolve(folder, '../Media/lead.wav'));
});

test('opens a foreign Dropbox project with relocated media, exact managed fonts, and original missing references', async t => {
  const temp = await mkdtemp(path.join(tmpdir(), 'tpv-project-media-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const share = path.join(temp, 'Dropbox');
  const folder = path.join(share, 'Projects', 'My Song');
  const file = path.join(folder, 'My Song.tpv.json');
  const localStem = path.join(file + '.stems', 'lead.wav');
  const media = path.join(share, 'Common', 'stage.mp4');
  const wrongCache = path.join(temp, 'first-font-cache');
  const correctCache = path.join(temp, 'second-font-cache');
  await Promise.all([path.dirname(localStem), path.dirname(media), wrongCache, correctCache].map(directory => mkdir(directory, { recursive: true })));
  await writeFile(localStem, 'stem');
  await writeFile(media, 'backdrop');

  const font = path.resolve('public', 'lyric-fonts', 'LiberationSans-Bold.ttf');
  const hash = createHash('sha256').update(await readFile(font)).digest('hex');
  const exactName = hash + '.ttf';
  await copyFile(path.resolve('public', 'lyric-fonts', 'LiberationSerif-Bold.ttf'), path.join(wrongCache, exactName));
  await copyFile(font, path.join(correctCache, exactName));
  const missingFont = foreignMedia('Missing/' + 'c'.repeat(64) + '.otf');
  const missingLogo = foreignMedia('Common/Missing.png');
  const cue = { id: 'lyric', text: 'One', startSeconds: 1, endSeconds: 2, words: [{ text: 'One', startSeconds: 1, endSeconds: 2 }] };
  const contents = JSON.stringify({
    schema: projectSchema, version: 1, title: 'Test', artist: 'Artist', durationSeconds: 4,
    lyrics: [cue],
    stems: [{ id: 'lead', name: 'Lead', role: 'lead', voice: '', durationSeconds: 4, volume: .8,
      path: foreignMedia('Projects/My Song/My Song.tpv.json.stems/lead.wav') }],
    backgroundPath: foreignMedia('Common/stage.mp4'),
    lyricStyle: { font: 'custom', customFont: { path: foreignMedia('OldConfig/' + exactName), family: 'Liberation Sans' } },
    videoPresentation: {
      logo: { path: missingLogo },
      openingAnimation: { path: foreignMedia('Common/stage.mp4') },
      titleCard: { backgroundSource: 'custom', backgroundPath: foreignMedia('Common/stage.mp4'),
        footerFont: 'custom', footerCustomFont: { path: missingFont, family: 'A missing font' } },
    },
  });
  await writeFile(file, contents);
  const project = await loadProject(file, { fontRoots: [wrongCache, correctCache], dropboxRoots: [] });
  assert.equal(project.stems[0].path, localStem);
  assert.equal(project.stems[0].volume, .8);
  assert.equal(project.backgroundPath, media);
  assert.equal(project.videoPresentation.openingAnimation.path, media);
  assert.equal(project.videoPresentation.titleCard.backgroundPath, media);
  assert.equal(project.videoPresentation.logo.path, missingLogo);
  assert.equal(project.lyricStyle.customFont!.path, path.join(correctCache, exactName));
  assert.equal(project.videoPresentation.titleCard.footerCustomFont!.path, missingFont);
  assert.deepEqual(project.lyrics, [cue]);
  assert.equal(await readFile(file, 'utf8'), contents);
  assert.equal(projectRevision(project), createHash('sha256').update(contents).digest('hex'));
});
