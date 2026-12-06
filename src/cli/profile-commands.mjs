/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { lstat, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { defaultBrandPalette } from '../domain/brand-palette.ts';
import { defaultLyricStyle, lyricFonts } from '../domain/lyric-style.ts';
import { loadProject, projectRevision, saveProject } from '../domain/project-file.mjs';
import { resolveProjectMedia } from '../domain/project-media.mjs';
import { DEFAULT_STUDIO_SHORTCUTS, STUDIO_SHORTCUT_ACTIONS, parseStudioShortcuts } from '../domain/studio-shortcuts.ts';
import { defaultTitleCard } from '../domain/video-presentation.ts';
import appearance from '../main/appearance-presets.cjs';
import fonts from '../main/lyric-fonts.cjs';
import recent from '../main/recent-projects.cjs';
import recovery from '../main/recovery.cjs';
import operations from '../main/studio-operations.cjs';
import shortcuts from '../main/studio-shortcuts.cjs';
import { projectFile } from './project-commands.mjs';
import { applyProjectVisuals } from './project-visuals.mjs';

const defaultAppearance = { lyrics: defaultLyricStyle, title: defaultTitleCard, palette: defaultBrandPalette };
const profileSettingsFiles = ['appearance-presets.json', 'keybindings.json', 'settings.json', 'settings-defaults.json', 'recent-projects.json'];

export function desktopProfileDirectory(options = {}, {
  env = process.env, platform = process.platform, home = homedir(), cwd = process.cwd(),
} = {}) {
  const override = options.profile ?? env.KARASTUDIO_PROFILE;
  if (override !== undefined) {
    if (typeof override !== 'string' || !override.trim()) usage('Provide a KaraStudio profile directory.');
    return path.resolve(cwd, override);
  }
  let directory = path.join(home, '.config');
  if (platform === 'win32') directory = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  else if (platform === 'darwin') directory = path.join(home, 'Library', 'Application Support');
  else if (env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME)) directory = env.XDG_CONFIG_HOME;
  return path.join(directory, 'proper-karaoke-studio');
}

function usage(message) {
  throw Object.assign(new Error(message), { exitCode: 2 });
}

function count(args, expected, command) {
  if (args.positional.length !== expected) usage(`Use ${command} --help for its arguments.`);
}

function textOption(value, label) {
  if (typeof value !== 'string' || !value.trim()) usage(`Provide ${label}.`);
  return value;
}

async function existingPath(file) {
  try { return await realpath(file); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return path.join(await realpath(path.dirname(file)).catch(() => path.dirname(file)), path.basename(file));
  }
}

function pathKey(file) {
  return process.platform === 'win32' ? file.toLowerCase() : file;
}

async function outputPath(value, directory, overwrite = false) {
  const file = path.resolve(textOption(value, '--output'));
  const resolved = pathKey(await existingPath(file));
  const protectedPaths = await Promise.all(profileSettingsFiles.map(name => existingPath(path.join(directory, name))));
  if (protectedPaths.some(protectedPath => pathKey(protectedPath) === resolved)) usage('Choose an output file outside the application’s configuration files.');
  if (!overwrite && await lstat(file).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  })) throw Object.assign(new Error(`Output already exists: ${file}`), { code: 'EEXIST' });
  return file;
}

function selectedPreset(library, selector) {
  const key = selector.trim().normalize('NFC').toLowerCase();
  const preset = library.presets.find(item => item.id === key) ?? library.presets.find(item => item.name.toLowerCase() === key);
  if (!preset) throw new Error(`No appearance preset matches “${selector}”.`);
  return preset;
}

function projectStyle(project, kind) {
  return kind === 'lyrics' ? project.lyricStyle : project.videoPresentation.titleCard;
}

async function readPresetStyle(kind, args, profile, options) {
  if (args.options.file !== undefined) {
    const file = path.resolve(textOption(args.options.file, '--file'));
    if (kind === 'palette') return appearance.readPortableAppearanceFile(file);
    const styleFile = kind === 'lyrics' ? file : undefined;
    const presentationFile = kind === 'title' ? file : undefined;
    const styled = await applyProjectVisuals({}, { styleFile, presentationFile, fontDirectory: profile.fontDirectory, ffmpegPath: options.ffmpegPath });
    return projectStyle(styled, kind);
  }
  if (kind === 'palette') usage('Provide --file with a JSON object containing a colors array.');
  const project = await loadProject(projectFile(args), { fontRoots: [profile.fontDirectory] });
  return projectStyle(project, kind);
}

async function presetCommand(action, args, profile, options) {
  const [kind, selector] = args.positional;
  if (!Object.hasOwn(defaultAppearance, kind)) usage('Choose a preset kind: lyrics, title, or palette.');
  const store = appearance.createAppearancePresets(profile.directory, profile.fonts);
  if (action === 'list') {
    count(args, 1, 'presets list');
    return { kind, ...await store.list(kind) };
  }
  if (action === 'import') {
    count(args, 2, 'presets import');
    const { preset, fontMissing } = await store.import(kind, path.resolve(selector));
    return { kind, preset, fontMissing };
  }
  if (action === 'save') {
    count(args, 2, 'presets save');
    const id = args.options.update ? selectedPreset(await store.list(kind), selector).id : undefined;
    const style = await readPresetStyle(kind, args, profile, options);
    const { preset } = await store.save({ kind, id, name: selector, style });
    return { kind, preset };
  }
  const library = await store.list(kind);
  if (action === 'default') {
    count(args, 1, 'presets default');
    const { preset, file, 'from-project': fromProject, reset } = args.options;
    if ([preset !== undefined, file !== undefined, fromProject, reset].filter(Boolean).length > 1) {
      usage('Choose one of --preset, --file, --from-project, or --reset.');
    }
    if (preset === undefined && file === undefined && !fromProject && !reset) return { kind, defaultStyle: library.defaultStyle };
    const style = reset ? defaultAppearance[kind] : preset !== undefined
      ? selectedPreset(library, textOption(preset, '--preset')).style : await readPresetStyle(kind, args, profile, options);
    return { kind, defaultStyle: (await store.saveDefault({ kind, style })).defaultStyle };
  }
  if (action === 'export') {
    count(args, 2, 'presets export');
    const preset = selectedPreset(library, selector);
    const overwrite = args.options.force === true;
    const output = await outputPath(args.options.output, profile.directory, overwrite);
    const fontPath = preset.style.customFont?.path ?? preset.style.footerCustomFont?.path;
    if (fontPath && pathKey(await existingPath(output)) === pathKey(await existingPath(fontPath))) usage('Choose an output different from the preset’s font file.');
    await store.export(kind, preset.id, output, args.options['no-font'] !== true, overwrite);
    return { kind, name: preset.name, output };
  }
  if (action !== 'apply') usage('Choose a supported presets command.');
  if (args.positional.length > 2) usage('Use presets apply --help for its arguments.');
  const preset = selector === undefined ? null : selectedPreset(library, selector);
  const name = preset?.name ?? 'Default';
  const selectedStyle = preset?.style ?? library.defaultStyle;
  if (kind === 'palette') return { kind, name, colors: selectedStyle.colors };
  const file = projectFile(args);
  const project = await loadProject(file, { fontRoots: [profile.fontDirectory] });
  const style = kind === 'lyrics' && preset ? { ...selectedStyle, presetName: name } : selectedStyle;
  const updated = kind === 'lyrics' ? { ...project, lyricStyle: style } :
    { ...project, videoPresentation: { ...project.videoPresentation, titleCard: style } };
  const saved = await saveProject(file, updated, { expectedRevision: projectRevision(project) });
  return { kind, name, projectPath: file, style: projectStyle(saved, kind) };
}

async function recoveryCommand(action, args, profile) {
  const directory = path.join(profile.directory, 'recovery');
  const store = recovery.createRecoveryStore(directory);
  if (action === 'list') {
    count(args, 0, 'recovery list');
    return { entries: await store.list() };
  }
  count(args, 1, `recovery ${action}`);
  const [id] = args.positional;
  const draft = await store.get(id);
  if (!draft) throw new Error('Recovery draft is unavailable. Use recovery list to see drafts from closed sessions.');
  if (action === 'discard') {
    await store.discard(id);
    return { id, discarded: true };
  }
  if (action !== 'restore') usage('Choose a supported recovery command.');
  const output = await outputPath(args.options.output, profile.directory);
  const draftOutput = draft.lyricsDraft === null ? null :
    await outputPath(args.options['draft-output'] ?? `${output}.lyrics-draft.txt`, profile.directory);
  if (!draftOutput && args.options['draft-output'] !== undefined) usage('This recovery entry has no unfinished lyric text.');
  if (draftOutput && pathKey(await existingPath(draftOutput)) === pathKey(await existingPath(output))) {
    usage('Choose different outputs for the restored project and lyric text.');
  }
  const origin = draft.origin?.file ?? path.join(directory, `${id}.json`);
  const project = await resolveProjectMedia(draft.project, origin, { fontRoots: [profile.fontDirectory] });
  if (draftOutput) await operations.writeOutput(draftOutput, false, file => writeFile(file, draft.lyricsDraft, { mode: 0o600 }));
  try {
    await saveProject(output, project, { createOnly: true });
  } catch (error) {
    if (!draftOutput) throw error;
    throw new Error(`${error.message} Draft lyric text was recovered to ${draftOutput}.`, { cause: error });
  }
  // Retain the original recovery entry until the user explicitly discards it.
  return { id, projectPath: output, ...(draftOutput ? { draftOutput } : {}) };
}

function shortcutCommand(action, args, profile) {
  const store = shortcuts.createStudioShortcuts(path.join(profile.directory, 'keybindings.json'));
  const [id, ...bindings] = args.positional;
  if (action === 'list') {
    count(args, 0, 'shortcuts list');
    return store.get();
  }
  if (action === 'reset' && !id) return store.save(DEFAULT_STUDIO_SHORTCUTS);
  if (!STUDIO_SHORTCUT_ACTIONS.some(entry => entry.id === id)) usage('Choose a known shortcut action. Use shortcuts list to see action IDs.');
  if (action === 'reset') count(args, 1, 'shortcuts reset');
  else if (action !== 'set') usage('Choose a supported shortcuts command.');
  try {
    return store.update(current => {
      try { return parseStudioShortcuts({ ...current, [id]: action === 'reset' ? DEFAULT_STUDIO_SHORTCUTS[id] : bindings }); }
      catch (error) { usage(error.message); }
    });
  } catch (error) {
    if (error.exitCode || error.code || error.cause) throw error;
    throw Object.assign(new Error('Could not read keybindings.json. Use shortcuts list for details or shortcuts reset to restore defaults.'), { exitCode: 78 });
  }
}

export async function profileCommand(group, action, args, context = {}) {
  const directory = desktopProfileDirectory(args.options, context);
  const fontDirectory = path.join(directory, 'lyric-fonts');
  const profile = { directory, fontDirectory, fonts: fonts.createFontLibrary(fontDirectory) };
  switch (group) {
    case 'fonts':
      if (action === 'list') {
        count(args, 0, 'fonts list');
        return { bundled: Object.entries(lyricFonts).map(([id, { label }]) => ({ id, label })), custom: await profile.fonts.list() };
      }
      count(args, 1, 'fonts import');
      return profile.fonts.add(path.resolve(args.positional[0]));
    case 'presets': return presetCommand(action, args, profile, context);
    case 'recent': {
      count(args, 0, `recent ${action}`);
      const store = recent.createRecentProjects(path.join(directory, 'recent-projects.json'));
      return { projects: action === 'clear' ? store.clear() : store.list() };
    }
    case 'recovery': return recoveryCommand(action, args, profile);
    case 'shortcuts': return shortcutCommand(action, args, profile);
    default: usage('Choose a supported profile command.');
  }
}
