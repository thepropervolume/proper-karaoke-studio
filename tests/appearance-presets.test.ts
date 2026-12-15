import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { defaultLyricStyle } from '../src/domain/lyric-style';
import { defaultTitleCard } from '../src/domain/video-presentation';
import appearance from '../src/main/appearance-presets.cjs';
import fontOperations from '../src/main/lyric-fonts.cjs';

async function setup(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'tpv-appearance-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const library = (folder: string) => appearance.createAppearancePresets(join(directory, folder),
    fontOperations.createFontLibrary(join(directory, folder, 'fonts')));
  return { directory, library };
}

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
