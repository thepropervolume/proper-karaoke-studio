import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { defaultLyricStyle } from '../src/domain/lyric-style';
import { defaultTitleCard, defaultVideoPresentation } from '../src/domain/video-presentation';
import { appearanceChanged, appearanceSections, type AppearanceBundle } from '../src/domain/appearance-presets';
import appearance from '../src/main/appearance-presets.cjs';
import fontOperations from '../src/main/lyric-fonts.cjs';

async function setup(t: TestContext) {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'tpv-appearance-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const library = (folder: string) => appearance.createAppearancePresets(join(directory, folder),
    fontOperations.createFontLibrary(join(directory, folder, 'fonts')));
  return { directory, library };
}

function temporaryHome(t: TestContext, directory: string) {
  const key = process.platform === 'win32' ? 'USERPROFILE' : 'HOME';
  const previous = process.env[key];
  const set = (folder: string) => { process.env[key] = folder; };
  set(directory);
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else set(previous);
  });
  return set;
}

const linkFolder = (folder: string, link: string) => symlink(folder, link, process.platform === 'win32' ? 'junction' : 'dir');

test('a category change reads the committed preset while a save is still pinning its font', async t => {
  const { directory } = await setup(t);
  const pinning = Promise.withResolvers<void>();
  const finishPinning = Promise.withResolvers<void>();
  const font = { family: 'Liberation Sans', path: join(directory, 'demo.ttf') };
  const presets = appearance.createAppearancePresets(directory, {
    async add() {
      pinning.resolve();
      await finishPinning.promise;
      return font;
    },
  });
  const save = presets.save({ kind: 'appearance', name: 'Onstage', style: {
    lyrics: { ...defaultLyricStyle, font: 'custom', customFont: font },
  } });
  await pinning.promise;
  const listing = presets.list('appearance');
  finishPinning.resolve();
  const [saved, visible] = await Promise.all([save, listing]);
  assert.deepEqual(visible.presets, [saved.preset]);
});

test('legacy section commands share presets and preserve the other section', async t => {
  const { library } = await setup(t);
  const first = library('studio');
  const blue = { ...defaultLyricStyle, highlightColor: '#007bff' };
  const pink = { ...defaultLyricStyle, highlightColor: '#d5167a', allCaps: true };
  assert.deepEqual(await first.list('lyrics'), { defaultStyle: defaultLyricStyle, presets: [] });
  await first.saveDefault({ kind: 'lyrics', style: blue });
  const { preset } = await first.save({ kind: 'lyrics', name: 'Modern', style: blue });
  await assert.rejects(first.save({ kind: 'lyrics', name: 'modern', style: pink }), /already exists/);
  await first.save({ kind: 'lyrics', id: preset.id, name: 'Modern', style: pink });
  const title = { ...defaultTitleCard, enabled: true, title: 'Show Opener', subtitle: 'Song Artist', footer: 'The Proper Volume' };
  await first.saveDefault({ kind: 'title', style: title });
  await first.save({ kind: 'title', name: 'Modern', style: title });

  const reopened = library('studio');
  const restoredLyrics = await reopened.list('lyrics');
  assert.equal(restoredLyrics.defaultStyle.highlightColor, '#007bff');
  assert.deepEqual(restoredLyrics.presets, [{ ...preset, style: pink }]);
  const restoredTitle = await reopened.list('title');
  assert.equal(restoredTitle.presets[0].id, preset.id);
  for (const style of [restoredTitle.defaultStyle, restoredTitle.presets[0].style]) {
    assert.equal(style.footer, 'The Proper Volume');
    assert.equal(Object.hasOwn(style, 'title'), false);
    assert.equal(Object.hasOwn(style, 'subtitle'), false);
  }
  assert.equal((await reopened.list('appearance')).presets.length, 1);
});

test('legacy libraries migrate by name and retain partial presets and defaults', async t => {
  const { directory, library } = await setup(t);
  const lyric = { ...defaultLyricStyle, highlightColor: '#007bff' };
  const title = { ...defaultTitleCard, enabled: true, title: 'Old Song', subtitle: 'Old Artist', footer: 'By TPV' };
  const firstId = '00000000-0000-0000-0000-000000000001';
  const profile = join(directory, 'legacy');
  await mkdir(profile);
  const file = join(profile, 'appearance-presets.json');
  await writeFile(file, JSON.stringify({ version: 1,
    lyrics: { defaultStyle: lyric, presets: [{ id: firstId, name: 'Brand', style: lyric }] },
    title: { defaultStyle: title, presets: [
      { id: '00000000-0000-0000-0000-000000000002', name: 'brand', style: title },
      { id: firstId, name: 'Title only', style: title },
    ] },
  }));

  const presets = library('legacy');
  const before = await presets.list('appearance');
  assert.deepEqual(before.presets.map(item => Object.keys(item.style)), [['lyrics', 'title'], ['title']]);
  assert.equal(before.presets[0].id, firstId);
  assert.notEqual(before.presets[1].id, firstId);
  assert.equal(before.defaultStyle.lyrics.highlightColor, '#007bff');
  assert.equal(before.defaultStyle.title.footer, 'By TPV');
  assert.equal(before.presets[0].style.title.title, undefined);
  assert.equal(before.presets[0].style.title.subtitle, undefined);

  await presets.saveDefault({ kind: 'appearance', style: { lyrics: lyric } });
  const raw = await readFile(file, 'utf8');
  assert.equal(JSON.parse(raw).version, 2);
  assert.doesNotMatch(raw, /Old Song|Old Artist/);
  assert.deepEqual(await library('legacy').list('appearance'), before);
});

test('merged transfers default to all sections, support partial selection and hide song title text', async t => {
  const { directory, library } = await setup(t);
  const original = library('original');
  const destination = library('destination');
  const customFont = await fontOperations.describeLyricFont(resolve('public', 'lyric-fonts', 'LiberationSans-Bold.ttf'));
  const { preset } = await original.save({ kind: 'appearance', name: 'Brand', style: {
    lyrics: { ...defaultLyricStyle, highlightColor: '#007bff', font: 'custom', customFont },
    title: { ...defaultTitleCard, enabled: true, title: 'Private Song', subtitle: 'Private Artist', footer: 'By TPV',
      footerFont: 'custom', footerCustomFont: customFont },
  } });
  const full = join(directory, 'full.json');
  await original.export('appearance', preset.id, full);
  const raw = await readFile(full, 'utf8');
  assert.doesNotMatch(raw, /Private Song|Private Artist/);
  const payload = JSON.parse(raw);
  assert.equal(payload.style.title.footer, 'By TPV');
  assert.ok(payload.fonts.lyrics.data && payload.fonts.title.data);
  const invalid = join(directory, 'invalid.json');
  await writeFile(invalid, JSON.stringify({ ...payload, fonts: {
    ...payload.fonts, title: { ...payload.fonts.title, sha256: '0'.repeat(64) },
  } }));
  await assert.rejects(library('invalid').import('appearance', invalid), /failed its integrity check/);
  assert.deepEqual(await fontOperations.createFontLibrary(join(directory, 'invalid', 'fonts')).list(), []);
  const inspected = await destination.inspect('appearance', full);
  assert.deepEqual(inspected.sections, ['lyrics', 'title']);
  assert.deepEqual(inspected.fonts, ['lyrics', 'title']);
  const imported = await destination.import('appearance', full);
  assert.equal(imported.preset.style.lyrics.font, 'custom');
  assert.equal(imported.preset.style.title.footerFont, 'custom');

  const partial = await destination.import('appearance', full, { sections: ['title'], fonts: [], revision: inspected.revision });
  assert.deepEqual(Object.keys(partial.preset.style), ['title']);
  assert.equal(partial.preset.style.title.footer, 'By TPV');
  assert.equal(partial.preset.style.title.footerFont, 'lyrics');
  assert.equal(partial.fontMissing, false);
  await assert.rejects(destination.import('appearance', full, { sections: [] }), /at least one appearance section/);
  payload.style.title.footer = 'Different footer';
  await writeFile(full, JSON.stringify(payload));
  await assert.rejects(destination.import('appearance', full, { revision: inspected.revision }), /preset file changed/);
  assert.equal((await destination.list('appearance')).presets.length, 2);

  const subset = join(directory, 'lyric-only.json');
  await original.export('appearance', preset.id, subset, { sections: ['lyrics'], fonts: [] });
  const exported = JSON.parse(await readFile(subset, 'utf8'));
  assert.deepEqual(Object.keys(exported.style), ['lyrics']);
  assert.equal(exported.fonts.lyrics.data, undefined);
  assert.equal(exported.fonts.lyrics.sha256, payload.fonts.lyrics.sha256);
  assert.equal(appearance.parsePortableAppearance('lyrics', exported).style.highlightColor, '#007bff');
  await assert.rejects(original.export('appearance', preset.id, subset, { sections: [] }), /at least one appearance section/);
});

test('complete appearance transfers client controls and relative media across library roots', async t => {
  const { directory, library } = await setup(t);
  temporaryHome(t, join(directory, 'profile-home'));
  const share = join(directory, 'Dropbox', 'Audio', 'Karaoke');
  const styles = join(share, 'Config', 'Styles');
  const assets = join(share, 'Assets', 'Animated Backdrops', 'TPV');
  await mkdir(styles, { recursive: true });
  await mkdir(assets, { recursive: true });
  const filenames = ['Backdrop Version 4.mp4', 'Title Card.png', 'Logo.svg', 'Opening.webm', 'Closing.mp4', 'Opening.wav'];
  const [backdrop, title, logo, opening, closing, audio] = filenames.map(file => join(assets, file));
  await Promise.all([backdrop, title, logo, opening, closing, audio].map(file => writeFile(file, 'external media')));

  const style: AppearanceBundle = {
    lyrics: { ...defaultLyricStyle, progressBar: { ...defaultLyricStyle.progressBar, enabled: true, opacity: .4 },
      singerColors: [{ color: '#007bff88', upcomingColor: '#aaffdd66' }, null, { color: '#bf55cc99' }],
      leadInCue: { enabled: true, minimumGap: 12 }, countdownBar: { ...defaultLyricStyle.countdownBar, enabled: true, minimumBreak: 5 } },
    title: { ...defaultTitleCard, enabled: true, autoDuration: true, minDuration: 1.75, maxDuration: 5,
      backgroundSource: 'custom', backgroundPath: title, backgroundLoop: false,
      textColor: '#4477ef99', subtitleColor: '#ffaaff88', footer: 'By The Proper Volume', footerColor: '#ffffffaa',
      backgroundColor: '#221133bb', backgroundOpacity: .48 },
    backdrop: { backgroundPath: backdrop, backgroundLoop: false },
    logo: { ...defaultVideoPresentation.logo, path: logo, marginX: -1, opacity: .75 },
    openingAnimation: { ...defaultVideoPresentation.openingAnimation, path: opening, duration: 6, speed: 1.5, autoSpeed: true, maxSpeed: 2.25 },
    openingAudio: { path: audio, overlapSong: false, fourClicks: true },
    closingAnimation: { ...defaultVideoPresentation.closingAnimation, path: closing, duration: 3, muted: false },
    palette: { colors: ['#007bff', '#601ce980'] },
    videoResolution: { resolution: '720p' }, videoQuality: { quality: 'maximum' }, lyricOffset: { lyricOffsetMs: -250 },
    stemSeparation: { separatorAdapter: 'audio-separator', separatorModel: 'example.onnx', ensembleModels: ['extra.onnx'], backingModel: 'backing.pth' },
    lyricSynchronization: { alignmentEngine: 'whisperx', alignmentLanguage: 'fr' },
    lyricFormatting: { syllableMarker: '+', lyricFormat: { minLength: 8, targetLength: 16, maxLength: 20 } },
  };
  const studio = library('original');
  const { preset } = await studio.save({ kind: 'appearance', name: 'Brand', style });
  const alias = join(directory, 'linked karaoke');
  await linkFolder(share, alias);
  const original = join(alias, 'Config', 'Styles', 'brand.tpv-preset.json');
  await studio.export('appearance', preset.id, original);
  const exported = JSON.parse(await readFile(original, 'utf8'));
  const relative = '../../Assets/Animated Backdrops/TPV/';
  assert.deepEqual([exported.style.backdrop.backgroundPath, exported.style.title.backgroundPath,
    exported.style.logo.path, exported.style.openingAnimation.path, exported.style.closingAnimation.path, exported.style.openingAudio.path],
  filenames.map(file => relative + file));
  assert.deepEqual(Object.keys(exported.style), [...appearanceSections]);
  assert.equal(exported.style.title.title, undefined);
  assert.equal(exported.style.title.subtitle, undefined);
  assert.equal(exported.style.title.footer, style.title?.footer);
  assert.equal(JSON.stringify(exported).includes('external media'), false);
  assert.equal((await library('linked').import('appearance', original)).preset.style.backdrop.backgroundPath, backdrop);

  const relocated = join(directory, 'another account', 'Dropbox (TPV)', 'Audio', 'Karaoke');
  await cp(share, relocated, { recursive: true });
  const file = join(relocated, 'Config', 'Styles', 'brand.tpv-preset.json');
  const newStudio = library('destination');
  const review = await newStudio.inspect('appearance', file);
  assert.deepEqual(review.sections, [...appearanceSections]);
  assert.deepEqual(review.fonts, []);
  const imported = await newStudio.import('appearance', file, { revision: review.revision });
  const importedStyle = imported.preset.style;
  const moved = join(relocated, 'Assets', 'Animated Backdrops', 'TPV');
  assert.deepEqual([importedStyle.backdrop.backgroundPath, importedStyle.title.backgroundPath,
    importedStyle.logo.path, importedStyle.openingAnimation.path, importedStyle.closingAnimation.path, importedStyle.openingAudio.path], filenames.map(file => join(moved, file)));
  assert.deepEqual(importedStyle.lyrics.progressBar, style.lyrics?.progressBar);
  assert.deepEqual(importedStyle.lyrics.leadInCue, style.lyrics?.leadInCue);
  assert.deepEqual(importedStyle.lyrics.countdownBar, style.lyrics?.countdownBar);
  assert.deepEqual(importedStyle.lyrics.singerColors, style.lyrics?.singerColors);
  assert.deepEqual(importedStyle.palette, style.palette);
  for (const key of ['videoResolution', 'videoQuality', 'lyricOffset', 'stemSeparation', 'lyricSynchronization', 'lyricFormatting'] as const) {
    assert.deepEqual(importedStyle[key], style[key]);
    const one = join(directory, key + '.json');
    await studio.export('appearance', preset.id, one, { sections: [key] });
    assert.deepEqual((await newStudio.inspect('appearance', one)).sections, [key]);
    const single = await library(key).import('appearance', file, { sections: [key] });
    assert.deepEqual(single.preset.style, { [key]: style[key] });
  }
  assert.equal(importedStyle.backdrop.backgroundLoop, false);
  assert.equal(importedStyle.title.backgroundLoop, false);
  assert.equal(importedStyle.title.backgroundColor, '#221133bb');
  assert.equal(importedStyle.title.backgroundOpacity, .48);
  assert.equal(importedStyle.title.footerColor, '#ffffffaa');
  assert.equal(importedStyle.logo.opacity, .75);
  assert.equal(importedStyle.openingAnimation.speed, 1.5);
  assert.equal(importedStyle.openingAnimation.autoSpeed, true);
  assert.equal(importedStyle.openingAnimation.maxSpeed, 2.25);
  assert.equal(importedStyle.closingAnimation.autoSpeed, false);
  assert.equal(importedStyle.title.autoDuration, true);
  assert.equal(importedStyle.title.minDuration, 1.75);
  assert.equal(importedStyle.title.maxDuration, 5);
  assert.equal(importedStyle.openingAudio.overlapSong, false);
  assert.equal(importedStyle.openingAudio.fourClicks, true);
  assert.equal(importedStyle.closingAnimation.muted, false);

  await rm(join(moved, filenames[0]));
  await assert.rejects(appearance.validateAppearanceAssets(importedStyle), /Backdrop is unavailable.*Backdrop Version 4\.mp4/);
  await assert.rejects(newStudio.import('appearance', file), /Backdrop is unavailable.*Backdrop Version 4\.mp4/);
  const selected = await newStudio.import('appearance', file, { sections: ['palette', 'openingAnimation'] });
  assert.equal(selected.preset.name, 'Brand (2)');
  assert.deepEqual(Object.keys(selected.preset.style), ['openingAnimation', 'palette']);
  const presets = (await newStudio.list('appearance')).presets;
  assert.deepEqual(presets, [imported.preset, selected.preset]);

  const parsedTitle = appearance.parsePortableAppearance('title', exported);
  await assert.rejects(appearance.materializePortableAppearance(parsedTitle), /preset from its JSON file/);
  const resolvedTitle = await appearance.materializePortableAppearance(parsedTitle, undefined, { source: file });
  assert.equal(resolvedTitle.style.backgroundPath, join(moved, filenames[1]));
  for (const invalid of ['C:\\Media\\Backdrop.mp4', '/home/media/Backdrop.mp4', 'https://example.test/Backdrop.mp4']) {
    const invalidBackdrop = { ...exported.style.backdrop, backgroundPath: invalid };
    assert.throws(() => appearance.parsePortableAppearance('appearance', { ...exported, style: { backdrop: invalidBackdrop } }), /relative to the preset file/);
  }
});

test('home references use the current account Dropbox alias, and cannot traverse outside it', async t => {
  const { directory, library } = await setup(t);
  const home = join(directory, 'first account');
  const setHome = temporaryHome(t, home);
  const dropbox = join(directory, 'mounted Dropbox');
  const asset = join(dropbox, 'Audio', 'Karaoke', 'Backdrop.mp4');
  await mkdir(home);
  await mkdir(join(dropbox, 'Audio', 'Karaoke'), { recursive: true });
  await linkFolder(dropbox, join(home, 'Dropbox'));
  await writeFile(asset, 'original video');
  const studio = library('studio');
  const { preset } = await studio.save({ kind: 'appearance', name: 'Dropbox', style: {
    backdrop: { backgroundPath: asset, backgroundLoop: true },
  } });
  const file = join(directory, 'home.json');
  await studio.export('appearance', preset.id, file);
  const portable = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(portable.style.backdrop.backgroundPath, '~/Dropbox/Audio/Karaoke/Backdrop.mp4');

  const otherHome = join(directory, 'second account');
  const relative = join('Audio', 'Karaoke', 'Backdrop.mp4');
  await mkdir(join(otherHome, 'Library', 'CloudStorage', 'Dropbox', 'Audio', 'Karaoke'), { recursive: true });
  const moved = join(otherHome, 'Library', 'CloudStorage', 'Dropbox', relative);
  await writeFile(moved, 'second account video');
  setHome(otherHome);
  const copy = await library('target').import('appearance', file);
  assert.equal(copy.preset.style.backdrop.backgroundPath, moved);

  portable.style.backdrop.backgroundPath = '~/../Backdrop.mp4';
  assert.throws(() => appearance.parsePortableAppearance('appearance', portable), /stay within your home folder/);
});

test('including media copies only selected files and cleans up a failed export', async t => {
  const { directory, library } = await setup(t);
  const source = join(directory, 'Backdrop.mp4');
  const logo = join(directory, 'Missing.svg');
  const destination = join(directory, 'exports');
  await mkdir(destination);
  await writeFile(source, 'video bytes');
  const studio = library('studio');
  const { preset } = await studio.save({ kind: 'appearance', name: 'With video', style: {
    title: { ...defaultTitleCard, backgroundSource: 'custom', backgroundPath: source },
    backdrop: { backgroundPath: source, backgroundLoop: false },
    logo: { ...defaultVideoPresentation.logo, path: logo },
  } });
  await assert.rejects(studio.export('appearance', preset.id, source, { sections: ['title'] }), /does not overwrite/);
  const output = join(destination, 'with-media.json');
  await assert.rejects(studio.export('appearance', preset.id, output, { includeMedia: true }), /Overlay Logo is unavailable/);
  assert.deepEqual(await readdir(destination), []);

  await studio.export('appearance', preset.id, output, { sections: ['title', 'backdrop'], includeMedia: true });
  const portable = JSON.parse(await readFile(output, 'utf8'));
  const reference = portable.style.backdrop.backgroundPath;
  assert.equal(portable.style.title.backgroundPath, reference);
  assert.equal(portable.style.logo, undefined);
  assert.match(reference, /^karastudio-preset-media-[^/]+\/(title|backdrop)\.mp4$/);
  assert.equal(await readFile(join(destination, reference), 'utf8'), 'video bytes');
  assert.equal(await readFile(source, 'utf8'), 'video bytes');
  await rm(source);
  const imported = await library('target').import('appearance', output);
  assert.equal(imported.preset.style.backdrop.backgroundPath, join(destination, reference));
});

test('legacy presets omit external fields and a new selected section can explicitly remove media', async t => {
  const { directory, library } = await setup(t);
  const destination = library('destination');
  const legacy = join(directory, 'legacy.json');
  const title = { ...defaultTitleCard, backgroundSource: 'custom', footer: 'By TPV' };
  Reflect.deleteProperty(title, 'backgroundPath');
  await writeFile(legacy, JSON.stringify({ schema: appearance.portableSchema, version: 2, kind: 'appearance', name: 'Legacy',
    style: { lyrics: defaultLyricStyle, title } }));

  const { preset: migrated } = await destination.import('appearance', legacy);
  assert.deepEqual(Object.keys(migrated.style), ['lyrics', 'title']);
  assert.equal(migrated.style.title.backgroundSource, 'song');
  assert.equal(migrated.style.title.footer, 'By TPV');
  assert.equal(Object.hasOwn((await destination.list('appearance')).defaultStyle, 'backdrop'), false);

  const { preset } = await destination.save({ kind: 'appearance', id: migrated.id, name: 'Legacy', style: {
    backdrop: { backgroundPath: null, backgroundLoop: false },
    title: { ...defaultTitleCard, backgroundSource: 'custom', backgroundPath: null },
    logo: { ...defaultVideoPresentation.logo, path: null },
  } });
  const file = join(directory, 'clear-media.json');
  await destination.export('appearance', preset.id, file, { sections: ['backdrop', 'title', 'logo'] });
  const { preset: imported } = await library('new').import('appearance', file);
  assert.deepEqual(imported.style.backdrop, { backgroundPath: null, backgroundLoop: false });
  assert.equal(imported.style.title.backgroundSource, 'custom');
  assert.equal(imported.style.title.backgroundPath, null);
  assert.equal(imported.style.logo.path, null);
  assert.deepEqual(Object.keys(imported.style), ['title', 'backdrop', 'logo']);
});

test('appearance changes compare every stored section and ignore song text and excluded sections', () => {
  const original = { lyrics: defaultLyricStyle, title: defaultTitleCard,
    backdrop: { backgroundPath: null, backgroundLoop: true }, logo: defaultVideoPresentation.logo,
    openingAudio: defaultVideoPresentation.openingAudio,
    openingAnimation: defaultVideoPresentation.openingAnimation, closingAnimation: defaultVideoPresentation.closingAnimation,
    palette: { colors: ['#007bff'] } };
  const nextSong = { ...original, lyrics: { ...original.lyrics, presetName: 'Different association' },
    title: { ...original.title, title: 'New song', subtitle: 'Different artist' } };
  assert.equal(appearanceChanged(original, nextSong), false);
  assert.equal(appearanceChanged({ title: original.title }, { ...nextSong, palette: { colors: [] } }), false);
  for (const edit of [
    { lyrics: { ...original.lyrics, leadInCue: { enabled: false, minimumGap: 5 } } },
    { title: { ...original.title, footer: 'Different footer' } },
    { backdrop: { ...original.backdrop, backgroundLoop: false } },
    { logo: { ...original.logo, marginX: -1 } },
    { openingAudio: { ...original.openingAudio, fourClicks: true } },
    { openingAnimation: { ...original.openingAnimation, speed: 1.5 } },
    { closingAnimation: { ...original.closingAnimation, muted: false } },
    { palette: { colors: [] } },
  ]) assert.equal(appearanceChanged(original, { ...nextSong, ...edit }), true);
});

test('portable lyric presets embed the selected font by default and allow a fontless export', async t => {
  const { directory, library } = await setup(t);
  const original = library('original');
  const path = resolve('public', 'lyric-fonts', 'LiberationSans-Bold.ttf');
  const customFont = await fontOperations.describeLyricFont(path);
  const { preset } = await original.save({ kind: 'lyrics', name: 'Blue', style: { ...defaultLyricStyle, font: 'custom', customFont } });
  assert.notEqual(preset.style.customFont.path, path);
  const withFont = join(directory, 'blue.tpv-preset.json');
  const withoutFont = join(directory, 'blue-no-font.tpv-preset.json');
  await original.export('lyrics', preset.id, withFont);
  await original.export('lyrics', preset.id, withoutFont, false);
  const embedded = JSON.parse(await readFile(withFont, 'utf8'));
  assert.equal(embedded.style.customFont, undefined);
  assert.deepEqual(Buffer.from(embedded.font.data, 'base64'), await readFile(path));
  const excluded = JSON.parse(await readFile(withoutFont, 'utf8'));
  assert.equal(excluded.font.data, undefined);
  assert.equal(excluded.font.sha256, embedded.font.sha256);

  const destination = library('destination');
  const missing = await destination.import('lyrics', withoutFont);
  assert.equal(missing.fontMissing, true);
  assert.equal(missing.preset.style.font, 'sans');
  const imported = await destination.import('lyrics', withFont);
  assert.equal(imported.fontMissing, false);
  assert.equal(imported.preset.name, 'Blue (2)');
  assert.deepEqual(await readFile(imported.preset.style.customFont.path), await readFile(path));
  const matched = await destination.import('lyrics', withoutFont);
  assert.equal(matched.fontMissing, false);
  assert.equal(matched.preset.style.customFont.path, imported.preset.style.customFont.path);
  const skipped = await destination.import('lyrics', withFont, { fonts: [] });
  assert.equal(skipped.fontMissing, false);
  assert.equal(skipped.preset.style.font, 'sans');

  embedded.font.sha256 = '0'.repeat(64);
  await writeFile(withFont, JSON.stringify(embedded));
  await assert.rejects(destination.import('lyrics', withFont), /failed its integrity check/);
  assert.equal((await destination.list('lyrics')).presets.length, 4);
});

test('title presets travel separately and retain their selected font family source', async t => {
  const { directory, library } = await setup(t);
  const original = library('original');
  const { preset } = await original.save({ kind: 'title', name: 'Closing', style: {
    ...defaultTitleCard, placement: 'closing', font: 'lyrics', duration: 4.5,
  } });
  const destination = join(directory, 'closing.tpv-preset.json');
  await original.export('title', preset.id, destination, true);
  const portable = JSON.parse(await readFile(destination, 'utf8'));
  assert.equal(portable.font, undefined);
  portable.style.title = 'Legacy Song';
  portable.style.subtitle = 'Legacy Artist';
  await writeFile(destination, JSON.stringify(portable));
  const imported = await library('new').import('title', destination);
  assert.deepEqual(imported.preset.style, preset.style);
  const merged = await library('merged').import('appearance', destination);
  assert.deepEqual(merged.preset.style, { title: preset.style });
  await assert.rejects(library('new').import('lyrics', destination), /exported from the KaraStudio appearance panel/);
});

test('brand palettes round-trip as named presets without changing lyric or title presets', async t => {
  const { directory, library } = await setup(t);
  const original = library('original');
  const colors = Array.from({ length: 15 }, (_, index) => '#' + index.toString(16).padStart(6, '0'));
  const { preset } = await original.save({ kind: 'palette', name: 'Brand', style: { colors } });
  await original.saveDefault({ kind: 'palette', style: { colors } });
  await original.saveDefault({ kind: 'lyrics', style: { ...defaultLyricStyle, presetName: 'Show Night' } });
  await assert.rejects(original.save({ kind: 'palette', name: 'Too Many', style: { colors: [...colors, '#000000'] } }), /up to 15/);
  assert.deepEqual((await library('original').list('palette')).defaultStyle, { colors });
  assert.equal((await library('original').list('lyrics')).defaultStyle.presetName, 'Show Night');
  const file = join(directory, 'brand.tpv-preset.json');
  await original.export('palette', preset.id, file);
  const imported = await library('new').import('palette', file);
  assert.equal(imported.preset.name, 'Brand');
  assert.deepEqual(imported.preset.style, { colors });
  assert.equal(imported.fontMissing, false);
  await assert.rejects(library('new').import('lyrics', file), /exported from the KaraStudio appearance panel/);
});
