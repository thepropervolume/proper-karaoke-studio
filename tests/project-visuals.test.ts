import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyProjectVisuals, projectVisuals } from '../src/cli/project-visuals.mjs';
import { loadProject, projectSchema, saveProject } from '../src/domain/project-file.mjs';
import appearance from '../src/main/appearance-presets.cjs';
import fonts from '../src/main/lyric-fonts.cjs';

async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'tpv-cli-visuals-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, 'project.tpv.json');
  await saveProject(project, { schema: projectSchema, version: 1, title: 'Song', artist: 'Test', durationSeconds: 0, stems: [], lyrics: [] });
  const args = (options: { file?: string; set?: string[] } = {}) => ({ positional: [], options: { project, ...options } });
  return { root, project, args };
}

test('CLI reads current visual settings and edits cue bars without resetting their other fields', async t => {
  const { project, args } = await fixture(t);
  const initial = await readFile(project, 'utf8');
  const shown = await projectVisuals('style', args());
  assert.equal(shown.style.leadInCue.minimumGap, 4);
  assert.equal(await readFile(project, 'utf8'), initial);

  const edited = await projectVisuals('style', args({ set: [
    'countdownBar.enabled=true', 'countdownBar.minimumBreak=8', 'countdownBar.fillColor=#00C8FF',
    'leadInCue.enabled=false', 'leadInCue.minimumGap=3', 'progressBar.enabled=true', 'backgroundColor=#11224480',
    'singerColors=[null,{"color":"#5500ff40","upcomingColor":"#dd99ffab"}]',
  ] }));
  assert.deepEqual(edited.style.leadInCue, { enabled: false, minimumGap: 3 });
  assert.equal(edited.style.countdownBar.fillColor, '#00c8ff');
  assert.equal(edited.style.countdownBar.width, shown.style.countdownBar.width);
  assert.equal(edited.style.progressBar.enabled, true);
  assert.equal(edited.style.backgroundColor, '#11224480');
  assert.deepEqual(edited.style.singerColors, [null, { color: '#5500ff40', upcomingColor: '#dd99ffab' }]);
  assert.deepEqual((await loadProject(project)).lyricStyle, edited.style);
});

test('CLI stores independent Auto ranges and rejects inverted limits without writing', async t => {
  const { project, args } = await fixture(t);
  const { presentation } = await projectVisuals('presentation', args({ set: [
    'titleCard.autoDuration=true', 'titleCard.minDuration=2.5', 'titleCard.maxDuration=5',
    'openingAnimation.autoSpeed=true', 'openingAnimation.maxSpeed=1.75', 'closingAnimation.autoSpeed=true',
  ] }));
  assert.equal(presentation.titleCard.autoDuration, true);
  assert.equal(presentation.titleCard.minDuration, 2.5);
  assert.equal(presentation.openingAnimation.maxSpeed, 1.75);
  assert.equal(presentation.closingAnimation.maxSpeed, 2);
  assert.deepEqual((await loadProject(project)).videoPresentation, presentation);
  const saved = await readFile(project, 'utf8');
  await assert.rejects(projectVisuals('presentation', args({ set: ['titleCard.minDuration=6'] })), /cannot exceed/);
  await assert.rejects(projectVisuals('presentation', args({ set: ['openingAnimation.maxSpeed=0.5'] })), /cannot exceed/);
  assert.equal(await readFile(project, 'utf8'), saved);
});

test('CLI presets resolve local assets and merge title styling with direct overrides', async t => {
  const { project, args, root } = await fixture(t);
  const folder = join(root, 'theme');
  await mkdir(folder);
  const backdrop = join(folder, 'backdrop.png'), file = join(folder, 'presentation.json');
  await writeFile(backdrop, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJhcAAAAASUVORK5CYII=', 'base64'));
  const font = fileURLToPath(new URL('../public/lyric-fonts/LiberationSans-Bold.ttf', import.meta.url));
  await writeFile(file, JSON.stringify({ titleCard: {
    enabled: true, title: 'From file', placement: 'opening', backgroundColor: '#10102080', backgroundPath: 'backdrop.png',
    footer: 'A custom font', footerCustomFont: { path: font },
  } }));

  const applied = await applyProjectVisuals(await loadProject(project), { presentationFile: file });
  assert.equal(applied.videoPresentation.titleCard.title, 'From file');
  assert.equal((await loadProject(project)).videoPresentation.titleCard.enabled, false);
  const result = await projectVisuals('presentation', args({ file, set: ['titleCard.title=Direct = title', 'titleCard.duration=2'] }));
  const title = result.presentation.titleCard;
  assert.equal(title.title, 'Direct = title');
  assert.equal(title.duration, 2);
  assert.equal(title.backgroundSource, 'custom');
  assert.equal(title.backgroundPath, backdrop);
  assert.equal(title.backgroundColor, '#10102080');
  assert.equal(title.backgroundOpacity, 1);
  assert.equal(title.footerFont, 'custom');
  assert.match(title.footerCustomFont.family, /^Liberation Sans/);
  assert.deepEqual(await projectVisuals('presentation', args()), result);
});

test('CLI rejects misspelled, invalid and missing visual settings without modifying the project', async t => {
  const { project, args } = await fixture(t);
  const initial = await readFile(project, 'utf8');
  await assert.rejects(projectVisuals('style', args({ set: ['countdownBar.minimumBreakk=8'] })), /Unknown visual setting: style\.countdownBar\.minimumBreakk/);
  await assert.rejects(projectVisuals('style', args({ set: ['countdownBar.enabled="yes"'] })), /must be a boolean/);
  await assert.rejects(projectVisuals('presentation', args({ set: ['titleCard.duration=99'] })), /Unsupported value for presentation\.titleCard\.duration/);
  await assert.rejects(projectVisuals('presentation', args({ set: ['titleCard.backgroundSource=custom'] })), /Set presentation\.titleCard\.backgroundPath/);
  await assert.rejects(projectVisuals('presentation', args({ set: ['titleCard.backgroundPath=does-not-exist.png'] })), /backgroundPath could not use/);
  assert.equal(await readFile(project, 'utf8'), initial);
});

test('CLI applies desktop appearance presets and keeps an integrity-checked copy of the embedded font', async t => {
  const { project, args, root } = await fixture(t);
  const desktopFonts = fonts.createFontLibrary(join(root, 'desktop', 'fonts'));
  const library = appearance.createAppearancePresets(join(root, 'desktop'), desktopFonts);
  const customFont = await fonts.describeLyricFont(fileURLToPath(new URL('../public/lyric-fonts/LiberationSans-Bold.ttf', import.meta.url)));
  const lyricPreset = await library.save({ kind: 'lyrics', name: 'Night cue', style: {
    countdownBar: { enabled: true, minimumBreak: 8 }, font: 'custom', customFont,
  } });
  const titlePreset = await library.save({ kind: 'title', name: 'Opening', style: {
    enabled: true, duration: 3, placement: 'opening',
  } });
  const styleFile = join(root, 'lyrics.json'), presentationFile = join(root, 'title.json'), fontDirectory = join(root, 'cli-fonts');
  await library.export('lyrics', lyricPreset.preset.id, styleFile, true);
  await library.export('title', titlePreset.preset.id, presentationFile, true);

  const title = await projectVisuals('presentation', args({ file: presentationFile }), undefined, fontDirectory);
  assert.equal(title.presentation.titleCard.duration, 3);
  assert.equal(title.presentation.titleCard.placement, 'opening');
  const result = await applyProjectVisuals(await loadProject(project), { styleFile, fontDirectory });
  assert.equal(result.lyricStyle.countdownBar.minimumBreak, 8);
  assert.equal(result.lyricStyle.font, 'custom');
  assert.equal(result.lyricStyle.customFont.family, customFont.family);
  assert.match(result.lyricStyle.customFont.path.substring(fontDirectory.length), /^[\\/][0-9a-f]{64}\.ttf$/);
  assert.deepEqual(await readFile(result.lyricStyle.customFont.path), await readFile(customFont.path));
  assert.equal((await readdir(fontDirectory)).length, 1);

  const envelope = JSON.parse(await readFile(styleFile, 'utf8'));
  envelope.font.sha256 = 'f'.repeat(64);
  await writeFile(styleFile, JSON.stringify(envelope));
  await assert.rejects(projectVisuals('style', args({ file: styleFile }), undefined, fontDirectory), /failed its integrity check/);
  await assert.rejects(projectVisuals('style', args({ file: presentationFile }), undefined, fontDirectory), /Choose a lyrics preset/);
});
