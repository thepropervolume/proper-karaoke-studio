const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { normalizeLyricStyle } = require('../domain/lyric-style.ts');
const { maxBrandColors, normalizeBrandPalette, normalizeHexColor } = require('../domain/brand-palette.ts');
const { normalizeTitleCard } = require('../domain/video-presentation.ts');
const { FONT_EXTENSIONS, fontFile, fontLimit, readFontMetadata } = require('./lyric-fonts.cjs');
const { writeOutput } = require('./studio-operations.cjs');

const portableSchema = 'com.thepropervolume.karaoke-studio.appearance-preset';
const sections = ['lyrics', 'title'];
const normalizers = { lyrics: normalizeLyricStyle, title: normalizeTitleCard, palette: normalizeBrandPalette };
const maxRegistryBytes = 1024 * 1024;
const maxPresetBytes = Math.ceil(fontLimit / 3) * 4 * sections.length + 16 * 1024;
const maxPresets = 100;
// Both legacy libraries could already be full before merging them.
const maxAppearancePresets = maxPresets * sections.length;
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

function readStyle(kind, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The appearance settings are invalid.');
  if (kind === 'appearance') {
    const bundle = Object.fromEntries(sections.filter(section => Object.hasOwn(value, section))
      .map(section => [section, readStyle(section, value[section])]));
    if (!Object.keys(bundle).length) throw new Error('Choose at least one appearance section.');
    return bundle;
  }
  if (kind === 'palette' && (!Array.isArray(value.colors) || value.colors.length > maxBrandColors || value.colors.some(color => !normalizeHexColor(color)))) {
    throw new Error(`Choose up to ${maxBrandColors} brand colors in hexadecimal format.`);
  }
  const style = normalizers[kind](value);
  if (kind === 'title') {
    delete style.title;
    delete style.subtitle;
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
  const style = readStyle(kind, value);
  if (kind === 'palette') return { name, style, requestedFont: false };
  if (kind === 'lyrics') style.presetName = name;
  const [selection, asset] = fontFields(kind);
  const requestedFont = value[selection] === 'custom';
  delete style[asset];
  if (requestedFont) style[selection] = kind === 'title' ? 'lyrics' : 'sans';
  if (kind === 'title') {
    style.backgroundPath = null;
    if (style.backgroundSource === 'custom') style.backgroundSource = 'song';
  }
  return { name, style, selection, asset, requestedFont, font };
}

function parsePortableAppearance(kind, value) {
  normalizeKind(kind);
  if (value?.schema === portableSchema) {
    if (value.version === 1 && value.kind === kind && kind !== 'appearance') {
      return parsePortableSection(kind, presetName(value.name), value.style, value.font);
    }
    if (value.version === 1 && kind === 'appearance' && sections.includes(value.kind)) {
      const name = presetName(value.name);
      return { name, parts: { [value.kind]: parsePortableSection(value.kind, name, value.style, value.font) } };
    }
    if (value.version === 2 && value.kind === 'appearance' && kind !== 'palette') {
      const name = presetName(value.name);
      readStyle('appearance', value.style);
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
  if (!Array.isArray(choice) || choice.some(item => !sections.includes(item))) throw new Error('Choose from the available preset fonts.');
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

async function materializeSection(parsed, fonts, font) {
  const { name, selection, asset, requestedFont } = parsed;
  const style = { ...parsed.style };
  if (font?.bytes && !fonts) throw new Error('Choose a font directory for the embedded preset font.');
  const customFont = font?.bytes ? await fonts.importBytes(font.bytes, font.extension)
    : font && await fonts?.findByHash(font.sha256, font.extension);
  if (customFont) {
    style[selection] = 'custom';
    style[asset] = customFont;
  }
  return { name, style, fontMissing: requestedFont && !customFont };
}

async function materializePortableAppearance(parsed, fonts, options = {}) {
  if (!parsed.parts) return materializeSection(parsed, fonts, portableFont(parsed));
  // Validate all selected fonts before writing any of them to the profile.
  const parts = selectedSections(Object.keys(parsed.parts), options.sections).map(section => {
    const part = parsed.parts[section];
    const selected = includesFont(options.fonts, section) ? part : { ...part, requestedFont: false };
    return { section, part: selected, font: portableFont(selected) };
  });
  const style = {};
  let fontMissing = false;
  for (const { section, part, font } of parts) {
    const result = await materializeSection(part, fonts, font);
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
  const defaults = () => Object.fromEntries(sections.map(section => [section, readStyle(section, normalizers[section]())]));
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
    for (const section of sections) {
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
    return sections.includes(kind) ? {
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
    if (kind === 'palette') return style;
    if (kind === 'appearance') {
      // Both sections can point at the same font in the profile.
      for (const section of Object.keys(style)) style[section] = await pinStyle(section, style[section]);
      return style;
    }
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

  async function portableSection(kind, value, includeFont) {
    const [selection, asset] = fontFields(kind);
    const { [asset]: customFont, ...style } = value;
    if (kind === 'lyrics') delete style.presetName;
    if (kind === 'title') {
      // Media files stay with the project. A portable preset inherits the song backdrop instead.
      delete style.backgroundPath;
      if (style.backgroundSource === 'custom') style.backgroundSource = 'song';
    }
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
        if (sections.includes(kind)) library.defaultStyle[kind] = normalized;
        else if (kind === 'appearance') Object.assign(library.defaultStyle, normalized);
        else library.defaultStyle = normalized;
        return view(kind, library);
      });
    },
    save({ kind, id, name: rawName, style }) {
      return mutate(kind, async library => {
        const name = presetName(rawName);
        const sameName = library.presets.find(preset => nameKey(preset.name) === nameKey(name));
        const singleSection = sections.includes(kind);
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
      if (kind === 'appearance') {
        portable.version = 2;
        portable.style = {};
        for (const section of selectedSections(Object.keys(preset.style), choice?.sections)) {
          const { style, font } = await portableSection(section, preset.style[section], includesFont(choice?.fonts, section));
          portable.style[section] = style;
          if (font) (portable.fonts ??= {})[section] = font;
        }
      } else if (kind !== 'palette') {
        Object.assign(portable, await portableSection(kind, preset.style, choice !== false));
      }
      return writeOutput(destination, overwrite, target => fs.writeFile(target, JSON.stringify(portable, null, 2) + '\n', { mode: 0o600 }));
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
        const skipFont = sections.includes(kind) && !includesFont(options.fonts, kind);
        const { name, style, fontMissing } = await materializePortableAppearance(skipFont ? { ...parsed, requestedFont: false } : parsed, fonts, options);
        let importedName = name;
        for (let index = 2; library.presets.some(item => nameKey(item.name) === nameKey(importedName)); index++) {
          const suffix = ' (' + index + ')';
          importedName = name.slice(0, maxName - suffix.length) + suffix;
        }
        const appearance = presetStyle(kind, style);
        const stored = add(library, kind, importedName, sections.includes(kind) ? { [kind]: appearance } : appearance);
        const projected = view(kind, library);
        return { library: projected, preset: selected(projected, stored.id), fontMissing };
      });
    },
  };
}

module.exports = { createAppearancePresets, portableSchema, readPortableAppearanceFile, parsePortableAppearance, materializePortableAppearance };
