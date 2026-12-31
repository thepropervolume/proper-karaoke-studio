const { productionSections, readProductionSection } = require('../domain/production-settings.ts');
const { createHash, randomUUID } = require('node:crypto');
const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const { homedir } = require('node:os');
const path = require('node:path');
const { appearanceSections: sections, appearanceFontSections: fontSections } = require('../domain/appearance-presets.ts');
const { normalizeLyricStyle } = require('../domain/lyric-style.ts');
const { maxBrandColors, normalizeBrandPalette, normalizeHexColor } = require('../domain/brand-palette.ts');
const { normalizeTitleCard, normalizeVideoPresentation, TITLE_BACKGROUND_EXTENSIONS,
  VIDEO_ANIMATION_EXTENSIONS, VIDEO_LOGO_EXTENSIONS } = require('../domain/video-presentation.ts');
const { FONT_EXTENSIONS, fontFile, fontLimit, readFontMetadata } = require('./lyric-fonts.cjs');
const { AUDIO_EXTENSIONS, BACKGROUND_EXTENSIONS, localFile, writeOutput } = require('./studio-operations.cjs');

const portableSchema = 'com.thepropervolume.karaoke-studio.appearance-preset';
const normalizers = { lyrics: normalizeLyricStyle, title: normalizeTitleCard, palette: normalizeBrandPalette };
const animationExtensions = new Set(VIDEO_ANIMATION_EXTENSIONS);
const mediaSections = {
  title: { field: 'backgroundPath', label: 'Title Screen backdrop', extensions: new Set(TITLE_BACKGROUND_EXTENSIONS) },
  backdrop: { field: 'backgroundPath', label: 'Backdrop', extensions: BACKGROUND_EXTENSIONS },
  logo: { field: 'path', label: 'Overlay Logo', extensions: new Set(VIDEO_LOGO_EXTENSIONS) },
  openingAnimation: { field: 'path', label: 'Opening Animation', extensions: animationExtensions },
  openingAudio: { field: 'path', label: 'Opening audio', extensions: AUDIO_EXTENSIONS },
  closingAnimation: { field: 'path', label: 'Closing Animation', extensions: animationExtensions },
};
const maxRegistryBytes = 1024 * 1024;
const maxPresetBytes = Math.ceil(fontLimit / 3) * 4 * fontSections.length + 256 * 1024;
const maxPresets = 100;
// Both legacy libraries could already be full before merging them.
const maxAppearancePresets = maxPresets * fontSections.length;
const maxName = 80;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const nameKey = name => name.toLowerCase();
const fontFields = kind => kind === 'title' ? ['footerFont', 'footerCustomFont'] : ['font', 'customFont'];

function normalizeKind(kind) {
  if (kind !== 'appearance' && !Object.hasOwn(normalizers, kind)) throw new Error('Choose appearance presets or a brand palette.');
  return kind;
}

function presetName(value) {
  const name = typeof value === 'string' ? value.trim().normalize('NFC') : '';
  if (!name || name.length > maxName || /[\x00-\x1f\x7f]/u.test(name)) throw new Error('Enter a preset name of up to 80 characters.');
  return name;
}

function readMediaPath(value, { label, extensions }, portable) {
  if (value === null) return value;
  if (typeof value !== 'string' || value.length > 8192 || /[\x00-\x1f\x7f]/.test(value)
    || !extensions.has(path.extname(value).toLowerCase())) {
    throw new Error('Choose a supported file for ' + label + '.');
  }
  if (portable ? path.posix.isAbsolute(value) || /[\\:]/.test(value) : !path.isAbsolute(value)) {
    throw new Error(portable ? label + ' must use a local path relative to the preset file.'
      : 'Choose the local file for ' + label + '.');
  }
  if (portable && value.startsWith('~/') && value.slice(2).split('/').includes('..')) {
    throw new Error(label + ' must stay within your home folder when using a ~/ reference.');
  }
  return value;
}

function readStyle(kind, value, portable = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The appearance settings are invalid.');
  if (kind === 'appearance') {
    const bundle = Object.fromEntries(sections.filter(section => Object.hasOwn(value, section))
      .map(section => [section, readStyle(section, value[section], portable)]));
    if (!Object.keys(bundle).length) throw new Error('Choose at least one appearance section.');
    return bundle;
  }
  if (productionSections.includes(kind)) return readProductionSection(kind, value);
  if (kind === 'backdrop') {
    if (typeof value.backgroundLoop !== 'boolean') throw new Error('Choose whether the preset backdrop loops.');
    return { backgroundPath: readMediaPath(value.backgroundPath, mediaSections.backdrop, portable), backgroundLoop: value.backgroundLoop };
  }
  if (kind === 'palette' && (!Array.isArray(value.colors) || value.colors.length > maxBrandColors || value.colors.some(color => !normalizeHexColor(color, true)))) {
    throw new Error(`Choose up to ${maxBrandColors} brand colors in hexadecimal format.`);
  }
  const style = Object.hasOwn(normalizers, kind) ? normalizers[kind](value) : normalizeVideoPresentation({ [kind]: value })[kind];
  const media = mediaSections[kind];
  if (media) style[media.field] = readMediaPath(value[media.field] ?? null, media, portable);
  if (kind === 'title') {
    delete style.title;
    delete style.subtitle;
    // The earlier portable exporter omitted this property and inherited the song backdrop.
    if (portable && !Object.hasOwn(value, 'backgroundPath') && style.backgroundSource === 'custom') style.backgroundSource = 'song';
  }
  return style;
}

async function readBoundedJson(file, limit) {
  const info = await fs.lstat(file);
  if (!info.isFile() || info.size > limit) throw new Error('Choose a JSON preset file within the supported size limit.');
  const handle = await fs.open(file, 'r');
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.size !== info.size || opened.dev !== info.dev || opened.ino !== info.ino) {
      throw new Error('The preset file changed while KaraStudio was reading it.');
    }
    // Reading only the inspected size keeps the bound in force if the file grows.
    const bytes = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset !== info.size) throw new Error('The preset file changed while KaraStudio was reading it.');
    return JSON.parse(bytes.subarray(0, offset).toString('utf8').replace(/^\uFEFF/, ''));
  } finally { await handle.close(); }
}

function readPortableAppearanceFile(file) {
  return readBoundedJson(file, maxPresetBytes);
}

function parsePortableSection(kind, name, value, font) {
  const style = readStyle(kind, value, true);
  if (!fontSections.includes(kind)) return { name, style, kind, requestedFont: false };
  if (kind === 'lyrics') style.presetName = name;
  const [selection, asset] = fontFields(kind);
  const requestedFont = value[selection] === 'custom';
  delete style[asset];
  if (requestedFont) style[selection] = kind === 'title' ? 'lyrics' : 'sans';
  return { name, style, kind, selection, asset, requestedFont, font };
}

function parsePortableAppearance(kind, value) {
  normalizeKind(kind);
  if (value?.schema === portableSchema) {
    if (value.version === 1 && value.kind === kind && kind !== 'appearance') {
      return parsePortableSection(kind, presetName(value.name), value.style, value.font);
    }
    if (value.version === 1 && kind === 'appearance' && fontSections.includes(value.kind)) {
      const name = presetName(value.name);
      return { name, parts: { [value.kind]: parsePortableSection(value.kind, name, value.style, value.font) } };
    }
    if (value.version === 2 && value.kind === 'appearance' && kind !== 'palette') {
      const name = presetName(value.name);
      readStyle('appearance', value.style, true);
      const parts = Object.fromEntries(sections.filter(section => Object.hasOwn(value.style, section))
        .map(section => [section, parsePortableSection(section, name, value.style[section], value.fonts?.[section])]));
      if (kind === 'appearance') return { name, parts };
      if (parts[kind]) return parts[kind];
    }
  }
  throw new Error(`Choose a ${kind} preset exported from the KaraStudio appearance panel with that section included.`);
}

function selectedSections(available, selection) {
  if (selection !== undefined && (!Array.isArray(selection) || selection.some(section => !available.includes(section)))) {
    throw new Error('Choose from the available appearance sections.');
  }
  const selected = available.filter(section => selection === undefined || selection.includes(section));
  if (!selected.length) throw new Error('Choose at least one appearance section.');
  return selected;
}

function includesFont(choice, section) {
  if (choice === undefined) return true;
  if (!Array.isArray(choice) || choice.some(item => !fontSections.includes(item))) throw new Error('Choose from the available preset fonts.');
  return choice.includes(section);
}

function portableFont(part) {
  if (!part.requestedFont || !part.font) return null;
  const { extension, sha256, data } = part.font;
  if (!FONT_EXTENSIONS.has(extension) || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error('The preset font reference is invalid.');
  }
  if (data === undefined) return { extension, sha256 };
  if (typeof data !== 'string' || data.length > Math.ceil(fontLimit / 3) * 4) throw new Error('The preset font data is invalid.');
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > fontLimit || bytes.toString('base64') !== data || hash(bytes) !== sha256) throw new Error('The preset font failed its integrity check.');
  readFontMetadata(bytes);
  return { extension, bytes };
}

async function materializeSection(parsed, fonts, font, style) {
  const { name, selection, asset, requestedFont } = parsed;
  if (font?.bytes && !fonts) throw new Error('Choose a font directory for the embedded preset font.');
  const customFont = font?.bytes ? await fonts.importBytes(font.bytes, font.extension)
    : font && await fonts?.findByHash(font.sha256, font.extension);
  if (customFont) {
    style[selection] = 'custom';
    style[asset] = customFont;
  }
  return { name, style, fontMissing: requestedFont && !customFont };
}

async function resolveSectionMedia(kind, style, source) {
  const media = mediaSections[kind];
  if (!media || style[media.field] === null) return { ...style };
  const { field, label } = media;
  if (!source) throw new Error('Open the preset from its JSON file to resolve the relative path for ' + label + '.');
  const reference = style[field];
  if (reference.startsWith('~/')) {
    const home = homedir();
    const relative = reference.slice(2);
    const expected = path.join(home, relative);
    const cloudStorage = relative.startsWith('Dropbox/') ? path.join(home, 'Library', 'CloudStorage', relative) : null;
    const resolved = await localFile(expected, media.extensions).catch(() => null)
      || (cloudStorage && await localFile(cloudStorage, media.extensions).catch(() => null));
    return { ...style, [field]: resolved || await openMedia(media, expected) };
  }
  // Compute parent traversal from the actual preset folder when it was opened through a junction.
  const folder = path.dirname(path.resolve(source));
  const actualFolder = await fs.realpath(folder);
  return { ...style, [field]: await openMedia(media, path.resolve(actualFolder, reference)) };
}

async function openMedia({ label, extensions }, file) {
  try {
    return await localFile(file, extensions);
  } catch (error) {
    throw new Error('The preset file for ' + label + ' is unavailable at ' + file
      + '. Restore the file, re-export the preset with its new location, or deselect the affected section.', { cause: error });
  }
}

async function validateAppearanceAssets(bundle) {
  await Promise.all(Object.entries(mediaSections).map(([section, media]) => {
    const file = bundle[section]?.[media.field];
    return file ? openMedia(media, file) : undefined;
  }));
}

function referencedFiles(bundle) {
  return [...Object.entries(mediaSections).map(([section, media]) => bundle[section]?.[media.field]),
    bundle.lyrics?.customFont?.path, bundle.title?.footerCustomFont?.path].filter(Boolean);
}

const realPathIfAvailable = file => fs.realpath(file).catch(() => file);
const samePath = (first, second) => path.relative(first, second) === '';
const portablePath = value => value.split(path.sep).join('/');

function inside(folder, file) {
  const relative = path.relative(folder, file);
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative) ? relative : null;
}

async function portableMediaReference(file, realFile, folder, realFolder, label) {
  const home = homedir();
  const nativeFile = path.join(await fs.realpath(path.dirname(file)), path.basename(file));
  const roots = [[path.join(home, 'Dropbox'), '~/Dropbox/'], [path.join(home, 'Library', 'CloudStorage', 'Dropbox'), '~/Dropbox/'],
    [home, '~/']];
  for (const [root, prefix] of roots) {
    const relative = inside(root, file) || inside(await realPathIfAvailable(root), nativeFile);
    if (relative) return prefix + portablePath(relative);
  }
  const relative = path.relative(folder, file);
  if (!path.isAbsolute(relative) && samePath(await realPathIfAvailable(path.resolve(realFolder, relative)), realFile)) {
    return portablePath(relative);
  }
  const physicalRelative = path.relative(realFolder, nativeFile);
  if (!path.isAbsolute(physicalRelative)) return portablePath(physicalRelative);
  throw new Error('Save the preset and ' + label + ' on the same drive, include media files, or deselect the affected section.');
}

async function materializePortableAppearance(parsed, fonts, options = {}) {
  if (!parsed.parts) {
    return materializeSection(parsed, fonts, portableFont(parsed), await resolveSectionMedia(parsed.kind, parsed.style, options.source));
  }
  // Validate selected fonts and external media before writing any fonts to the profile.
  const parts = await Promise.all(selectedSections(Object.keys(parsed.parts), options.sections).map(async section => {
    const part = parsed.parts[section];
    const selected = includesFont(options.fonts, section) ? part : { ...part, requestedFont: false };
    return { section, part: selected, font: portableFont(selected), style: await resolveSectionMedia(section, part.style, options.source) };
  }));
  const style = {};
  let fontMissing = false;
  for (const { section, part, font, style: resolved } of parts) {
    const result = await materializeSection(part, fonts, font, resolved);
    style[section] = result.style;
    fontMissing ||= result.fontMissing;
  }
  return { name: parsed.name, style, fontMissing };
}

function presetStyle(kind, style) {
  const lyrics = kind === 'lyrics' ? style : kind === 'appearance' ? style.lyrics : null;
  if (lyrics) delete lyrics.presetName;
  return style;
}

function createAppearancePresets(directory, fonts) {
  const file = path.join(directory, 'appearance-presets.json');
  const lockPath = file + '.lock';
  let queued = Promise.resolve();
  const defaults = () => Object.fromEntries(fontSections.map(section => [section, readStyle(section, normalizers[section]())]));
  const empty = kind => ({ defaultStyle: kind === 'appearance' ? defaults() : readStyle(kind, normalizers[kind]()), presets: [] });

  function withLibrary(operation) {
    // Windows can reject the atomic replacement while this process still
    // has the old registry open for a category change or export.
    const result = queued.then(operation);
    queued = result.then(() => {}, () => {});
    return result;
  }

  function readLibrary(kind, library) {
    if (library == null) return empty(kind);
    const limit = kind === 'appearance' ? maxAppearancePresets : maxPresets;
    if (!Array.isArray(library.presets) || library.presets.length > limit) throw new Error();
    const ids = new Set(), names = new Set();
    const presets = library.presets.map(item => {
      const name = presetName(item.name);
      if (typeof item.id !== 'string' || !uuid.test(item.id) || ids.has(item.id) || names.has(nameKey(name))) throw new Error();
      ids.add(item.id);
      names.add(nameKey(name));
      return { id: item.id, name, style: presetStyle(kind, readStyle(kind, item.style)) };
    });
    const defaultStyle = readStyle(kind, library.defaultStyle);
    return { defaultStyle: kind === 'appearance' ? { ...defaults(), ...defaultStyle } : defaultStyle, presets };
  }

  function mergeLegacyLibraries(profile) {
    const library = empty('appearance');
    for (const section of fontSections) {
      const { defaultStyle, presets } = readLibrary(section, profile[section]);
      library.defaultStyle[section] = defaultStyle;
      for (const preset of presets) {
        const matching = library.presets.find(item => nameKey(item.name) === nameKey(preset.name));
        if (matching) matching.style[section] = preset.style;
        else {
          // Legacy libraries validated IDs independently. Keep the migrated ID stable until the first write.
          let id = preset.id;
          while (library.presets.some(item => item.id === id)) {
            const digest = hash(section + ':' + id + ':' + preset.name).slice(0, 32);
            id = digest.replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
          }
          library.presets.push({ ...preset, id, style: { [section]: preset.style } });
        }
      }
    }
    return library;
  }

  async function load() {
    try {
      const value = await readBoundedJson(file, maxRegistryBytes);
      if (![1, 2].includes(value?.version)) throw new Error();
      return {
        appearance: value.version === 1 ? mergeLegacyLibraries(value) : readLibrary('appearance', value.appearance),
        palette: readLibrary('palette', value.palette),
      };
    } catch (error) {
      if (error.code === 'ENOENT') return { appearance: empty('appearance'), palette: empty('palette') };
      throw new Error('KaraStudio could not read the saved appearance presets. Restore the preset library from a backup before editing it.', { cause: error });
    }
  }

  function view(kind, library) {
    return fontSections.includes(kind) ? {
      defaultStyle: library.defaultStyle[kind],
      presets: library.presets.filter(item => item.style[kind]).map(item => ({ ...item, style: item.style[kind] })),
    } : library;
  }

  async function mutate(kind, action) {
    normalizeKind(kind);
    return withLibrary(async () => {
      await fs.mkdir(directory, { recursive: true });
      const lock = await fs.open(lockPath, 'wx', 0o600).catch(error => {
        if (error.code === 'EEXIST') throw new Error('Appearance presets are being edited in another KaraStudio window. Try again.');
        throw error;
      });
      try {
        const libraries = await load();
        const result = await action(kind === 'palette' ? libraries.palette : libraries.appearance);
        const contents = JSON.stringify({ version: 2, ...libraries }, null, 2) + '\n';
        if (Buffer.byteLength(contents) > maxRegistryBytes) throw new Error('The appearance preset library is full.');
        await writeOutput(file, true, target => fs.writeFile(target, contents, { mode: 0o600 }));
        return result;
      } finally {
        await lock.close().finally(() => fs.rm(lockPath, { force: true }));
      }
    });
  }

  async function pinStyle(kind, value) {
    const style = readStyle(kind, value);
    if (kind === 'appearance') {
      // Both sections can point at the same font in the profile.
      for (const section of Object.keys(style)) style[section] = await pinStyle(section, style[section]);
      return style;
    }
    if (!fontSections.includes(kind)) return style;
    const [selection, asset] = fontFields(kind);
    if (style[asset]) {
      // Keep the selected font in the user's Studio library if the source
      // project or its extracted kit media is later moved or removed.
      if (style[selection] === 'custom') style[asset] = await fonts.add(style[asset].path);
      else delete style[asset];
    }
    return style;
  }

  function add(library, kind, name, style) {
    const limit = kind === 'palette' ? maxPresets : maxAppearancePresets;
    if (library.presets.length >= limit) throw new Error('The appearance preset library is full.');
    const preset = { id: randomUUID(), name, style };
    library.presets.push(preset);
    return preset;
  }

  function selected(library, id) {
    const item = library.presets.find(preset => preset.id === id);
    if (!item) throw new Error('Choose a saved appearance preset.');
    return item;
  }

  async function list(kind) {
    normalizeKind(kind);
    const libraries = await withLibrary(load);
    return view(kind, kind === 'palette' ? libraries.palette : libraries.appearance);
  }

  async function portableSection(kind, value, includeFont, mediaReference) {
    const style = { ...value };
    const media = mediaSections[kind];
    if (media && style[media.field] !== null) {
      // Store a reference only. Backdrops and animations may be hundreds of megabytes.
      style[media.field] = readMediaPath(await mediaReference(kind, media, style[media.field]), media, true);
    }
    if (!fontSections.includes(kind)) return { style };
    const [selection, asset] = fontFields(kind);
    const customFont = style[asset];
    delete style[asset];
    if (kind === 'lyrics') delete style.presetName;
    if (style[selection] !== 'custom' || !customFont) return { style };
    const { bytes } = await fontFile(customFont.path);
    return { style, font: {
      extension: path.extname(customFont.path).toLowerCase(), sha256: hash(bytes),
      ...(includeFont ? { data: bytes.toString('base64') } : {}),
    } };
  }

  async function readPortable(kind, source) {
    let value;
    try { value = await readPortableAppearanceFile(source); }
    catch (error) { throw new Error('Choose a valid KaraStudio appearance preset JSON file.', { cause: error }); }
    return { parsed: parsePortableAppearance(kind, value), revision: hash(JSON.stringify(value)) };
  }

  return {
    list,
    saveDefault({ kind, style }) {
      return mutate(kind, async library => {
        const normalized = await pinStyle(kind, style);
        if (fontSections.includes(kind)) library.defaultStyle[kind] = normalized;
        else if (kind === 'appearance') Object.assign(library.defaultStyle, normalized);
        else library.defaultStyle = normalized;
        return view(kind, library);
      });
    },
    save({ kind, id, name: rawName, style }) {
      return mutate(kind, async library => {
        const name = presetName(rawName);
        const sameName = library.presets.find(preset => nameKey(preset.name) === nameKey(name));
        const singleSection = fontSections.includes(kind);
        const joinExisting = !id && sameName && singleSection && !sameName.style[kind];
        if (sameName && sameName.id !== id && !joinExisting) {
          throw new Error('A preset with that name already exists. Select it to update it or enter a different name.');
        }
        const normalized = presetStyle(kind, await pinStyle(kind, style));
        const existing = id ? selected(library, id) : joinExisting ? sameName : null;
        const update = singleSection ? { [kind]: normalized } : normalized;
        const stored = existing ? Object.assign(existing, { name, style: kind === 'palette' ? update : { ...existing.style, ...update } })
          : add(library, kind, name, update);
        const projected = view(kind, library);
        return { library: projected, preset: selected(projected, stored.id) };
      });
    },
    async export(kind, id, destination, choice, overwrite = true) {
      const preset = selected(await list(kind), id);
      const portable = { schema: portableSchema, version: 1, kind, name: preset.name, style: preset.style };
      const bundle = kind === 'appearance' ? preset.style : { [kind]: preset.style };
      const output = path.resolve(destination);
      const folder = path.dirname(output);
      const realFolder = await fs.realpath(folder);
      const realOutput = await realPathIfAvailable(path.join(realFolder, path.basename(output)));
      const files = await Promise.all(referencedFiles(bundle).map(realPathIfAvailable));
      if (files.some(file => samePath(file, realOutput))) throw new Error('Choose a preset filename that does not overwrite a referenced media file or font.');
      let companion;
      const copies = new Map();
      async function mediaReference(section, media, file) {
        const source = await openMedia(media, file);
        const realFile = await fs.realpath(source);
        if (!choice?.includeMedia) return portableMediaReference(source, realFile, folder, realFolder, media.label);
        if (!companion) companion = await fs.mkdtemp(path.join(realFolder, 'karastudio-preset-media-'));
        // A title screen can reuse the same source as the song. Copy each source only once.
        const ext = path.extname(source).toLowerCase();
        const key = realFile + '\0' + ext;
        if (!copies.has(key)) {
          const filename = section + ext;
          await fs.copyFile(source, path.join(companion, filename), constants.COPYFILE_EXCL);
          copies.set(key, path.basename(companion) + '/' + filename);
        }
        return copies.get(key);
      }
      try {
        if (kind === 'appearance') {
          portable.version = 2;
          portable.style = {};
          for (const section of selectedSections(Object.keys(preset.style), choice?.sections)) {
            const { style, font } = await portableSection(section, preset.style[section], includesFont(choice?.fonts, section), mediaReference);
            portable.style[section] = style;
            if (font) (portable.fonts ??= {})[section] = font;
          }
        } else if (kind !== 'palette') {
          Object.assign(portable, await portableSection(kind, preset.style, choice !== false && choice?.includeFont !== false, mediaReference));
        }
        return await writeOutput(destination, overwrite, target => fs.writeFile(target, JSON.stringify(portable, null, 2) + '\n', { mode: 0o600 }));
      } catch (error) {
        if (companion) await fs.rm(companion, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
        throw error;
      }
    },
    async inspect(kind, source) {
      const { parsed, revision } = await readPortable(kind, source);
      if (kind !== 'appearance') {
        return { name: parsed.name, sections: [kind], fonts: parsed.requestedFont && parsed.font ? [kind] : [], revision };
      }
      return { name: parsed.name, sections: Object.keys(parsed.parts),
        fonts: Object.keys(parsed.parts).filter(section => parsed.parts[section].requestedFont && parsed.parts[section].font), revision };
    },
    async import(kind, source, options = {}) {
      const { parsed, revision } = await readPortable(kind, source);
      if (options.revision !== undefined && options.revision !== revision) throw new Error('The preset file changed. Choose it again before importing.');
      return mutate(kind, async library => {
        const skipFont = fontSections.includes(kind) && !includesFont(options.fonts, kind);
        const { name, style, fontMissing } = await materializePortableAppearance(
          skipFont ? { ...parsed, requestedFont: false } : parsed, fonts, { ...options, source });
        let importedName = name;
        for (let index = 2; library.presets.some(item => nameKey(item.name) === nameKey(importedName)); index++) {
          const suffix = ' (' + index + ')';
          importedName = name.slice(0, maxName - suffix.length) + suffix;
        }
        const appearance = presetStyle(kind, style);
        const stored = add(library, kind, importedName, fontSections.includes(kind) ? { [kind]: appearance } : appearance);
        const projected = view(kind, library);
        return { library: projected, preset: selected(projected, stored.id), fontMissing };
      });
    },
  };
}

module.exports = { createAppearancePresets, portableSchema, sections, fontSections, validateAppearanceAssets,
  readPortableAppearanceFile, parsePortableAppearance, materializePortableAppearance };
