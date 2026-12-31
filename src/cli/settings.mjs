import { readAudioSections } from '../domain/production-settings.ts';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { alignmentLanguageFor, isAlignmentEngine } from '../domain/alignment-engines.ts';
import { defaultProjectFile } from '../domain/project-filename.mjs';
import operations from '../main/studio-operations.cjs';
import sessionPreferences from '../main/session-preferences.cjs';

const { defaultSettings, separationDefaults, validateSettings } = operations;
const profileFolder = 'tpv-karaoke-studio-cli';
const projectSettingsName = '.karastudiorc.json';
const maxConfigSize = 64 * 1024;
const descriptions = {
  resolution: 'Video resolution (720p, 1080p or 4k).',
  quality: 'Video quality (standard, high or maximum).',
  lyricOffsetMs: 'Signed lyric offset in milliseconds.',
  ffmpegPath: 'FFmpeg executable used for audio and video.',
  separatorAdapter: 'Default stem-separation engine.',
  separatorExecutable: 'Executable for the selected local stem separator.',
  separatorModel: 'Model for the selected stem separator.',
  lyricAlignerExecutable: 'Python executable override for local lyric alignment.',
  alignmentEngine: 'Default AI Sync engine.',
  alignmentLanguage: 'Language passed to the selected alignment engine.',
  lyricFormat: 'Minimum, target, and maximum lyric line lengths as a JSON object.',
  syllableMarker: 'Syllable split marker for desktop lyric entry. CLI lyric input uses slash notation.',
  uvrModelsPath: 'Absolute path to an additional Ultimate Vocal Remover model folder.',
  ensembleModels: 'Up to three extra separator model IDs as a JSON array.',
  backingModel: 'Optional model ID for the backing-vocal pass.',
  notifications: 'Desktop export notifications: all, errors or off.',
  updateMode: 'Update preference: notify, download, install, or off. Toggle switches between off and notify.',
};
export const settingsKeys = Object.keys(descriptions);

// A project may be shared by someone else. Do not load paths, executables, or model files from it.
const projectKeys = new Set(['resolution', 'quality', 'lyricOffsetMs', 'syllableMarker', 'separatorAdapter', 'alignmentEngine', 'alignmentLanguage', 'lyricFormat']);
const jsonKeys = new Set(['lyricFormat', 'ensembleModels']);
const optionNames = {
  ffmpegPath: 'ffmpeg',
  separatorAdapter: 'adapter',
  separatorExecutable: 'executable',
  separatorModel: 'model',
  lyricAlignerExecutable: 'python',
  alignmentEngine: 'engine',
  alignmentLanguage: 'language',
};

const environmentName = key => 'KARASTUDIO_' + key.replace(/[A-Z]/g, letter => '_' + letter).toUpperCase();

function failure(message, exitCode = 78) {
  return Object.assign(new Error(message), { exitCode });
}

export function settingsFile(options = {}, {
  env = process.env, platform = process.platform, cwd = process.cwd(), home = homedir(),
} = {}) {
  const override = options.settings || env.KARASTUDIO_SETTINGS;
  if (override) return path.resolve(cwd, override);
  let directory = path.join(home, '.config');
  if (platform === 'win32') directory = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  else if (platform === 'darwin') directory = path.join(home, 'Library', 'Application Support');
  else if (env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME)) directory = env.XDG_CONFIG_HOME;
  // The legacy folder name preserves profiles installed with earlier command names.
  return path.join(directory, profileFolder, 'settings.json');
}

function readConfig(file, label, required = false) {
  let contents;
  try {
    const info = statSync(file);
    if (!info.isFile() || info.size > maxConfigSize) {
      throw failure(`${label} must be a regular JSON file up to 64 KiB (${file}).`);
    }
    contents = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.exitCode) throw error;
    if (error.code === 'ENOENT' && !required) return null;
    if (error.code === 'ENOENT') throw failure(`${label} was not found (${file}).`, 66);
    throw failure(`Could not read ${label.toLowerCase()} (${file}).`);
  }

  try {
    const config = JSON.parse(contents.replace(/^\uFEFF/, ''));
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error();
    return config;
  } catch {
    // JSON.parse errors can quote part of the file, including a credential pasted there by mistake.
    throw failure(`${label} must contain a JSON object (${file}).`);
  }
}

function configValues(config, keys, label) {
  const values = Object.entries(config ?? {});
  if (values.some(([key]) => !keys.includes(key))) {
    throw failure(`${label} contains unsupported settings. Allowed settings are ${keys.join(', ')}.`);
  }
  return Object.fromEntries(values);
}

function inputValue(key, value, label, exitCode) {
  if (key === 'lyricOffsetMs') {
    if (!/^[+-]?\d+$/.test(value)) throw failure(label + ' requires a whole number of milliseconds.', exitCode);
    return Number(value);
  }
  if (!jsonKeys.has(key)) return value;
  try { return JSON.parse(value); }
  catch { throw failure(`${label} requires valid JSON for ${key}.`, exitCode); }
}

function environmentValues(env) {
  return Object.fromEntries(settingsKeys.flatMap(key => {
    const name = environmentName(key);
    return env[name] === undefined ? [] : [[key, inputValue(key, env[name], name, 78)]];
  }));
}

function flagValues(options, command) {
  return Object.fromEntries(Object.entries(optionNames).flatMap(([key, option]) => {
    if (option === 'python' && command !== 'lyrics align' && command !== 'song create') return [];
    return options[option] === undefined ? [] : [[key, options[option]]];
  }));
}

function defaultState() {
  return {
    settings: defaultSettings,
    sources: Object.fromEntries(settingsKeys.map(key => [key, 'default'])),
  };
}

function applyLayer({ settings, sources }, values, source) {
  const next = { ...settings };
  const provenance = { ...sources };
  const { separatorAdapter, alignmentEngine } = values;

  // A model and an executable are tied to the previous backend, so reset them when switching.
  if (typeof separatorAdapter === 'string' && separatorAdapter !== settings.separatorAdapter && Object.hasOwn(separationDefaults, separatorAdapter)) {
    const defaults = separationDefaults[separatorAdapter];
    Object.assign(next, { separatorModel: defaults.model, separatorExecutable: defaults.executable });
    Object.assign(provenance, { separatorModel: 'default', separatorExecutable: 'default' });
  }
  if (isAlignmentEngine(alignmentEngine) && alignmentEngine !== settings.alignmentEngine &&
      !alignmentLanguageFor(alignmentEngine, settings.alignmentLanguage)) {
    next.alignmentLanguage = defaultSettings.alignmentLanguage;
    provenance.alignmentLanguage = 'default';
  }

  for (const [key, value] of Object.entries(values)) {
    next[key] = value;
    provenance[key] = source;
  }
  return { settings: next, sources: provenance };
}

function checked(settings, label, exitCode) {
  try {
    for (const key of ['separatorAdapter', 'alignmentEngine', 'updateMode']) {
      if (typeof settings[key] !== 'string') throw new Error(`Set ${key} to a supported name.`);
    }
    if (!Array.isArray(settings.ensembleModels)) throw new Error('Choose models for the ensemble in a JSON array.');
    return validateSettings(settings);
  } catch (error) {
    throw failure(`${label}. ${error.message}`, exitCode);
  }
}

export function resolveSettings(options = {}, command = '', context = {}) {
  const { env = process.env, cwd = process.cwd() } = context;
  const file = settingsFile(options, context);
  const projectFile = options.project === undefined ? defaultProjectFile(cwd) : path.resolve(cwd, options.project);
  const adjacentConfig = path.join(path.dirname(projectFile), projectSettingsName);
  const candidate = options['project-config'] === undefined ? adjacentConfig : path.resolve(cwd, options['project-config']);
  const saved = configValues(readConfig(file, 'CLI user settings'), settingsKeys, 'CLI user settings');
  const userState = applyLayer(defaultState(), saved, 'user');

  if (command === 'settings set' || command === 'settings toggle') {
    return { ...userState, path: file, projectPath: null, saved, protectedPaths: [projectFile, adjacentConfig, candidate] };
  }

  const config = readConfig(candidate, 'Project settings', options['project-config'] !== undefined);
  const { stemSeparation, lyricSynchronization, lyricFormatting } = readAudioSections(context.audioSettings);
  const preset = applyLayer(userState, { ...stemSeparation, ...lyricSynchronization, ...lyricFormatting }, 'preset');
  const project = applyLayer(preset, configValues(config, [...projectKeys], 'Project settings'), 'project');
  const environment = applyLayer(project, environmentValues(env), 'environment');
  const flags = flagValues(options, command);
  const hasFlags = Object.keys(flags).length > 0;
  const effective = applyLayer(environment, flags, 'flag');
  const configLabel = 'Invalid CLI configuration';
  let settings;
  try {
    settings = checked(effective.settings, hasFlags ? 'Invalid command options' : configLabel, hasFlags ? 2 : 78);
  } catch (error) {
    if (error.exitCode === 2) checked(environment.settings, configLabel, 78);
    throw error;
  }

  return { ...effective, path: file, projectPath: config ? candidate : null, settings, saved, protectedPaths: [projectFile, adjacentConfig, candidate] };
}

function realPath(file) {
  try { return realpathSync(file); }
  catch { return file; }
}

function comparablePath(file) {
  const resolved = realPath(file);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function saveUserSettings(file, settings) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(temporary, JSON.stringify(settings, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(temporary, file);
  } catch {
    try { rmSync(temporary, { force: true }); } catch { /* Preserve the original write error. */ }
    throw failure(`Could not save the CLI user settings (${file}).`, 73);
  }
}

export function settingsCommand(action, args, state) {
  const expected = action === 'show' ? 0 : action === 'set' ? 2 : 1;
  if (args.positional.length !== expected) throw failure(`Use settings ${action} --help for its arguments.`, 2);
  if (action === 'show') return { path: state.path, settings: state.settings };

  const [key, raw] = args.positional;
  if (!Object.hasOwn(descriptions, key)) throw failure('Choose a setting: ' + settingsKeys.join(', '), 2);
  const entry = { path: state.path, key, value: state.settings[key], source: state.sources[key] };
  if (action === 'get') return entry;
  if (action === 'explain') {
    return {
      ...entry,
      projectPath: state.projectPath,
      description: descriptions[key],
      default: defaultSettings[key],
      environment: environmentName(key),
      flag: optionNames[key] ? `--${optionNames[key]}` : null,
      projectConfig: projectKeys.has(key),
    };
  }
  if (action === 'toggle' && key !== 'updateMode') throw failure('Toggle supports only updateMode. Use settings set for other settings.', 2);

  const userPath = comparablePath(state.path);
  if (state.protectedPaths.some(file => comparablePath(file) === userPath)) {
    throw failure('The CLI user settings file must be separate from the project and its configuration.', 78);
  }

  // Persist only CLI profile overrides. Project, environment, and command flags apply to the current run.
  const profile = applyLayer(defaultState(), state.saved, 'user');
  const value = action === 'toggle' ? (profile.settings[key] === 'off' ? 'notify' : 'off') : inputValue(key, raw, 'Settings set', 2);
  const next = applyLayer(profile, { [key]: value }, 'user');
  const settings = checked(next.settings, 'Invalid setting', 2);
  const overrides = Object.fromEntries(settingsKeys.filter(key => next.sources[key] === 'user').map(key => [key, settings[key]]));
  saveUserSettings(state.path, overrides);
  return { path: state.path, settings };
}

export function desktopSettingsCommand(args, profileDirectory) {
  const [key, raw] = args.positional;
  const { options } = args;
  if (args.positional.length > 2 || options.reset && (raw !== undefined || options.default)) {
    throw failure('Run settings desktop --help for its options.', 2);
  }
  if (key !== undefined && !Object.hasOwn(descriptions, key)) throw failure('Choose a setting: ' + settingsKeys.join(', '), 2);
  const file = path.join(profileDirectory, 'settings.json');
  const preferences = sessionPreferences.createSessionPreferences(file);
  const current = preferences.get();
  const { saved, factory } = preferences.defaults();
  if (raw === undefined && !options.reset) {
    return key === undefined ? { path: file, settings: options.default ? saved : current, resetDefaults: saved, factory }
      : { path: file, key, value: (options.default ? saved : current)[key], resetDefault: saved[key], factory: factory[key] };
  }
  const updates = options.reset ? key === undefined ? saved : { [key]: saved[key] }
    : { [key]: inputValue(key, raw, 'Desktop settings', 2) };
  const next = checked(applyLayer({ settings: current, sources: {} }, updates, 'desktop').settings, 'Invalid desktop preference', 2);
  if (key === 'updateMode') preferences.saveUpdateMode(next.updateMode);
  else preferences.save(next, options.default ? 'default' : 'session');
  return { path: file, settings: preferences.get(), next: 'Restart KaraStudio to load desktop preferences.' };
}
