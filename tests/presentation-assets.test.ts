import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { toPortableKitProject, type StudioProject } from '../src/domain/project';
import { normalizeVideoPresentation } from '../src/domain/video-presentation';
import appearance from '../src/main/appearance-presets.cjs';
import fonts from '../src/main/lyric-fonts.cjs';
import kit from '../src/main/kit-import.cjs';
import operations from '../src/main/studio-operations.cjs';

test('title backgrounds and footer fonts travel with a TPV kit and are restored to local paths', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'kara-title-assets-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const backdrop = join(folder, 'title.png');
  const pixels = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXFYAAAAASUVORK5CYII=', 'base64');
  await writeFile(backdrop, pixels);
  const sourceFont = resolve('public/lyric-fonts/LiberationSerif-Bold.ttf');
  const font = await fonts.describeLyricFont(sourceFont);
  const videoPresentation = normalizeVideoPresentation({ titleCard: {
    enabled: true, backgroundSource: 'custom', backgroundPath: backdrop, backgroundOpacity: .4,
    footer: 'Produced by The Proper Volume', footerFont: 'custom', footerCustomFont: font,
  } });
  const project: StudioProject = { schema: 'com.thepropervolume.karaoke-studio', version: 1,
    title: 'Test Song', artist: '', durationSeconds: 5, stems: [], lyrics: [], videoPresentation };
  const portable = toPortableKitProject(project);
  assert.equal(portable.videoPresentation?.titleCard.backgroundPath, 'presentation/title-background.png');
  assert.equal(portable.videoPresentation?.titleCard.footerCustomFont?.path, 'presentation/title-footer-font.ttf');
  assert.equal(videoPresentation.titleCard.backgroundPath, backdrop);
  const target = join(folder, 'fixture.tpvkit');
  await operations.exportKit({ manifest: JSON.stringify(portable), lyrics: {}, stems: [], videoPresentation }, target);
  const { project: restored } = await kit.importKit(target, join(folder, 'restored.tpv.json'));
  const card = restored.videoPresentation.titleCard;
  assert.equal(card.backgroundSource, 'custom');
  assert.equal(card.backgroundOpacity, .4);
  assert.equal(card.footer, 'Produced by The Proper Volume');
  assert.deepEqual(await readFile(card.backgroundPath), pixels);
  assert.deepEqual(await readFile(card.footerCustomFont.path), await readFile(sourceFont));

  const library = (name: string) => appearance.createAppearancePresets(join(folder, name), fonts.createFontLibrary(join(folder, name, 'fonts')));
  const original = library('old');
  const { preset } = await original.save({ kind: 'title', name: 'Credits', style: videoPresentation.titleCard });
  const presetFile = join(folder, 'title.tpv-preset.json');
  await original.export('title', preset.id, presetFile, true);
  assert.match(JSON.parse(await readFile(presetFile, 'utf8')).style.backgroundPath, /(^|\/)title\.png$/);
  const imported = await library('new').import('title', presetFile);
  assert.equal(imported.fontMissing, false);
  assert.equal(imported.preset.style.backgroundSource, 'custom');
  assert.deepEqual(await readFile(imported.preset.style.backgroundPath), pixels);
  assert.deepEqual(await readFile(imported.preset.style.footerCustomFont.path), await readFile(sourceFont));
});
