import { presetVideoOptions, readAudioSections } from '../domain/production-settings.ts';
import { dirname, resolve } from 'node:path';
import { normalizeHexColor } from '../domain/brand-palette.ts';
import { applyLyricAppearance, defaultLyricStyle, normalizeLyricStyle, safeFontFamily } from '../domain/lyric-style.ts';
import { normalizeSingerColors, singerSlots } from '../domain/singers.ts';
import {
  defaultVideoPresentation, normalizeVideoPresentation,
  TITLE_BACKGROUND_EXTENSIONS, VIDEO_ANIMATION_EXTENSIONS, VIDEO_LOGO_EXTENSIONS,
} from '../domain/video-presentation.ts';
import fonts from '../main/lyric-fonts.cjs';
import appearance from '../main/appearance-presets.cjs';
import operations from '../main/studio-operations.cjs';
import { loadProject, projectRevision, saveProject } from '../domain/project-file.mjs';
import { projectFile } from './project-commands.mjs';

const emptyFont = { path: '', family: '', exportName: '' };
const visualSettings = {
  style: {
    property: 'lyricStyle',
    defaults: { ...defaultLyricStyle, customFont: emptyFont, presetName: '', singerColors: [] },
    normalize: normalizeLyricStyle,
  },
  presentation: {
    property: 'videoPresentation',
    defaults: { ...defaultVideoPresentation, titleCard: { ...defaultVideoPresentation.titleCard, footerCustomFont: emptyFont } },
    normalize: normalizeVideoPresentation,
  },
};
const mediaFields = {
  'presentation.openingAudio.path': operations.AUDIO_EXTENSIONS,
  'presentation.logo.path': new Set(VIDEO_LOGO_EXTENSIONS),
  'presentation.openingAnimation.path': new Set(VIDEO_ANIMATION_EXTENSIONS),
  'presentation.closingAnimation.path': new Set(VIDEO_ANIMATION_EXTENSIONS),
  'presentation.titleCard.backgroundPath': new Set(TITLE_BACKGROUND_EXTENSIONS),
};
const fontFields = {
  'style.customFont': 'font',
  'presentation.titleCard.footerCustomFont': 'footerFont',
};
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isColor = key => key.endsWith('Color');
const legacyLogoMargins = new Map([['offsetX', 'marginX'], ['offsetY', 'marginY']]);

async function visualPath(value, folder, label, extensions) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f]/u.test(value)) throw new Error(`${label} must be a local media path.`);
  try { return await operations.localFile(resolve(folder, value), extensions); }
  catch (error) { throw new Error(`${label} could not use "${value}". ${error.message}`, { cause: error }); }
}

function singerColorPatch(value) {
  if (!Array.isArray(value) || value.length > singerSlots.length || value.some(slot => slot !== null
    && (!isObject(slot) || Object.entries(slot).some(([key, color]) => !['color', 'upcomingColor'].includes(key)
      || !normalizeHexColor(color, true))))) {
    throw new Error('Set singerColors to up to four indexed color objects or null slots. Use color, upcomingColor, or both.');
  }
  return normalizeSingerColors(value);
}

async function validatePatch(defaults, patch, prefix, folder) {
  if (!isObject(patch)) throw new Error(`${prefix} must be a JSON object.`);
  const result = {};
  for (const [field, value] of Object.entries(patch)) {
    const name = prefix === 'presentation.logo' ? legacyLogoMargins.get(field) ?? field : field;
    if (name !== field && Object.hasOwn(patch, name)) continue;
    const key = `${prefix}.${name}`;
    if (!Object.hasOwn(defaults, name)) throw new Error(`Unknown visual setting: ${key}.`);
    const expected = defaults[name];
    if (key === 'style.singerColors') {
      result[name] = singerColorPatch(value);
    } else if (Object.hasOwn(mediaFields, key)) {
      result[name] = value === null ? null : await visualPath(value, folder, key, mediaFields[key]);
    } else if (Object.hasOwn(fontFields, key) && value === null) {
      result[name] = null;
    } else if (isObject(expected)) {
      result[name] = await validatePatch(expected, value, key, folder);
    } else if (Object.hasOwn(fontFields, prefix) && name === 'path') {
      result[name] = await visualPath(value, folder, key, fonts.FONT_EXTENSIONS);
    } else if (isColor(name)) {
      const color = normalizeHexColor(value, true);
      if (!color) throw new Error(`${key} must be a hex color such as #109dd9.`);
      result[name] = color;
    } else {
      if (typeof value !== typeof expected || typeof value === 'number' && !Number.isFinite(value)) {
        throw new Error(`${key} must be a ${typeof expected}.`);
      }
      result[name] = value;
    }
  }
  return result;
}

function mergePatch(base, patch) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    merged[key] = isObject(value) ? mergePatch(merged[key], value) : value;
  }
  return merged;
}

function parseAssignments(action, assignments) {
  const result = {};
  for (const assignment of assignments) {
    const equals = assignment.indexOf('=');
    if (equals < 1) throw new Error('Each --set needs a field=value pair.');
    const name = assignment.slice(0, equals);
    const parts = name.split('.');
    let defaults = visualSettings[action].defaults, container = result;
    for (const part of parts.slice(0, -1)) {
      if (!Object.hasOwn(defaults, part) || !isObject(defaults[part])) throw new Error(`Unknown visual setting: ${action}.${name}.`);
      defaults = defaults[part];
      if (!isObject(container[part])) container[part] = {};
      container = container[part];
    }
    const field = parts.at(-1);
    const last = action === 'presentation' && parts.length === 2 && parts[0] === 'logo'
      ? legacyLogoMargins.get(field) ?? field : field;
    if (!Object.hasOwn(defaults, last)) throw new Error(`Unknown visual setting: ${action}.${name}.`);
    const expected = defaults[last], raw = assignment.slice(equals + 1);
    const useText = typeof expected === 'string' || Object.hasOwn(mediaFields, `${action}.${name}`) && raw !== 'null';
    if (useText) container[last] = raw;
    else {
      try { container[last] = JSON.parse(raw); }
      catch (error) { throw new Error(`Use a JSON value for ${action}.${name}.`, { cause: error }); }
      if (isObject(container[last])) throw new Error(`Set a field inside ${action}.${name}, or use --file.`);
    }
  }
  return result;
}

async function resolveFont(options, patch, prefix, asset) {
  const selection = fontFields[`${prefix}.${asset}`];
  if (patch[asset]?.path) {
    options[asset] = await fonts.describeLyricFont(patch[asset].path);
    if (!Object.hasOwn(patch, selection)) options[selection] = 'custom';
  }
  if (patch[asset] === null && !Object.hasOwn(patch, selection)) options[selection] = prefix === 'style' ? 'sans' : 'serif';
  if (options[selection] === 'custom' && !options[asset]?.path) throw new Error(`Set ${prefix}.${asset}.path to use a custom font.`);
  for (const field of ['family', 'exportName']) {
    if (patch[asset]?.[field] !== undefined && !safeFontFamily(patch[asset][field])) {
      throw new Error(`Invalid ${prefix}.${asset}.${field}.`);
    }
  }
}

function checkNormalized(patch, normalized, prefix) {
  for (const [key, value] of Object.entries(patch)) {
    const name = `${prefix}.${key}`;
    // The font file defines its family.
    if (Object.hasOwn(fontFields, name)) continue;
    if (isObject(value)) checkNormalized(value, normalized[key], name);
    else if (name === 'style.singerColors' ? JSON.stringify(value) !== JSON.stringify(normalized[key])
      : value !== (name === 'style.presetName' ? normalized[key] ?? '' : normalized[key])) {
      throw new Error(`Unsupported value for ${name}: ${JSON.stringify(value)}.`);
    }
  }
}

async function preparePresentation(updated, patch, ffmpegPath) {
  const title = updated.titleCard, titlePatch = patch.titleCard ?? {};
  if (title.minDuration > title.maxDuration) throw new Error('titleCard.minDuration cannot exceed titleCard.maxDuration.');
  if (titlePatch.backgroundColor?.length === 9 && !Object.hasOwn(titlePatch, 'backgroundOpacity')) title.backgroundOpacity = 1;
  if (Object.hasOwn(titlePatch, 'backgroundPath') && !Object.hasOwn(titlePatch, 'backgroundSource')) {
    title.backgroundSource = title.backgroundPath ? 'custom' : 'song';
  }
  if (Object.hasOwn(titlePatch, 'backgroundSource') && title.backgroundSource === 'custom' && !title.backgroundPath) {
    throw new Error('Set presentation.titleCard.backgroundPath to use a custom backdrop.');
  }
  await resolveFont(title, titlePatch, 'presentation.titleCard', 'footerCustomFont');
  for (const kind of ['openingAnimation', 'closingAnimation']) {
    if (updated[kind].minSpeed > updated[kind].maxSpeed) throw new Error(`${kind}.minSpeed cannot exceed ${kind}.maxSpeed.`);
    if (patch[kind] && Object.hasOwn(patch[kind], 'path') && !Object.hasOwn(patch[kind], 'duration')) {
      const animation = updated[kind];
      animation.duration = animation.path ? (await operations.probeVideoAnimation(animation.path, ffmpegPath)).duration : 0;
    }
  }
}

function presetFontLibrary(directory, legacyDirectory) {
  const library = directory && fonts.createFontLibrary(resolve(directory));
  const legacy = legacyDirectory && fonts.createFontLibrary(resolve(legacyDirectory));
  if (!library || !legacy) return library ?? legacy;
  return {
    importBytes: library.importBytes,
    findByHash: async (...args) => await library.findByHash(...args) ?? legacy.findByHash(...args),
  };
}

async function filePatchFor(action, defaults, file, fontLibrary) {
  if (!file.trim()) throw new Error('Provide a path to the JSON visual settings file.');
  const source = resolve(file);
  let value;
  try { value = await appearance.readPortableAppearanceFile(source); }
  catch (error) { throw new Error(`Could not read visual settings from "${file}". ${error.message}`, { cause: error }); }
  if (value?.schema !== appearance.portableSchema) return validatePatch(defaults, value, action, dirname(source));

  const preset = appearance.parsePortableAppearance(action === 'style' ? 'lyrics' : 'title', value);
  const { style, fontMissing } = await appearance.materializePortableAppearance(preset, fontLibrary, { source });
  if (fontMissing) throw new Error('The preset font is unavailable. Export the preset with Include Font, then try again.');
  return action === 'style' ? style : { titleCard: style };
}

export async function readAppearanceBundle(file, fontDirectory, { includeBackdrop = true, legacyFontDirectory } = {}) {
  const source = resolve(file);
  const value = await appearance.readPortableAppearanceFile(source);
  const library = presetFontLibrary(fontDirectory, legacyFontDirectory);
  const preset = appearance.parsePortableAppearance('appearance', value);
  const sections = Object.keys(preset.parts).filter(section => includeBackdrop || section !== 'backdrop');
  if (!sections.length) return {};
  const { style, fontMissing } = await appearance.materializePortableAppearance(preset, library, { source, sections });
  if (fontMissing) throw new Error('The preset font is unavailable. Export the preset with its custom fonts, then try again.');
  return style;
}

export function applyAppearanceBundle(project, {
  lyrics, title, backdrop, logo, openingAnimation, closingAnimation, openingAudio, palette, ...production
}, presetName) {
  const updated = { ...project };
  if (production.videoResolution || production.videoQuality || production.lyricOffset)
    updated.videoExportOptions = presetVideoOptions(production, project.videoExportOptions);
  const audio = readAudioSections(production);
  if (Object.keys(audio).length) updated.audioSettings = { ...project.audioSettings, ...audio };
  if (lyrics) updated.lyricStyle = applyLyricAppearance(project.lyricStyle, presetName ? { ...lyrics, presetName } : lyrics);
  if (palette) updated.brandPalette = palette;
  if (backdrop) {
    updated.backgroundPath = backdrop.backgroundPath;
    updated.backgroundLoop = backdrop.backgroundLoop;
  }
  if (title || logo || openingAnimation || closingAnimation || openingAudio) {
    const current = project.videoPresentation?.titleCard;
    updated.videoPresentation = normalizeVideoPresentation({
      ...project.videoPresentation,
      ...(title && { titleCard: { ...title, title: current?.title, subtitle: current?.subtitle } }),
      ...(logo && { logo }),
      ...(openingAnimation && { openingAnimation }),
      ...(openingAudio && { openingAudio }),
      ...(closingAnimation && { closingAnimation }),
    });
  }
  return updated;
}

async function visualPatch(action, project, file, assignments = [], ffmpegPath = 'ffmpeg', fontLibrary) {
  const { property, defaults, normalize } = visualSettings[action];
  const current = normalize(project[property]);
  if (file === undefined && !assignments.length) return current;
  const directPatch = await validatePatch(defaults, parseAssignments(action, assignments), action, process.cwd());
  const filePatch = file === undefined ? {} : await filePatchFor(action, defaults, file, fontLibrary);
  const patch = mergePatch(filePatch, directPatch);
  const updated = mergePatch(current, patch);
  if (action === 'style') await resolveFont(updated, patch, 'style', 'customFont');
  else await preparePresentation(updated, patch, ffmpegPath);
  const normalized = normalize(updated);
  checkNormalized(patch, normalized, action);
  return normalized;
}

export async function applyProjectVisuals(project, {
  appearanceFile, presentationFile, styleFile, ffmpegPath, fontDirectory, legacyFontDirectory, includePresetBackdrop,
} = {}) {
  const styled = appearanceFile === undefined ? project :
    applyAppearanceBundle(project, await readAppearanceBundle(appearanceFile, fontDirectory, {
      includeBackdrop: includePresetBackdrop, legacyFontDirectory,
    }));
  const fontLibrary = presetFontLibrary(fontDirectory, legacyFontDirectory);
  const [videoPresentation, lyricStyle] = await Promise.all([
    visualPatch('presentation', styled, presentationFile, [], ffmpegPath, fontLibrary),
    visualPatch('style', styled, styleFile, [], ffmpegPath, fontLibrary),
  ]);
  return { ...styled, videoPresentation, lyricStyle };
}

export async function projectVisuals(action, args, ffmpegPath, fontDirectory) {
  if (args.positional.length) throw Object.assign(new Error(`Use project ${action} --help for its arguments.`), { exitCode: 2 });
  const projectPath = projectFile(args), project = await loadProject(projectPath);
  const { property } = visualSettings[action];
  const { file, set: settings = [] } = args.options;
  const value = await visualPatch(action, project, file, settings, args.options.ffmpeg || ffmpegPath, presetFontLibrary(fontDirectory));
  if (file !== undefined || settings.length) {
    const saved = await saveProject(projectPath, { ...project, [property]: value }, { expectedRevision: projectRevision(project) });
    return { projectPath, [action]: saved[property] };
  }
  return { projectPath, [action]: value };
}
