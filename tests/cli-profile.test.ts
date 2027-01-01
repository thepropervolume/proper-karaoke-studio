/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { desktopProfileDirectory, profileCommand } from '../src/cli/profile-commands.mjs';
import { applyProjectVisuals } from '../src/cli/project-visuals.mjs';
import { loadProject, projectRevision, projectSchema, saveProject } from '../src/domain/project-file.mjs';
import recentProjects from '../src/main/recent-projects.cjs';
import recoveryStore from '../src/main/recovery.cjs';

async function fixture(t: TestContext) {
  const directory = await mkdtemp(path.join(tmpdir(), 'karastudio-cli-profile-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const profile = path.join(directory, 'studio-profile');
  const project = path.join(directory, 'project.json.psj');
  const call = (group: string, action: string, positional: string[] = [], options: Record<string, unknown> = {}) =>
    profileCommand(group, action, { options: { profile, project, ...options }, positional });
  return { directory, profile, project, call };
}

test('profile paths use the desktop user-data name and respect explicit overrides', () => {
  const home = path.resolve('home-test');
  const appdata = path.join(home, 'AppData', 'Roaming');
  const config = path.join(home, 'xdg-config');
  assert.equal(desktopProfileDirectory({}, { env: { APPDATA: appdata }, platform: 'win32', home }), path.join(appdata, 'proper-karaoke-studio'));
  assert.equal(desktopProfileDirectory({}, { env: {}, platform: 'darwin', home }), path.join(home, 'Library', 'Application Support', 'proper-karaoke-studio'));
  assert.equal(desktopProfileDirectory({}, { env: { XDG_CONFIG_HOME: config }, platform: 'linux', home }), path.join(config, 'proper-karaoke-studio'));
  assert.equal(desktopProfileDirectory({ profile: 'explicit' }, { env: { KARASTUDIO_PROFILE: config }, cwd: home }), path.join(home, 'explicit'));
});

test('CLI fonts and presets share the desktop profile and apply with project revision checks', async t => {
  const { directory, profile, project, call } = await fixture(t);
  await saveProject(project, { schema: projectSchema, version: 1, title: 'Test', artist: '', durationSeconds: 4, stems: [], lyrics: [] });
  const imported = await call('fonts', 'import', [path.resolve('public', 'lyric-fonts', 'LiberationSans-Bold.ttf')]);
  assert.equal(path.dirname(imported.path), path.join(profile, 'lyric-fonts'));
  assert.equal((await call('fonts', 'list')).custom[0].path, imported.path);
  const style = path.join(directory, 'style.json');
  await writeFile(style, JSON.stringify({ letterSpacing: 3, customFont: { path: imported.path } }));
  const { preset } = await call('presets', 'save', ['lyrics', 'Festival'], { file: style });
  assert.equal(preset.style.letterSpacing, 3);
  assert.equal(preset.style.font, 'custom');
  await call('presets', 'apply', ['lyrics', 'festival']);
  const applied = await loadProject(project);
  assert.equal(applied.lyricStyle.presetName, 'Festival');
  assert.equal(applied.lyricStyle.letterSpacing, 3);
  const output = path.join(directory, 'portable.json');
  await call('presets', 'export', ['lyrics', preset.id], { output });
  assert.ok(JSON.parse(await readFile(output, 'utf8')).font.data);
  await assert.rejects(call('presets', 'export', ['lyrics', preset.id], { output }), { code: 'EEXIST' });
  await call('presets', 'export', ['lyrics', preset.id], { output, 'no-font': true, force: true });
  const portable = JSON.parse(await readFile(output, 'utf8'));
  assert.match(portable.font.sha256, /^[0-9a-f]{64}$/);
  assert.equal(portable.font.data, undefined);
  const other = await call('presets', 'import', ['lyrics', output], { profile: path.join(directory, 'other') });
  assert.equal(other.fontMissing, true);
  assert.equal(other.preset.style.font, 'sans');
});

test('title and palette presets can be listed, updated, and assigned as defaults', async t => {
  const { directory, project, call } = await fixture(t);
  await saveProject(project, { schema: projectSchema, version: 1, title: 'Test', artist: '', durationSeconds: 4, stems: [], lyrics: [] });
  const file = path.join(directory, 'title.json');
  await writeFile(file, JSON.stringify({ titleCard: { enabled: true, duration: 4 } }));
  const first = await call('presets', 'save', ['title', 'Opening'], { file });
  await writeFile(file, JSON.stringify({ titleCard: { enabled: true, duration: 6 } }));
  const second = await call('presets', 'save', ['title', 'Opening'], { file, update: true });
  assert.equal(second.preset.id, first.preset.id);
  assert.equal(second.preset.style.duration, 6);
  await call('presets', 'default', ['title'], { preset: 'Opening' });
  await call('presets', 'apply', ['title']);
  assert.equal((await loadProject(project)).videoPresentation.titleCard.duration, 6);

  const palette = path.join(directory, 'palette.json');
  await writeFile(palette, JSON.stringify({ colors: ['#FF22AA', '#123456'] }));
  await call('presets', 'save', ['palette', 'Brand'], { file: palette });
  await call('presets', 'default', ['palette'], { preset: 'Brand' });
  assert.deepEqual((await call('presets', 'apply', ['palette'])).colors, ['#ff22aa', '#123456']);
  await writeFile(palette, JSON.stringify({ colors: ['invalid'] }));
  await assert.rejects(call('presets', 'save', ['palette', 'Invalid'], { file: palette }), /brand colors/);
  await call('presets', 'default', ['palette'], { reset: true });
  assert.equal((await call('presets', 'list', ['palette'])).presets.length, 1);
});

test('CLI transfers appearance sections and applies a partial import without replacing song text', async t => {
  const { directory, profile, project, call } = await fixture(t);
  const font = await call('fonts', 'import', [path.resolve('public', 'lyric-fonts', 'LiberationSans-Bold.ttf')]);
  const source = {
    schema: projectSchema, version: 1, title: 'Song', artist: 'Artist', durationSeconds: 4, stems: [], lyrics: [],
    lyricStyle: { letterSpacing: 3, font: 'custom', customFont: font },
    videoPresentation: { titleCard: { enabled: true, title: 'Original Card', subtitle: 'Original Subtitle',
      footer: 'The Proper Volume', footerFont: 'custom', footerCustomFont: font } },
  };
  await saveProject(project, source);
  const { preset } = await call('presets', 'save', ['appearance', 'TPV Stage']);
  assert.equal(preset.style.lyrics.letterSpacing, 3);
  assert.equal(preset.style.title.footer, 'The Proper Volume');
  assert.equal(Object.hasOwn(preset.style.title, 'title'), false);
  assert.equal(Object.hasOwn(preset.style.title, 'subtitle'), false);

  const output = path.join(directory, 'full.json');
  const partial = path.join(directory, 'lyrics.json');
  await call('presets', 'export', ['appearance', preset.id], { output });
  assert.deepEqual(await call('presets', 'inspect', [output]), {
    name: 'TPV Stage', sections: ['lyrics', 'title', 'backdrop', 'logo', 'openingAnimation', 'closingAnimation', 'openingAudio', 'palette',
      'videoResolution', 'videoQuality', 'lyricOffset', 'stemSeparation', 'lyricSynchronization', 'lyricFormatting'],
    fonts: ['lyrics', 'title'],
  });
  const portable = await readFile(output, 'utf8');
  assert.doesNotMatch(portable, /Original Card|Original Subtitle/);
  const fontDirectory = path.join(profile, 'lyric-fonts');
  const branded = await applyProjectVisuals({ ...source, videoPresentation: undefined }, {
    appearanceFile: output, fontDirectory,
  });
  assert.deepEqual(branded.videoExportOptions, { resolution: '4k', quality: 'high', lyricOffsetMs: 0 });
  assert.equal(branded.audioSettings.lyricFormatting.syllableMarker, '|');
  assert.equal(branded.lyricStyle.font, 'custom');
  assert.equal(branded.videoPresentation.titleCard.title, '');
  assert.equal(branded.videoPresentation.titleCard.subtitle, '');
  assert.equal(branded.videoPresentation.titleCard.footer, 'The Proper Volume');
  const footerOnly = await applyProjectVisuals(source, { presentationFile: output, fontDirectory });
  assert.equal(footerOnly.videoPresentation.titleCard.title, 'Original Card');
  assert.equal(footerOnly.videoPresentation.titleCard.subtitle, 'Original Subtitle');

  await call('presets', 'export', ['appearance', preset.id], { output: partial, sections: 'lyrics' });
  assert.deepEqual((await call('presets', 'inspect', [partial])).sections, ['lyrics']);
  const other = path.join(directory, 'other');
  const imported = await call('presets', 'import', ['appearance', output], { profile: other, sections: 'title', 'no-font': true });
  assert.equal(imported.preset.style.lyrics, undefined);
  assert.equal(imported.preset.style.title.footer, 'The Proper Volume');
  assert.notEqual(imported.preset.style.title.footerFont, 'custom');
  const newProject = { ...source, lyricStyle: { letterSpacing: 9 }, videoPresentation: {
    titleCard: { title: 'This Song', subtitle: 'This Artist', footer: 'Previous Footer' },
  } };
  await saveProject(project, newProject);
  await call('presets', 'apply', ['appearance', imported.preset.id], { profile: other });
  const updated = await loadProject(project);
  assert.equal(updated.lyricStyle.letterSpacing, 9);
  assert.equal(updated.lyricStyle.presetName, imported.preset.name);
  assert.equal(updated.videoPresentation.titleCard.title, 'This Song');
  assert.equal(updated.videoPresentation.titleCard.subtitle, 'This Artist');
  assert.equal(updated.videoPresentation.titleCard.footer, 'The Proper Volume');
  await assert.rejects(call('presets', 'apply', ['appearance', imported.preset.id], { profile: other, sections: 'lyrics' }),
    { exitCode: 2 });
  await assert.rejects(call('presets', 'import', ['appearance', output], { profile: other, fonts: 'backdrop' }), { exitCode: 2 });
});

test('recent, recovery, and shortcut commands preserve the desktop session data', async t => {
  const { directory, profile, project, call } = await fixture(t);
  const previous = await saveProject(project, { schema: projectSchema, version: 1, title: 'Original', artist: '', durationSeconds: 4, stems: [], lyrics: [] });
  recentProjects.createRecentProjects(path.join(profile, 'recent-projects.json')).remember(project);
  assert.deepEqual((await call('recent', 'list')).projects, [project]);
  assert.deepEqual((await call('recent', 'clear')).projects, []);

  const store = recoveryStore.createRecoveryStore(path.join(profile, 'recovery'));
  const written = store.update({ project: { ...previous, title: 'Recovered' },
    origin: { file: project, revision: projectRevision(previous) }, lyricsDraft: 'Unfinished lyric' });
  await store.flush();
  await written;
  const { entries: [{ id }] } = await call('recovery', 'list');
  await assert.rejects(call('recovery', 'restore', [id], { output: project }), { code: 'EEXIST' });
  const output = path.join(directory, 'recovered.json.psj');
  const result = await call('recovery', 'restore', [id], { output });
  assert.equal((await loadProject(result.projectPath)).title, 'Recovered');
  assert.equal(await readFile(result.draftOutput, 'utf8'), 'Unfinished lyric');
  assert.equal((await loadProject(project)).title, 'Original');
  assert.equal((await call('recovery', 'list')).entries.length, 1);
  assert.equal((await call('recovery', 'discard', [id])).discarded, true);
  assert.deepEqual((await call('recovery', 'list')).entries, []);

  assert.deepEqual((await call('shortcuts', 'list')).value['split-line'], ['Control+Enter']);
  assert.deepEqual((await call('shortcuts', 'set', ['split-line', 'Control+Shift+KeyT'])).value['split-line'], ['Control+Shift+KeyT']);
  await assert.rejects(call('shortcuts', 'set', ['split-line', 'Control+KeyO']), /Conflicting shortcut/);
  assert.deepEqual((await call('shortcuts', 'set', ['split-line'])).value['split-line'], []);
  assert.deepEqual((await call('shortcuts', 'reset', ['split-line'])).value['split-line'], ['Control+Enter']);
});
