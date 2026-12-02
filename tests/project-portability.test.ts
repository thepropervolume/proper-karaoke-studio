import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { loadProject, projectRevision, projectSchema, saveProject, validateProject } from '../src/domain/project-file.mjs';
import { portableProjectMedia } from '../src/domain/project-portability.mjs';
import fonts from '../src/main/lyric-fonts.cjs';

async function temporary(t: { after: (fn: () => Promise<void>) => void }) {
  const directory = await mkdtemp(join(tmpdir(), 'tpv-project-portability-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const project = { schema: projectSchema, version: 1, title: 'Song', artist: 'Artist', durationSeconds: 4, stems: [], lyrics: [] };
const sourceFont = resolve('public/lyric-fonts/LiberationSans-Bold.ttf');

test('all project media references within one Dropbox root serialize relative and survive relocation', async t => {
  const directory = await temporary(t);
  const share = join(directory, 'Dropbox');
  const song = join(share, 'Songs', 'Project');
  const common = join(share, 'Common');
  const manifest = join(song, 'Song.tpv.json');
  await mkdir(common, { recursive: true });
  await mkdir(join(song, '..assets'), { recursive: true });
  const stem = join(song, '..assets', 'lead.wav');
  const bg = join(common, 'stage.mp4');
  const missingClip = join(common, 'unavailable.mp4');
  const font = join(common, 'Lyric font.ttf');
  await writeFile(stem, 'stem');
  await writeFile(bg, 'background');
  await cp(sourceFont, font);
  const customFont = await fonts.describeLyricFont(font);
  const differentShare = join(directory, 'Different', 'Dropbox', 'ending.mp4');
  const runtime = validateProject({ ...project,
    stems: [{ id: 'lead', name: 'Lead', path: stem, role: 'lead', volume: 1, durationSeconds: 4, voice: '' }],
    importedCdg: join(song, 'lyrics.cdg'), backgroundPath: bg, lyricStyle: { font: 'custom', customFont },
    videoPresentation: { logo: { path: join(song, 'logo.png') }, openingAnimation: { path: missingClip },
      closingAnimation: { path: differentShare }, titleCard: { backgroundSource: 'custom', backgroundPath: bg,
        footerFont: 'custom', footerCustomFont: customFont } },
  }, manifest);
  const before = structuredClone(runtime);
  const disk = await portableProjectMedia(runtime, manifest);
  assert.deepEqual(runtime, before);
  assert.equal(disk.stems[0].path, '..assets/lead.wav');
  assert.equal(disk.importedCdg, 'lyrics.cdg');
  assert.equal(disk.backgroundPath, '../../Common/stage.mp4');
  assert.equal(disk.lyricStyle.customFont.path, '../../Common/Lyric font.ttf');
  assert.equal(disk.videoPresentation.logo.path, 'logo.png');
  assert.equal(disk.videoPresentation.openingAnimation.path, '../../Common/unavailable.mp4');
  assert.equal(disk.videoPresentation.closingAnimation.path, differentShare);
  assert.equal(disk.videoPresentation.titleCard.backgroundPath, '../../Common/stage.mp4');
  assert.equal(disk.videoPresentation.titleCard.footerCustomFont.path, '../../Common/Lyric font.ttf');
  await assert.rejects(readdir(manifest + '.assets'), { code: 'ENOENT' });

  await writeFile(manifest, JSON.stringify(disk));
  const relocatedShare = join(directory, 'Other computer', 'Dropbox');
  await cp(share, relocatedShare, { recursive: true });
  const reopened = await loadProject(join(relocatedShare, 'Songs', 'Project', 'Song.tpv.json'));
  assert.equal(await readFile(reopened.stems[0].path, 'utf8'), 'stem');
  assert.equal(reopened.backgroundPath, join(relocatedShare, 'Common', 'stage.mp4'));
  assert.equal(reopened.lyricStyle.customFont.path, join(relocatedShare, 'Common', 'Lyric font.ttf'));
  assert.deepEqual(await readFile(reopened.lyricStyle.customFont.path), await readFile(sourceFont));
});

test('external custom fonts are copied once by exact bytes without overwriting an existing asset', async t => {
  const directory = await temporary(t);
  const manifest = join(directory, 'Song.tpv.json');
  const customFont = await fonts.describeLyricFont(sourceFont);
  const original = await readFile(sourceFont);
  const hash = createHash('sha256').update(original).digest('hex');
  const fileName = hash + '.ttf';
  const references = `Song.tpv.json.assets/fonts/${fileName}`;
  const target = join(manifest + '.assets', 'fonts', fileName);
  const runtime = validateProject({ ...project, lyricStyle: { font: 'custom', customFont },
    videoPresentation: { titleCard: { footerFont: 'custom', footerCustomFont: customFont } },
  }, manifest);
  const [first, second] = await Promise.all([portableProjectMedia(runtime, manifest), portableProjectMedia(runtime, manifest)]);
  assert.deepEqual(first, second);
  assert.equal(first.lyricStyle.customFont.path, references);
  assert.equal(first.videoPresentation.titleCard.footerCustomFont.path, references);
  assert.deepEqual(await readdir(join(manifest + '.assets', 'fonts')), [fileName]);
  assert.deepEqual(await readFile(target), original);

  await writeFile(target, 'pre-existing contents');
  await assert.rejects(portableProjectMedia(runtime, manifest), /does not match its expected contents/);
  assert.equal(await readFile(target, 'utf8'), 'pre-existing contents');
});

test('a Dropbox folder alias and its target share the same portable paths', async t => {
  const directory = await temporary(t);
  const share = join(directory, 'Sync', 'Dropbox');
  const aliasParent = join(directory, 'Alias');
  const alias = join(aliasParent, 'Dropbox');
  await mkdir(join(share, 'Songs'), { recursive: true });
  await mkdir(aliasParent);
  await symlink(share, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const manifest = join(alias, 'Songs', 'Song.tpv.json');
  const backdrop = join(share, 'Common', 'unavailable.png');
  const runtime = validateProject({ ...project, backgroundPath: backdrop }, manifest);
  assert.equal((await portableProjectMedia(runtime, manifest)).backgroundPath, '../Common/unavailable.png');
});

test('missing fonts and foreign paths survive saving without creating an empty asset folder', async t => {
  const directory = await temporary(t);
  const manifest = join(directory, 'Project', 'Song.tpv.json');
  await mkdir(join(directory, 'Project'));
  const foreign = process.platform === 'win32' ? '/mnt/remote/song.wav' : 'D:\\Music\\song.wav';
  const missingFont = join(directory, 'missing.ttf');
  const invalidFont = join(directory, 'invalid.otf');
  await writeFile(invalidFont, 'invalid font data');
  const runtime = validateProject({ ...project,
    stems: [{ id: 'lead', name: 'Lead', path: foreign, role: 'lead', volume: 1, durationSeconds: 4, voice: '' }],
    lyricStyle: { font: 'custom', customFont: { path: missingFont, family: 'Test' } },
    videoPresentation: { titleCard: { footerFont: 'custom', footerCustomFont: { path: invalidFont, family: 'Test' } } },
  }, manifest);
  const disk = await portableProjectMedia(runtime, manifest);
  assert.equal(disk.stems[0].path, foreign);
  assert.equal(disk.lyricStyle.customFont.path, missingFont);
  assert.equal(disk.videoPresentation.titleCard.footerCustomFont.path, invalidFont);
  await assert.rejects(readdir(manifest + '.assets'), { code: 'ENOENT' });
});

test('project writes return usable local paths and compute revisions from the portable manifest', async t => {
  const directory = await temporary(t);
  const manifest = join(directory, 'Song.tpv.json');
  const customFont = await fonts.describeLyricFont(sourceFont);
  const original = await saveProject(manifest, project);
  await writeFile(manifest, (await readFile(manifest, 'utf8')) + '\n');
  const withFont = { ...original, lyricStyle: { font: 'custom', customFont } };
  await assert.rejects(saveProject(manifest, withFont, { expectedRevision: projectRevision(original) }), /changed on disk/);
  await assert.rejects(readdir(manifest + '.assets'), { code: 'ENOENT' });

  const saved = await saveProject(manifest, withFont);
  const contents = await readFile(manifest);
  const disk = JSON.parse(contents.toString('utf8'));
  assert.match(disk.lyricStyle.customFont.path, /^Song\.tpv\.json\.assets\/fonts\/[a-f0-9]{64}\.ttf$/);
  assert.equal(projectRevision(saved), createHash('sha256').update(contents).digest('hex'));
  assert.equal(saved.lyricStyle.customFont.path, join(directory, ...disk.lyricStyle.customFont.path.split('/')));
  assert.deepEqual(await loadProject(manifest), saved);
});
