import { presetVideoOptions, readAudioSections } from '../domain/production-settings.ts';
import activity from '../main/activity.cjs';
import control from '../main/app-control.cjs';
import { metadataFromOptions } from '../domain/song-metadata.ts';
import { spawn } from 'node:child_process';
import { access, copyFile, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import operations from '../main/studio-operations.cjs';
import ktools from '../main/ktools.cjs';
import kitImport from '../main/kit-import.cjs';
import alignmentRuntime from '../main/alignment-runtime.cjs';
import modelOptions from '../main/separation-options.cjs';
import separatorModels from '../main/separator-models.cjs';
import dango from '../main/dango-separator.cjs';
import cloud from '../main/cloud-separators.cjs';
import modelLibrary from '../main/model-library.cjs';
import songSource from '../main/song-source.cjs';
import songImport from '../main/song-import.cjs';
import exportQueue from '../main/export-queue.cjs';
import { exportProgress } from './export-progress.mjs';
import { checkFormats, exportFormats } from '../domain/export-formats.ts';
import { alignmentEngines, alignmentLanguageFor, isAlignmentEngine, isCloudAlignmentEngine, isLocalAlignmentEngine } from '../domain/alignment-engines.ts';
import { appearanceSections, appearanceFontSections } from '../domain/appearance-presets.ts';
import { addProjectStems, loadProject, projectCommand, projectFile, projectRevision, saveProject } from './project-commands.mjs';
import { alignFlaggedProject, alignLyricsFromFiles, formatLyricsFile } from './standalone-lyrics.mjs';
import { normalizeLyricFormatOptions, validateLyricFormatOptions } from '../domain/lyric-format.ts';
import { version } from '../../package.json';
import { normalizeVideoExportOptions } from '../domain/video-export-options.ts';
import { applyAppearanceBundle, readAppearanceBundle, applyProjectVisuals, projectVisuals } from './project-visuals.mjs';
import { createSong } from './song-create.mjs';
import { readSongBranding } from './song-branding.mjs';
import { exportSongPackage, requirePackageTitle } from './song-package.mjs';
import { separatedStemRole } from '../domain/separated-stem-role.ts';
import { commandHelp, diagnosticText, errorStatus, globalOptions, hasFileOutput, outputFormat, resultText } from './terminal.mjs';
import { desktopSettingsCommand, resolveSettings, settingsCommand, settingsFile } from './settings.mjs';
import { completionCandidates, generateCompletion, shellCompletionResponse } from './completion.mjs';
import { installShellCompletion, resolveCompletionShell } from '@thepropervolume/karaoke-core/shell-completion';
import { profileCommand, desktopProfileDirectory } from './profile-commands.mjs';
import { projectFilesCommand } from './project-files.mjs';
import { recordTiming } from './record-timing.mjs';
import { integrationCommand, downloadStudioUpdate } from './service-commands.mjs';
import { checkStudioUpdate } from './update-status.mjs';
import { installStudioUpdate } from './update-install.mjs';
import { createCliCredentialResolver } from './cli-credentials.mjs';
import smartAlignment from '../main/smart-alignment.cjs';

const separationFlags = ' [--adapter <audio-separator|demucs|dango|mvsep|gaudio>] [--executable <exe>] [--model <model>] [--model-options <key=value,...>]';
const alignmentChoices = Object.keys(alignmentEngines).join('|');
const localAlignmentChoices = Object.keys(alignmentEngines).filter(isLocalAlignmentEngine).join('|');
const alignmentFlags = ' [--engine <' + alignmentChoices + '>] [--language <code>] [--python <exe>]';
const videoFlags = ' [--resolution <720p|1080p|4k>] [--quality <standard|high|maximum>] [--lyric-offset-ms <ms>]';
const credentialFlags = ' [--credential-file <provider=path> ...] [--credential-stdin <provider>]';
const audioSourceFlags = ' (--audio <file> | --url <url>) [--yt-dlp <exe>] [--ffmpeg <exe>]';
const presetKind = ' <appearance|palette|lyrics|title>';
const presetSections = ' [--sections <' + appearanceSections.join('|') + ',...>]';
const presetTransfer = presetSections + ' [--fonts <' + appearanceFontSections.join('|') + ',...> | --no-font]';

const metadataFlags = ' [--bpm <tempo>] [--key <key>] [--dj-code <code>] [--track-number <number>] [--studio <producer>]';
const commands = {
  'app open': ' [--project <project-file>] [--app <desktop-executable>]',
  'app quit': '',
  'app logs': ' [--window | --limit <count>]',
  'project init': ' [--title <title>] [--artist <artist>] [--duration <seconds>] [--force]' + metadataFlags,
  'project info': '',
  'project open': ' [--app <desktop-executable>]',
  'project import-kit': ' <kit.tpvkit>',
  'project metadata': ' [--title <title>] [--artist <artist>] [--duration <seconds>]' + metadataFlags,
  'project backdrop': ' [<image-or-video>] [--loop | --no-loop] | --clear',
  'project files': '',
  'project relink': ' <asset> <file>',
  'project copy': ' --output <project-file>',
  'project presentation': ' [--file <preset.json>] [--set <field=value>]... [--ffmpeg <exe>]',
  'project style': ' [--file <preset.json>] [--set <field=value>]...',
  'stems add': ' <audio...> [--role <role>] [--voice <name>] [--name <name>] [--volume <gain>] [--duration <seconds>] [--ffmpeg <exe>]',
  'stems list': '',
  'stems edit': ' <stem> [--path <audio>] [--role <role>] [--voice <name>] [--name <name>] [--volume <gain>] [--duration <seconds>] [--ffmpeg <exe>]',
  'stems remove': ' <stem...>',
  'stems separate': ' <audio> --output-dir <directory> [--add]' + separationFlags + ' [--ffmpeg <exe>] [--approve-cloud]' + credentialFlags,
  'stems models': ' [--adapter <audio-separator|demucs|dango|mvsep|gaudio>] [--executable <exe>]',
  'audio models': ' [--adapter <audio-separator|demucs|dango|mvsep|gaudio>] [--executable <exe>]',
  'models list': '',
  'models download': ' <model>',
  'audio process': audioSourceFlags + ' --output <directory> [--artist <artist>] [--title <title>]' + separationFlags + ' [--approve-cloud]' + credentialFlags,
  'audio download': ' --url <url> --output <file.wav> [--yt-dlp <exe>] [--ffmpeg <exe>] [--force]',
  'song import': ' --url <url> (--output <existing-directory> | --output-dir <new-directory>)' +
    ' [--artist <artist>] [--title <title>] [--yt-dlp <exe>] [--ffmpeg <exe>]' + metadataFlags,
  'song create': audioSourceFlags + ' --artist <artist> --title <title> --output-dir <new-directory>' +
    ' [--lyrics <file> | --lyrics-source <source>] [--album <album>] [--lyrics-duration <seconds>] [--ktools-home <directory>] [--lyrics-python <exe>]' +
    separationFlags + alignmentFlags + ' [--timing <align|keep>] [--align-source <lead|original>] [--require-lead] [--backing-volume <0–1>]' +
    ' [--instrumental <file> [--lead-vocal <file>] [--backing-vocal <file>]]' +
    ' [--branding <branding.json>] [--appearance <preset.json>] [--style <preset.json>] [--presentation <preset.json>] [--backdrop <file>] [--no-loop]' +
    videoFlags + metadataFlags + ' [--package | --project-only] [--approve-cloud]' + credentialFlags,
  'lyrics import': ' <file> [--mapping <mapping.json>]',
  'lyrics show': ' [<line>]',
  'lyrics set': ' <text-file> | --text <lyrics>',
  'lyrics line': ' <line> [--text <text>] [--start <seconds>] [--end <seconds>]',
  'lyrics word': ' <line> <word> [--start <seconds>] [--end <seconds>]',
  'lyrics find': ' <pattern> [--regex] [--case-sensitive]',
  'lyrics replace': ' <pattern> <replacement> [--regex] [--case-sensitive] [--first]',
  'lyrics move': ' <line[:word]> ... --offset-ms <milliseconds>',
  'lyrics copy': ' <line[:word]> ... --at <time>',
  'lyrics shift': ' [<line> ...] --offset-ms <milliseconds>',
  'lyrics resize': ' <line> [--start <seconds>] [--end <seconds>]',
  'lyrics split': ' <line> --at <time>',
  'lyrics merge': ' <line> <previous|next>',
  'lyrics delete': ' <line>',
  'lyrics split-words': ' <line> ...',
  'lyrics suggest-syllables': ' [<line> ...] [--language <code>]',
  'lyrics flags': '',
  'lyrics flag': ' <line|all> ... [--clear]',
  'lyrics boundary': ' <line> <timed-part> --at <time>',
  'lyrics remove-cdg': '',
  'lyrics time': ' <line|word> --marks <file> [--from <time>] --end <time>',
  'singers list': '',
  'singers count': ' <1|2|3|4> [--reassign]',
  'singers edit': ' <slot> [--name <name>] [--color <hex|auto>] [--upcoming-color <hex|auto>]',
  'singers assign': ' <slot> <line> ...',
  'lyrics download': ' [--artist <artist>] [--title <title>] [--album <album>] [--duration <seconds>] [--source <source>] [--output-dir <directory>] [--ktools-home <directory>] [--python <exe>] [--input-lyrics <file>] [--no-format] [--force] [--import] [--use <plain|formatted|synced>]' + credentialFlags,
  'lyrics format': ' --lyrics <file> --output <file> [--min-length <characters>] [--target-length <characters>] [--max-length <characters>] [--candidate <number>] [--force]',
  'lyrics align': ' [--audio <file>] [--lyrics <file>] [--output <file.lrc|file.srt|file.json>]' +
    ' [--flagged | --from-cue <number> | --first-cue <number> [--last-cue <number>]] [--audio-start <seconds> --audio-end <seconds>]' +
    alignmentFlags + ' [--ffmpeg <exe>] [--approve-cloud] [--force]' + credentialFlags,
  'lyrics setup': ' [--engine <' + localAlignmentChoices + '>] [--status]',
  'lyrics languages': ' [--engine <' + alignmentChoices + '>]',
  'export lyrics': ' <json|lrc|srt|cdg> [--output <file>] [--lyric-offset-ms <ms>] [--force] [--original] [--ffmpeg <exe>]',
  'export video': ' [--output <file>]' + videoFlags + ' [--ffmpeg <exe>] [--force]',
  'export package': ' --output-dir <new-directory>' + videoFlags + ' [--ffmpeg <exe>]',
  'export kit': ' [--output <file>] [--force]',
  'export batch': ' --formats <' + Object.keys(exportFormats).join('|') + ',...> --output-dir <directory>' + videoFlags + ' [--ffmpeg <exe>] [--force]',
  'settings show': '',
  'settings get': ' <key>',
  'settings set': ' <key> <value>',
  'settings toggle': ' <key>',
  'settings explain': ' <key>',
  'settings desktop': ' [<key> [<value>]] [--default | --reset]',
  'fonts list': '',
  'fonts import': ' <file>',
  'presets list': presetKind,
  'presets save': presetKind + ' <name> [--file <style.json>] [--update]',
  'presets apply': presetKind + ' [<name-or-id>]' + presetSections,
  'presets default': presetKind + ' [--preset <name-or-id> | --file <style.json> | --from-project | --reset]',
  'presets inspect': ' <file>',
  'presets import': presetKind + ' <file>' + presetTransfer,
  'presets export': presetKind + ' <name-or-id> --output <file>' + presetTransfer + ' [--include-media] [--force]',
  'recent list': '',
  'recent clear': '',
  'recovery list': '',
  'recovery restore': ' <id> --output <project-file> [--draft-output <file>]',
  'recovery discard': ' <id>',
  'shortcuts list': '',
  'shortcuts set': ' <action> [<binding> ...]',
  'shortcuts reset': ' [<action>]',
  'integrations list': '',
  'integrations add': ' <name> [--website <https-url>]',
  'integrations remove': ' <id>',
  'integrations remove-key': ' <id>',
  'integrations set-key': ' <id> (--from-stdin | --from-file <file>)',
  'integrations credential-file': ' <id> [--create]',
  'integrations verify': ' <id>' + credentialFlags,
  completion: ' [<bash|zsh|fish|powershell>]',
  'completion install': ' [<bash|zsh|fish|powershell>] [--profile-file <file>]',
  'update status': '',
  'update download': ' --output <file> [--kind <nsis|zip|appimage|deb|dmg|pkg>]',
  'update install': '',
  upgrade: '',
};

for (const name of Object.keys(commands)) {
  if (name.startsWith('export ') || name === 'song create') commands[name] += ' [--notify]';
}
const booleanOptions = new Set(['window', 'notify', 'regex', 'case-sensitive', 'first', 'help', 'json', 'force', 'add', 'import', 'no-format', 'no-loop', 'loop', 'clear', 'original', 'status',
  'approve-cloud', 'flagged', 'reassign', 'update', 'no-font', 'include-media', 'from-project', 'reset', 'default', 'package', 'create',
  'project-only', 'require-lead', 'from-stdin']);
const profileGroups = new Set(['fonts', 'presets', 'recent', 'recovery', 'shortcuts']);
const standaloneCommands = new Set([
  'app open', 'app quit', 'app logs',
  'audio download', 'audio process', 'audio models', 'stems models', 'lyrics format',
  'lyrics setup', 'lyrics languages', 'models list', 'models download', 'song create', 'song import',
  'completion', 'completion install', 'update status', 'update download', 'update install', 'upgrade', 'settings desktop',
  ...Object.keys(commands).filter(command => command.startsWith('integrations ')),
  ...Object.keys(commands).filter(command => profileGroups.has(command.split(' ')[0]) && !['presets apply', 'presets save', 'presets default'].includes(command)),
]);
const productName = 'KaraStudio';
const commandName = 'karastudio-cli';
const grammar = { commandName, aliases: ['tpv-karastudio', 'tpv-karaoke-studio', 'tpv-studio'], commands, globalOptions };
const helpContext = { ...grammar, productName, version, standaloneCommands };
const buildInfo = typeof __STUDIO_BUILD_INFO__ === 'undefined'
  ? { commit: null, buildDate: null }
  : __STUDIO_BUILD_INFO__;

function parse(argv, options) {
  try {
    return parseArgs({ args: argv, options, allowPositionals: true });
  } catch (error) {
    error.exitCode = 2;
    throw error;
  }
}

function optionDefinitions(names) {
  return Object.fromEntries(names.map(name => [name, {
    type: booleanOptions.has(name) ? 'boolean' : 'string',
    ...(['set', 'credential-file'].includes(name) ? { multiple: true } : {}),
  }]));
}

function usage(message) {
  throw Object.assign(new Error(message), { exitCode: 2 });
}

function requiredOption(options, name) {
  if (!options[name]?.trim()) usage('Provide --' + name + '.');
  return options[name];
}

function positionals(args, count) {
  if (args.positional.length !== count) usage('Use --help after the command for its arguments.');
}

function getVideoOptions(options, base = {}, state) {
  const setting = key => ['environment', 'project'].includes(state?.sources[key]) ? state.settings[key] : base[key];
  const rawOffset = options['lyric-offset-ms'];
  if (rawOffset !== undefined && !/^[+-]?\d+$/.test(rawOffset)) usage('Provide a whole number of milliseconds for --lyric-offset-ms.');
  try {
    return normalizeVideoExportOptions({
      resolution: options.resolution ?? setting('resolution'), quality: options.quality ?? setting('quality'),
      lyricOffsetMs: rawOffset === undefined ? setting('lyricOffsetMs') : Number(rawOffset),
    });
  } catch (error) { usage(error.message); }
}

async function exportProject(action, args, state) {
  const { settings } = state;
  positionals(args, action === 'lyrics' ? 1 : 0);
  const file = projectFile(args);
  const project = await loadProject(file);
  const videoOptions = getVideoOptions(args.options, project.videoExportOptions ?? settings, state);
  if ((args.options.original || !project.lyrics.length) && args.options['lyric-offset-ms'] === undefined) videoOptions.lyricOffsetMs = 0;
  const ffmpegPath = args.options.ffmpeg || settings.ffmpegPath;
  if (action === 'package') {
    const directory = path.resolve(requiredOption(args.options, 'output-dir'));
    return exportSongPackage({ project, directory, videoOptions, ffmpegPath,
      progress: args.reportProgress ? message => console.error(diagnosticText(message)) : undefined });
  }
  const batch = action === 'batch';
  const kind = args.positional[0] === 'elrc' ? 'lrc' : args.positional[0];
  if (action === 'lyrics') {
    if (!['json', 'lrc', 'srt', 'cdg'].includes(kind)) usage('Choose json, lrc, srt, or cdg.');
    if (kind !== 'cdg' && (args.options.original || args.options.ffmpeg)) usage('--original and --ffmpeg apply to CD+G export.');
    if (kind === 'cdg' && (args.options.original || !project.lyrics.length) && videoOptions.lyricOffsetMs)
      usage('A lyric offset requires editable cues. The original CD+G is an exact copy.');
  }
  const formats = batch ? requiredOption(args.options, 'formats').split(',').map(value => value.trim().toLowerCase())
    : [action === 'video' ? 'mp4' : action === 'kit' ? 'tpvkit' : args.options.original ? 'original-cdg' : kind];
  try { checkFormats(formats); } catch (error) { usage(error.message); }
  const directory = batch ? path.resolve(requiredOption(args.options, 'output-dir')) : path.dirname(file);
  if (batch) await mkdir(directory, { recursive: true });
  const destination = batch || args.options.output === undefined ? undefined : path.resolve(requiredOption(args.options, 'output'));
  const progress = exportProgress(args.reportProgress ? message => console.error(diagnosticText(message)) : undefined);
  const outputs = await exportQueue.runExportQueue({
    project, formats, directory, destination, ffmpegPath, videoOptions, overwrite: Boolean(args.options.force),
    protectedFiles: [file, settingsFile(args.options)],
    onProgress: ({ index, total, format, phase, fraction }) =>
      progress?.((index + 1) + '/' + total + ' ' + exportFormats[format].label + ' · ' + phase, fraction),
  });
  return batch ? { outputs } : { output: outputs[formats[0]] };
}

async function fetchLyrics(args, dependencies) {
  positionals(args, 0);
  const { options } = args;
  const file = projectFile(args);
  const needsProject = options.project || options.import || !options.artist || !options.title;
  const project = needsProject ? await loadProject(file).catch(error => {
    if (!options.project && !options.import && error.code === 'ENOENT') return null;
    throw error;
  }) : null;
  const use = options.use || 'auto';
  if (!['auto', 'plain', 'formatted', 'synced'].includes(use)) usage('Choose plain, formatted, or synced for --use.');
  if (options.use && !options.import) usage('--use requires --import.');
  const duration = options.duration === undefined ? project?.durationSeconds || undefined : Number(options.duration);
  const result = await ktools.downloadLyrics({
    artist: options.artist ?? project?.artist,
    title: options.title ?? project?.title,
    album: options.album,
    duration,
    source: options.source,
    outputDirectory: options['output-dir'] || path.resolve('lyrics'),
    ktoolsHome: options['ktools-home'],
    python: options.python,
    inputLyrics: options['input-lyrics'],
    resolveCredential: args.resolveCredential,
    noFormat: options['no-format'],
    force: options.force,
  });
  if (!options.import) return result;
  const selected = use === 'auto'
    ? (result.synced_timing_verified && result.synced_file) || result.plain_file
    : result[use + '_file'];
  if (!selected) throw new Error('The requested lyrics were unavailable. See the download manifest at ' + result.manifest_file + '.');
  try {
    const imported = await projectCommand('lyrics', 'import', {
      positional: [selected],
      options: { project: file },
    }, { ...dependencies, expectedRevision: projectRevision(project) });
    return { ...result, importedFile: selected, project: file, imported };
  } catch (error) {
    throw new Error('Lyrics downloaded, but import failed. See ' + result.manifest_file + '. ' + error.message);
  }
}

async function align(args, settings) {
  positionals(args, 0);
  const { options } = args;
  const supplied = options.lyrics !== undefined;
  if (supplied) requiredOption(options, 'lyrics');
  if (options.audio !== undefined) requiredOption(options, 'audio');
  if (options.output !== undefined) {
    requiredOption(options, 'output');
    if (!supplied || options.project !== undefined) usage('--output requires --lyrics and standalone alignment. Use --project to save an editable project instead.');
  }
  if (options.project !== undefined) requiredOption(options, 'project');
  if (options.force && !options.output) usage('--force requires --output.');
  let section;
  if (['first-cue', 'last-cue', 'from-cue', 'audio-start', 'audio-end'].some(name => options[name] !== undefined)) {
    if (supplied || options.output) usage('Section synchronization applies to the existing cues of a project.');
    const from = options['from-cue'] !== undefined;
    const explicit = options['audio-start'] !== undefined || options['audio-end'] !== undefined;
    if (from && (options['first-cue'] !== undefined || options['last-cue'] !== undefined || explicit)) {
      usage('--from-cue selects the rest of the song. Use it on its own to infer the section from your saved cues.');
    }
    const first = cueNumber(options, from ? 'from-cue' : 'first-cue');
    const last = explicit || options['last-cue'] !== undefined ? cueNumber(options, 'last-cue') : undefined;
    if (last !== undefined && last < first) usage('Supply one-based first and last cue numbers in order.');
    section = { first, last };
    if (explicit) {
      const startSeconds = Number(requiredOption(options, 'audio-start')), endSeconds = Number(requiredOption(options, 'audio-end'));
      if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds <= startSeconds) {
        usage('Supply an audio start and end in seconds, in order.');
      }
      section.range = { startSeconds, endSeconds };
    }
  }
  if (options.flagged && (supplied || section || options.output)) usage('--flagged synchronizes only the marked cues of an existing project.');
  if (!supplied || options.project) {
    const { audioSettings } = await loadProject(projectFile(args)).catch(error => {
      if (supplied && error.code === 'ENOENT') return {};
      throw error;
    });
    if (audioSettings) settings = resolveSettings(options, 'lyrics align', { audioSettings }).settings;
  }
  const { engine, language, run } = await prepareAlignment(args, settings);
  const ffmpegPath = options.ffmpeg || settings.ffmpegPath;
  if (options.flagged) {
    const result = await alignFlaggedProject({ file: projectFile(args), audio: options.audio, language, engine,
      preferences: settingsFile(options), ffmpegPath,
      progress: args.reportProgress ? message => console.error(diagnosticText(message)) : undefined }, run);
    result.issues = result.issues.map(issue => ({ ...issue, message: diagnosticText(issue.message) }));
    if (result.issues.length) process.exitCode = 1;
    return result;
  }
  const cloud = isCloudAlignmentEngine(engine);
  const smart = !supplied && !section?.range && (!cloud || section)
    ? async ({ request, ...scope }) => smartAlignment.alignSmart({
      ...scope,
      request: await operations.prepareAlignmentInput(request, engine),
      ffmpegPath, align: run, allowRepairs: !cloud,
      progress: args.reportProgress ? message => console.error(diagnosticText(message)) : undefined,
    }) : undefined;
  return alignLyricsFromFiles({
    file: !supplied || options.project ? projectFile(args) : null,
    lyricsFile: options.lyrics, audio: options.audio, output: options.output, force: options.force,
    language, preferences: settingsFile(options), section, smart, ffmpegPath,
  }, section?.range ? async input => operations.runAlignmentRange(
    await operations.prepareAlignmentInput({ ...input, range: section.range }, engine), ffmpegPath, run,
  ) : run);
}

function cueNumber(options, name) {
  const raw = requiredOption(options, name).trim();
  const number = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(number) || number < 1) usage('Use a positive cue number for --' + name + '.');
  return number;
}

async function prepareAlignment(args, settings) {
  const { options } = args;
  const engine = selectedAlignmentEngine(options, settings);
  const language = options.language === undefined ? alignmentLanguageFor(engine, settings.alignmentLanguage) || 'en'
    : alignmentLanguageFor(engine, options.language);
  if (!language) usage('Choose a supported lyric language with ' + commandName + ' lyrics languages --engine ' + engine + '.');
  if (isCloudAlignmentEngine(engine)) {
    const service = alignmentEngines[engine].label;
    if (options.python !== undefined) usage('--python applies only to local AI Sync engines.');
    if (!options['approve-cloud']) usage(service + ' uploads your audio and lyrics and may incur a charge. Confirm with --approve-cloud.');
    const { value: key } = await args.resolveCredential(engine);
    return { engine, language, run: async input => operations.runCloudAlignment(
      { ...await operations.prepareAlignmentInput(input, engine), duration: input.duration }, key, options.ffmpeg || settings.ffmpegPath) };
  }
  const configured = settings.lyricAlignerExecutable;
  const legacyDefault = /^python3?(?:\.exe)?$/i.test(configured);
  const packagedScript = path.join(__dirname, 'scripts', 'align_lyrics.py');
  const script = await access(packagedScript).then(() => packagedScript, () => path.join(__dirname, '..', 'scripts', 'align_lyrics.py'));
  const report = alignmentProgress(args);
  const prepare = () => options.python || (!legacyDefault && configured)
    || alignmentRuntime.ensureAlignmentRuntime(alignmentRuntime.alignmentRuntimeRoot(), report, engine);
  return { engine, language, run: input => operations.alignLyrics(input, script, prepare, engine, report) };
}

function selectedAlignmentEngine(options, settings) {
  const engine = options.engine ?? settings.alignmentEngine;
  if (!isAlignmentEngine(engine)) usage('Choose an AI Sync engine: ' + Object.keys(alignmentEngines).join(', ') + '.');
  return engine;
}

function alignmentProgress(args) {
  return args.reportProgress ? progress => console.error(diagnosticText(progress.message)) : undefined;
}

async function alignmentSetup(args, settings) {
  positionals(args, 0);
  const engine = selectedAlignmentEngine(args.options, settings);
  if (!isLocalAlignmentEngine(engine)) usage('Choose a local engine for setup. Cloud engines use API keys.');
  const root = alignmentRuntime.alignmentRuntimeRoot();
  if (!args.options.status) await alignmentRuntime.ensureAlignmentRuntime(root, alignmentProgress(args), engine);
  return alignmentRuntime.alignmentRuntimeStatus(root, engine);
}

function alignmentLanguages(args, settings) {
  positionals(args, 0);
  const engine = selectedAlignmentEngine(args.options, settings);
  if (engine === 'audioshake') return [{ code: 'auto', name: 'Automatic' }];
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  return alignmentEngines[engine].languages.map(code => ({ code, name: names.of(code) }));
}

function separationOptions(args, settings) {
  const adapter = args.options.adapter ?? settings.separatorAdapter;
  if (!Object.hasOwn(operations.separationDefaults, adapter)) usage('Choose a separator: ' + Object.keys(operations.separationDefaults).join(', ') + '.');
  const preferred = adapter === settings.separatorAdapter
    ? { executable: settings.separatorExecutable, model: settings.separatorModel }
    : operations.separationDefaults[adapter];
  return {
    adapter,
    executable: args.options.executable || preferred.executable,
    model: args.options.model || preferred.model,
  };
}

function studioModels(options) {
  return modelLibrary.createModelLibrary(path.join(desktopProfileDirectory(options), 'models'));
}

async function prepareSeparation(args, settings, karaoke = false) {
  const options = separationOptions(args, settings);
  const provider = cloud.cloudSeparators[options.adapter];
  const useDango = options.adapter === 'dango';
  const serviceName = provider?.name ?? (useDango ? 'Dango' : null);
  if (serviceName && !args.options['approve-cloud']) usage(serviceName + ' uploads the selected file and may spend credits. Confirm with --approve-cloud.');
  let model;
  try {
    const requested = modelOptions.parseModelOptions(args.options['model-options']);
    model = modelOptions.validatedModelOptions(options.adapter, requested);
  } catch (error) { usage(error.message); }
  if (karaoke && options.adapter === 'gaudio' && options.model === 'gsep_music_hq_v1')
    usage('Gaudio HQ returns vocals only. Choose --model gsep_music_shq_v1 to make a karaoke video.');
  if (karaoke && options.adapter === 'demucs' && model['two-stems'] && model['two-stems'] !== 'vocals')
    usage('For a karaoke video, use Demucs full separation or two-stems=vocals.');
  const credentials = serviceName
    ? (await args.resolveCredential(useDango ? 'dango-ai' : options.adapter)).value : undefined;
  const ensembleModels = options.adapter === 'audio-separator' ? settings.ensembleModels : [];
  const backingModel = options.adapter === 'audio-separator' ? settings.backingModel : '';
  const run = async (sourcePath, directory) => {
    await operations.localFile(sourcePath, operations.AUDIO_EXTENSIONS);
    await mkdir(directory, { recursive: true });
    const cloudJob = { credentials, sourcePath, outputDirectory: directory, model: options.model };
    if (provider) return provider.separate(cloudJob);
    if (useDango) return dango.separateWithDango({ ...cloudJob, modelOptions: model });
    const library = studioModels(args.options);
    const selectedModels = [options.model, ...ensembleModels, ...(backingModel ? [backingModel] : [])];
    const modelDirectory = await library.prepare(selectedModels, settings.uvrModelsPath, options.adapter);
    return operations.separate({ ...options, sourcePath, modelOptions: model, modelDirectory, ensembleModels, backingModel }, directory);
  };
  return { adapter: options.adapter, run };
}

function audioSource(options, settings, urlOnly = false) {
  if (!urlOnly && (options.audio === undefined) === (options.url === undefined)) usage('Choose exactly one of --audio or --url.');
  if (options.audio !== undefined) {
    if (options['yt-dlp'] !== undefined) usage('--yt-dlp requires --url.');
    return { audio: path.resolve(requiredOption(options, 'audio')) };
  }
  let url;
  try { url = songSource.validateSongUrl(requiredOption(options, 'url')); }
  catch (error) { usage(error.message); }
  const ytDlpPath = options['yt-dlp'] === undefined ? undefined : requiredOption(options, 'yt-dlp');
  return { acquire: directory => songSource.downloadSongAudio({ url, directory, artist: options.artist, title: options.title,
    ytDlpPath, ffmpegPath: options.ffmpeg || settings.ffmpegPath }) };
}

async function separate(args, settings, dependencies, standalone = false) {
  positionals(args, standalone ? 0 : 1);
  if (standalone && args.options.project !== undefined) usage('--project does not apply to audio process.');
  if (standalone && args.options.audio !== undefined && (args.options.artist !== undefined || args.options.title !== undefined))
    usage('--artist and --title apply to URL downloads.');
  const file = projectFile(args);
  const project = args.options.add ? await loadProject(file) : null;
  if (project?.audioSettings) settings = resolveSettings(args.options, 'stems separate', { audioSettings: project.audioSettings }).settings;
  const separator = await prepareSeparation(args, settings);
  const directory = path.resolve(requiredOption(args.options, standalone ? 'output' : 'output-dir'));
  const { audio, acquire } = standalone ? audioSource(args.options, settings) : { audio: path.resolve(args.positional[0]) };
  let result;
  if (acquire) {
    const scratch = await mkdtemp(path.join(tmpdir(), 'tpv-song-source-'));
    try { result = await separator.run(await acquire(scratch), directory); }
    finally { await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {}); }
  } else {
    result = await separator.run(audio, directory);
  }
  if (project) {
    try {
      const roles = Object.fromEntries(result.files.map(file => [file, result.roles?.[file] ?? separatedStemRole(file, separator.adapter)]));
      const updated = await addProjectStems(project, result.files, { ...dependencies, roles, ffmpegPath: args.options.ffmpeg || settings.ffmpegPath });
      await saveProject(file, updated, { expectedRevision: projectRevision(project) });
    } catch (error) {
      throw new Error('Stems were saved in ' + result.outputDirectory + ', but were not added to the project. ' + error.message);
    }
  }
  return { ...result, project: project ? file : null };
}

async function downloadAudio(args, settings) {
  positionals(args, 0);
  if (args.options.project !== undefined) usage('--project does not apply to audio download.');
  const { options } = args;
  const { acquire } = audioSource(options, settings, true);
  const output = path.resolve(requiredOption(options, 'output'));
  if (path.extname(output).toLowerCase() !== '.wav') usage('Choose a .wav output filename.');
  const existing = await realpath(output).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing && !options.force) throw new Error('Output already exists. Pass --force to replace it.');
  const preferences = settingsFile(options);
  const settingsPath = await realpath(preferences).catch(() => preferences);
  if ([output, existing].some(file => file && path.relative(settingsPath, file) === ''))
    throw new Error('Choose an output different from the KaraStudio settings file.');
  await mkdir(path.dirname(output), { recursive: true });
  await operations.writeOutput(output, Boolean(options.force), async target => {
    const source = await acquire(path.join(path.dirname(target), 'download'));
    await copyFile(source, target);
  });
  return { output };
}

async function importSong(args, settings) {
  positionals(args, 0);
  const { options } = args;
  if (options.project !== undefined) usage('song import creates an editable project in the imported song folder.');
  const url = requiredOption(options, 'url');
  try { songSource.validateSongUrl(url); }
  catch (error) { usage(error.message); }
  const existingFolder = options.output !== undefined;
  const newFolder = options['output-dir'] !== undefined;
  if (existingFolder === newFolder) usage('Choose either --output for an existing folder or --output-dir for a new song folder.');
  const destination = existingFolder
    ? { parentDirectory: requiredOption(options, 'output') }
    : { directory: requiredOption(options, 'output-dir') };
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.on('SIGINT', cancel);
  try {
    return await songImport.importSong({ videoExportOptions: normalizeVideoExportOptions(settings), url, ...metadataFromOptions(options), ...destination, title: options.title, artist: options.artist,
      ffmpegPath: options.ffmpeg || settings.ffmpegPath, signal: controller.signal,
      ytDlpPath: options['yt-dlp'] === undefined ? undefined : requiredOption(options, 'yt-dlp'),
      onProgress: args.reportProgress ? message => console.error(diagnosticText(message)) : undefined });
  } finally { process.off('SIGINT', cancel); }
}

async function produceSong(args, state) {
  let { settings } = state;
  positionals(args, 0);
  const { options } = args;
  if (options.project !== undefined) usage('song create makes a new project inside --output-dir.');
  const { audio, acquire } = audioSource(options, settings);
  const directory = path.resolve(requiredOption(options, 'output-dir'));
  const lyricFile = options.lyrics === undefined ? null : path.resolve(requiredOption(options, 'lyrics'));
  const title = requiredOption(options, 'title').trim(), artist = requiredOption(options, 'artist').trim();
  if (title.length > 300 || artist.length > 300) usage('Song title and artist may each contain up to 300 characters.');
  const timing = options.timing ?? 'align', alignSource = options['align-source'] ?? 'lead';
  if (!['align', 'keep'].includes(timing)) usage('Choose --timing align or keep.');
  if (!['lead', 'original'].includes(alignSource)) usage('Choose --align-source lead or original.');
  if (options['require-lead'] && (timing !== 'align' || alignSource !== 'lead')) {
    usage('--require-lead uses AI Sync on the isolated lead-vocal stem.');
  }
  if (options['project-only'] && options.package) {
    usage('--project-only saves an editable project. Run an export command after reviewing it.');
  }
  const stemOptions = { instrumental: 'instrumental', 'lead-vocal': 'lead', 'backing-vocal': 'backing' };
  const stemInputs = Object.entries(stemOptions).filter(([name]) => options[name] !== undefined);
  let inputStems;
  if (stemInputs.length) {
    if (!audio || options.instrumental === undefined) usage('Existing stems require --audio and --instrumental.');
    if (['adapter', 'executable', 'model', 'model-options'].some(name => options[name] !== undefined)) {
      usage('Supply existing stems or select a separator model.');
    }
    if (options['require-lead'] && options['lead-vocal'] === undefined) usage('Supply the isolated stem with --lead-vocal.');
    inputStems = Object.fromEntries(stemInputs.map(([option, role]) => [role, path.resolve(requiredOption(options, option))]));
  }
  const lookupOptions = ['lyrics-source', 'album', 'lyrics-duration', 'ktools-home', 'lyrics-python'];
  if (lyricFile && lookupOptions.some(key => options[key] !== undefined)) usage('Lyric lookup options apply when --lyrics is omitted.');
  if (timing === 'keep' && !lyricFile) usage('--timing keep requires an explicitly supplied timed --lyrics file.');
  if (timing === 'keep' && [options.engine, options.language, options.python, options['align-source']].some(value => value !== undefined))
    usage('AI Sync options require --timing align.');
  const backingVolume = options['backing-volume'] === undefined ? 1 : Number(requiredOption(options, 'backing-volume'));
  if (!Number.isFinite(backingVolume) || backingVolume < 0 || backingVolume > 1) usage('--backing-volume must be between 0 and 1.');
  const duration = options['lyrics-duration'] === undefined ? undefined : Number(requiredOption(options, 'lyrics-duration'));
  if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0 || duration > 3600)) usage('Provide a lyric lookup duration in seconds, up to 3600.');
  const optional = name => options[name] === undefined ? undefined : requiredOption(options, name);
  const branding = await readSongBranding(optional('branding'));
  const backdrop = optional('backdrop') ?? branding.backdrop;
  const backgroundPath = backdrop ? await operations.localFile(path.resolve(backdrop), operations.BACKGROUND_EXTENSIONS) : null;
  const ffmpegPath = options.ffmpeg || settings.ffmpegPath;
  const appearanceFile = optional('appearance') ?? branding.appearance;
  const fontDirectory = path.join(desktopProfileDirectory(options), 'lyric-fonts');
  const legacyFontDirectory = path.join(path.dirname(settingsFile(options)), 'preset-fonts');
  const bundle = appearanceFile === undefined ? {} : await readAppearanceBundle(appearanceFile, fontDirectory, {
    includeBackdrop: !backgroundPath, legacyFontDirectory,
  });
  const videoOptions = getVideoOptions(options, presetVideoOptions(bundle, settings), state);
  const audioSettings = readAudioSections(bundle);
  if (Object.keys(audioSettings).length) settings = resolveSettings(options, 'song create', { audioSettings }).settings;
  const separate = inputStems ? null : await prepareSeparation(args, settings, true);
  const align = timing === 'align' ? await prepareAlignment(args, settings) : null;
  const progress = args.reportProgress ? message => console.error(diagnosticText(message)) : undefined;
  if (align && !isCloudAlignmentEngine(align.engine)) {
    align.smart = async (request, cues, isolatedVocal) => smartAlignment.alignSmart({ request, cues, isolatedVocal,
      ffmpegPath, align: align.run, progress });
  }
  return createSong({
    directory, title, artist, ...metadataFromOptions(options), audio, lyricFile, timing, alignSource, backingVolume, videoOptions, ffmpegPath,
    inputStems, projectOnly: options['project-only'], requireLead: options['require-lead'],
    backgroundPath, backgroundLoop: true,
    lyricLookup: { duration, source: optional('lyrics-source'), album: optional('album'), ktoolsHome: optional('ktools-home'),
      ktoolsPython: optional('lyrics-python'), formatting: settings.lyricFormat, resolveCredential: args.resolveCredential },
  }, {
    acquire, separate, align, progress, renderPackage: options.package ? exportSongPackage : undefined,
    styleProject: async project => {
      const styled = await applyProjectVisuals({ ...applyAppearanceBundle(project, bundle), videoExportOptions: videoOptions }, {
        presentationFile: optional('presentation') ?? branding.presentation, styleFile: optional('style') ?? branding.style,
        ffmpegPath, fontDirectory, legacyFontDirectory,
      });
      if (options['no-loop'] && !styled.backgroundPath) usage('--no-loop requires a backdrop.');
      const loopOverride = options['no-loop'] ? false : branding.backgroundLoop;
      if (loopOverride !== undefined) styled.backgroundLoop = loopOverride;
      if (options.package) requirePackageTitle(styled);
      return styled;
    },
  });
}

async function openDesktop(args, { blank = false, notification } = {}) {
  if (!notification) positionals(args, 0);
  const file = notification || blank && !args.options.project ? undefined : projectFile(args);
  if (file) await loadProject(file);
  const flags = notification ? ['--studio-notify=' + notification] : [
    ...(args.options.profile || process.env.KARASTUDIO_PROFILE ? ['--user-data-dir=' + desktopProfileDirectory(args.options)] : []),
    ...(file ? ['--studio-project=' + file] : []),
  ];

  const root = path.join(__dirname, '..');
  const electronDirectory = path.join(root, 'node_modules', 'electron', 'dist');
  // The Windows executable keeps its original basename so installed pins and shortcuts still resolve.
  const previousProductName = 'The Proper Volume Karaoke Studio';
  const candidates = args.options.app ? [[path.resolve(args.options.app), []]] : process.platform === 'win32'
    ? [[path.join(root, previousProductName + '.exe'), []], [path.join(electronDirectory, 'electron.exe'), [root]]]
    : process.platform === 'darwin'
      ? [
        [path.join(root, 'MacOS', productName), []],
        [path.join(root, 'MacOS', previousProductName), []],
        [path.join(electronDirectory, 'Electron.app', 'Contents', 'MacOS', 'Electron'), [root]],
      ]
      : [[path.join(root, 'proper-karaoke-studio'), []], [path.join(electronDirectory, 'electron'), [root]]];
  for (const [executable, prefix] of candidates) {
    const available = await access(executable).then(() => true, () => false);
    if (!available) continue;
    await new Promise((resolve, reject) => {
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const child = spawn(executable, [...prefix, ...flags], { detached: true, stdio: 'ignore', env });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    return { project: file, executable, status: 'launch requested' };
  }
  throw new Error(productName + ' was not found. Set --app to the installed executable.');
}

async function appCommand(action, args) {
  positionals(args, 0);
  const profile = desktopProfileDirectory(args.options);
  if (action === 'open') return openDesktop(args, { blank: true });
  if (action === 'logs' && !args.options.window) {
    const limit = Number(args.options.limit ?? 50);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) usage('Choose --limit from 1 to 500.');
    return activity.readActivity(profile, limit);
  }
  if (args.options.window && args.options.limit !== undefined) usage('Choose --window or --limit.');
  const status = await control.request(profile, action);
  if (status === 'busy') throw Object.assign(new Error('Finish active work and save unsaved edits before quitting KaraStudio.'), { exitCode: 75 });
  if (status === 'unavailable') throw Object.assign(new Error('No running KaraStudio responded for this profile.'), { exitCode: 69 });
  return { action, status };
}

async function runExport(command, args, settings, run) {
  let result = 'error';
  try {
    const output = await run();
    result = 'success';
    return output;
  } finally {
    try {
      const profile = desktopProfileDirectory(args.options);
      activity.recordActivity(profile, 'CLI', command, result);
      if (args.options.notify && activity.shouldNotify(settings.notifications, result)) {
        const status = await control.request(profile, result);
        if (status === 'unavailable') await openDesktop(args, { notification: result });
      }
    } catch { /* Logging and optional notifications cannot fail a successful export. */ }
  }
}

async function dispatch(command, args) {
  const [group, action] = command.split(' ');
  let resolver;
  args.resolveCredential = async (...parameters) => {
    const resolve = await (resolver ??= createCliCredentialResolver(args.options));
    return resolve(...parameters);
  };
  if (group === 'app') return appCommand(action, args);
  if (profileGroups.has(group)) return profileCommand(group, action, args);
  if (group === 'integrations') return integrationCommand(action, args);
  if (command === 'settings desktop') return desktopSettingsCommand(args, desktopProfileDirectory(args.options));
  if (command === 'update status') {
    positionals(args, 0);
    return checkStudioUpdate({ version });
  }
  if (command === 'update download') return downloadStudioUpdate(args, { version });
  if (command === 'update install' || command === 'upgrade') {
    return installStudioUpdate(args, { version, progress: args.reportProgress
      ? message => console.error(diagnosticText(message)) : undefined });
  }
  const state = resolveSettings(args.options, command);
  const { path: preferences, settings } = state;
  const dependencies = { videoExportOptions: normalizeVideoExportOptions(settings), alignmentLanguage: settings.alignmentLanguage,
    probeAudio: (file, executable) => operations.probeAudio(file, executable || settings.ffmpegPath) };
  if (group === 'settings') return settingsCommand(action, args, state);
  if (group === 'export') return runExport(command, args, settings, () => exportProject(action, args, state));
  if (command === 'project open') return openDesktop(args);
  if (group === 'project' && ['files', 'copy', 'relink'].includes(action)) {
    return projectFilesCommand(action, args, { ...dependencies, ffmpegPath: settings.ffmpegPath,
      fontDirectory: path.join(desktopProfileDirectory(args.options), 'lyric-fonts') });
  }
  if (command === 'project style' || command === 'project presentation') {
    return projectVisuals(action, args, args.options.ffmpeg || settings.ffmpegPath, path.join(path.dirname(preferences), 'preset-fonts'));
  }
  if (command === 'project import-kit') {
    positionals(args, 1);
    const { file, project, mediaDirectory } = await kitImport.importKit(args.positional[0], projectFile(args));
    return { projectPath: file, project, mediaDirectory };
  }
  if (command === 'stems separate') return separate(args, settings, dependencies);
  if (command === 'audio process') return separate(args, settings, dependencies, true);
  if (command === 'audio download') return downloadAudio(args, settings);
  if (command === 'song import') return importSong(args, settings);
  if (command === 'song create') return args.options['project-only'] ? produceSong(args, state)
    : runExport(command, args, settings, () => produceSong(args, state));
  if (group === 'models') {
    positionals(args, action === 'download' ? 1 : 0);
    if (args.options.project !== undefined) usage('--project does not apply to model management.');
    const library = studioModels(args.options);
    if (action === 'download') await library.download(args.positional[0]);
    return library.inventory(settings.uvrModelsPath);
  }
  if (command === 'stems models' || command === 'audio models') {
    positionals(args, 0);
    const options = separationOptions(args, settings);
    const catalog = await separatorModels.discoverModels(options);
    return command === 'audio models' ? { ...catalog, modelOptions: modelOptions.listModelOptions(options.adapter) } : catalog;
  }
  if (command === 'lyrics download') return fetchLyrics(args, dependencies);
  if (command === 'lyrics format') {
    positionals(args, 0);
    if (args.options.project !== undefined) usage('--project does not apply to lyrics format.');
    const defaults = normalizeLyricFormatOptions(settings.lyricFormat);
    const maxLength = Number(args.options['max-length'] ?? defaults.maxLength);
    const minLength = Number(args.options['min-length'] ?? Math.min(defaults.minLength, maxLength));
    const targetLength = Number(args.options['target-length'] ?? Math.max(minLength, Math.min(defaults.targetLength, maxLength)));
    let formatting;
    try { formatting = validateLyricFormatOptions({ minLength, targetLength, maxLength }); }
    catch (error) { usage(error.message); }
    return formatLyricsFile({
      lyricsFile: requiredOption(args.options, 'lyrics'), output: requiredOption(args.options, 'output'),
      formatting, force: args.options.force, preferences,
      candidate: args.options.candidate === undefined ? undefined : Number(args.options.candidate),
    });
  }
  if (command === 'lyrics align') return align(args, settings);
  if (command === 'lyrics time') return recordTiming(args);
  if (command === 'lyrics setup') return alignmentSetup(args, settings);
  if (command === 'lyrics languages') return alignmentLanguages(args, settings);
  return projectCommand(group, action, args, dependencies);
}

function commandOptions(syntax) {
  return [...syntax.matchAll(/--([a-z-]+)/g)].map(match => match[1]);
}

function discover(argv) {
  return parseArgs({
    args: argv,
    options: { ...optionDefinitions(Object.values(commands).flatMap(commandOptions)), ...globalOptions },
    strict: false,
    allowPositionals: true,
  });
}

async function main(argv) {
  if (argv[0] === '__complete') {
    process.stdout.write(shellCompletionResponse(argv.slice(1), grammar));
    return;
  }
  if (argv[0] === 'completion' && argv[1] === 'candidates' && argv[2] === '--') {
    const candidates = completionCandidates(argv.slice(3), grammar);
    if (candidates.length) process.stdout.write(candidates.join('\n') + '\n');
    return;
  }

  // Node treats a separate negative argument as another option unless attached.
  for (let i = 0; i < argv.length - 1 && argv[i] !== '--'; i++) {
    if (argv[i] === '--offset-ms' && /^-\d+$/.test(argv[i + 1])) argv.splice(i, 2, '--offset-ms=' + argv[i + 1]);
  }
  const discovery = discover(argv);
  const [first, second, third] = discovery.positionals;
  const [group, action] = first === 'help' ? [second, third] : [first, second];
  const command = group === 'completion' && action !== 'install' ? group : action ? group + ' ' + action : group;
  const knownCommand = Object.hasOwn(commands, command);
  const knownGroup = group && Object.keys(commands).some(name => name.startsWith(group + ' '));

  if (discovery.values.version) {
    const { values } = parse(argv, knownCommand
      ? { ...optionDefinitions(commandOptions(commands[command])), ...globalOptions }
      : globalOptions);
    console.log(resultText({ version, ...buildInfo }, outputFormat(values, knownCommand && hasFileOutput(commands[command]))));
    return;
  }
  if (group && !knownCommand && (!knownGroup || action)) {
    usage('Unknown command. Run ' + commandName + ' --help.');
  }
  if (!group && (!argv.length || discovery.values.help || first === 'help')) {
    parse(argv, globalOptions);
    console.log(commandHelp(helpContext));
    return;
  }
  if ((knownGroup && !action && !knownCommand) || first === 'help') {
    const { values } = parse(first === 'help' ? argv.slice(1) : argv, globalOptions);
    if (values.help || first === 'help' || argv.length === 1) {
      console.log(commandHelp(helpContext, command));
      return;
    }
  }
  if (!knownCommand) usage('Provide a command. Run ' + commandName + ' --help.');
  const parsed = parse(argv, { ...optionDefinitions(commandOptions(commands[command])), ...globalOptions });
  if (parsed.values.help) {
    console.log(commandHelp(helpContext, command));
    return;
  }

  const args = { positional: parsed.positionals.slice(command.split(' ').length), options: parsed.values };
  const fileOutput = hasFileOutput(commands[command]);
  const format = outputFormat(args.options, fileOutput);
  if (!fileOutput) delete args.options.output;
  args.reportProgress = Boolean(process.stdout.isTTY && !args.options.quiet && format === 'text');

  if (group === 'completion') {
    if (command === 'completion' && args.positional[0] === 'generate') args.positional.shift();
    if (args.positional.length > 1) usage('Choose one shell. Run ' + commandName + ' completion --help.');
    const shell = resolveCompletionShell(args.positional[0]);
    if (command === 'completion') process.stdout.write(generateCompletion(shell, grammar));
    else {
      const profile = args.options['profile-file'];
      if (profile !== undefined && (shell !== 'powershell' || !profile.trim())) usage('--profile-file must be a PowerShell profile path.');
      const result = await installShellCompletion(shell, { ...grammar, profilePath: profile === undefined ? undefined : path.resolve(profile) });
      console.log(resultText({ ...result, next: 'Restart your shell to load completion.' }, format));
    }
    return;
  }
  const log = !args.options.quiet && (args.options.verbose || args.options.debug);
  const start = performance.now();
  if (log) console.error('Running ' + command + (args.options.debug ? ' (' + process.platform + ' ' + process.arch + ')' : '') + '.');
  try {
    console.log(resultText(await dispatch(command, args), format));
  } finally {
    if (log && args.options.debug) console.error('Command finished in ' + Math.round(performance.now() - start) + ' ms.');
  }
}

const argv = process.argv.slice(2);
main(argv).catch(error => {
  const exitCode = errorStatus(error);
  const message = diagnosticText(error instanceof Error ? error.message : error);
  let json = false;
  try {
    const { values, positionals } = discover(argv);
    const syntax = commands[positionals.slice(0, 2).join(' ')] ?? '';
    json = values.json || values.format === 'json' || (!hasFileOutput(syntax) && values.output === 'json');
  } catch {}
  console.error(json ? JSON.stringify({ error: message, exitCode }) : productName + ': ' + message);
  process.exitCode = exitCode;
});
