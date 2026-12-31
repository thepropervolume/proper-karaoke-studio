/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { stripVTControlCharacters } from 'node:util';
import { appearanceSections } from '../domain/appearance-presets.ts';
import credentialsStore from '../main/provider-credentials.cjs';
import { updateDownloadExample } from './desktop-runtime.mjs';

const commandsByGroup = {
  app: 'Launch KaraStudio, request a safe quit, or inspect the activity log.',
  project: 'Create, open, inspect, and style karaoke projects.',
  song: 'Import a recording into a KaraStudio project or build a karaoke review package.',
  audio: 'Download source audio or separate it into stems.',
  stems: 'Inspect, edit, and separate the tracks that make up a project.',
  lyrics: 'Fetch, format, edit, shift, and synchronize lyrics.',
  singers: 'Configure singers and assign lyric cues.',
  export: 'Render a video, timed lyrics, portable kit, or karaoke review package.',
  models: 'Inspect and download verified separation models.',
  settings: 'Read, change, and explain preferences.',
  fonts: 'List and import fonts into the desktop profile.',
  presets: 'Manage shared appearance presets and brand palettes.',
  recent: 'Manage recent desktop projects.',
  recovery: 'List, restore, and discard recovery drafts.',
  shortcuts: 'Edit desktop keyboard shortcuts.',
  integrations: 'Inspect provider credential sources and verify connections.',
  completion: 'Print or install shell completion for the current user.',
  update: 'Check for signed KaraStudio releases.',
  upgrade: 'Install a verified KaraStudio update.',
};

const examples = {
  'app open': 'app open',
  'app quit': 'app quit',
  'app logs': 'app logs --limit 20',
  'project init': 'project init --title "First Song" --artist "Artist"',
  'project info': 'project info --project "Song.json.psj"',
  'project open': 'project open --project "Song.json.psj"',
  'project import-kit': 'project import-kit "Song.tpvkit" --project "Song.json.psj"',
  'project metadata': 'project metadata --bpm 112 --key "B minor" --dj-code TPV --track-number 007 --studio "The Proper Volume"',
  'project backdrop': 'project backdrop "Stage Loop.mp4"',
  'project style': 'project style --set "countdownBar.enabled=true"',
  'project presentation': 'project presentation --set "titleCard.enabled=true"',
  'project copy': 'project copy --project "Song.json.psj" --output "Alternate.json.psj"',
  'project relink': 'project relink stem:1 "Stem.wav"',
  'song create': 'song create --audio "Song.wav" --lyrics "Song.txt" --artist "Artist" --title "Song" --output-dir "Song-karaoke"',
  'song import': 'song import --url "https://example.com/recording.mp4" --output "Music Library"',
  'audio process': 'audio process --audio "Song.wav" --output "stems"',
  'audio download': 'audio download --url "https://example.com/recording.mp4" --output "Song.wav"',
  'audio models': 'audio models --adapter demucs',
  'stems edit': 'stems edit 1 --volume 0.5',
  'stems remove': 'stems remove 1',
  'stems separate': 'stems separate "Song.wav" --output-dir "stems"',
  'stems models': 'stems models --adapter audio-separator',
  'stems add': 'stems add "Instrumental.wav" --role instrumental',
  'stems list': 'stems list --format json',
  'lyrics import': 'lyrics import "Song.lrc"',
  'lyrics show': 'lyrics show 1',
  'lyrics set': 'lyrics set "Song.txt"',
  'lyrics line': 'lyrics line 1 --start 3.25 --end 7',
  'lyrics word': 'lyrics word 1 2 --start 4 --end 4.5',
  'lyrics download': 'lyrics download --artist "Artist" --title "Song" --output-dir "lyrics"',
  'lyrics setup': 'lyrics setup --engine whisperx --status',
  'lyrics languages': 'lyrics languages --engine qwen',
  'lyrics align': 'lyrics align --project "Song.json.psj" --first-cue 12 --last-cue 17',
  'lyrics format': 'lyrics format --lyrics "Song.txt" --output "Formatted.txt"',
  'lyrics find': 'lyrics find "open the door" --project "Song.json.psj"',
  'lyrics replace': "lyrics replace '([Aa])gain' '$1way' --regex --first",
  'lyrics copy': 'lyrics copy 2:1 2:2 3 --at 00:42.500',
  'lyrics move': 'lyrics move 2:1 2:2 3 --offset-ms=-125',
  'lyrics shift': 'lyrics shift 2 3 --offset-ms=-250',
  'lyrics split': 'lyrics split 4 --at 00:15.250',
  'lyrics merge': 'lyrics merge 4 next',
  'lyrics delete': 'lyrics delete 4',
  'lyrics split-words': 'lyrics split-words 4 5',
  'lyrics suggest-syllables': 'lyrics suggest-syllables 4 --language en',
  'lyrics flag': 'lyrics flag 7 11',
  'lyrics boundary': 'lyrics boundary 4 2 --at 14.5',
  'lyrics time': 'lyrics time line --marks times.json --end 00:30',
  'singers edit': 'singers edit 2 --name "Harmony" --color "#fe9090" --upcoming-color "#ffd1d180"',
  'singers assign': 'singers assign 2 5 8',
  'export video': 'export video --output "Karaoke.mp4" --resolution 1080p',
  'export batch': 'export batch --project "Song.json.psj" --formats cdg,mp4,tpvkit --output-dir "Karaoke"',
  'export package': 'export package --project "Song.json.psj" --output-dir "Karaoke Review"',
  'export lyrics': 'export lyrics lrc --output "Song.lrc"',
  'export kit': 'export kit --output "Song.tpvkit"',
  'models download': 'models download "UVR-MDX-NET-Inst_HQ_3.onnx"',
  'settings show': 'settings show --format json',
  'models list': 'models list --format json',
  'settings set': 'settings set alignmentLanguage en',
  'settings get': 'settings get alignmentLanguage',
  'settings toggle': 'settings toggle updateMode',
  'settings explain': 'settings explain alignmentEngine',
  'settings desktop': 'settings desktop alignmentEngine qwen',
  'fonts import': 'fonts import "Vocal.ttf"',
  'presets save': 'presets save appearance "Blue Stage" --project "Song.json.psj"',
  'presets apply': 'presets apply appearance "Blue Stage"',
  'presets inspect': 'presets inspect "Blue Stage.json"',
  'presets import': 'presets import appearance "Blue Stage.json" --sections lyrics',
  'presets export': 'presets export appearance "Blue Stage" --output "Blue Stage.json"',
  'recovery restore': 'recovery restore DRAFT_ID --output "Recovered.json.psj"',
  'shortcuts set': 'shortcuts set split-line Control+Enter',
  completion: 'completion powershell',
  'completion install': 'completion install powershell',
  'update status': 'update status',
  'update download': updateDownloadExample(),
  'update install': 'update install',
  upgrade: 'upgrade',
  'integrations verify': 'integrations verify vultr',
  'integrations set-key': 'integrations set-key vultr --from-file "vultr.inference.credentials"',
  'integrations credential-file': 'integrations credential-file vultr --create',
};

export const globalOptions = {
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  quiet: { type: 'boolean', short: 'q' },
  format: { type: 'string', short: 'F' },
  output: { type: 'string' },
  json: { type: 'boolean' },
  verbose: { type: 'boolean' },
  debug: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  project: { type: 'string' },
  settings: { type: 'string' },
  'project-config': { type: 'string' },
  profile: { type: 'string', directory: true },
};

export const hasFileOutput = syntax => /--output(?=[ =]|$)/.test(syntax);

const separationCredentials = ['dango-ai', 'mvsep', 'gaudio'];
const alignmentCredentials = ['vultr', 'audioshake'];
const credentialHelpTargets = {
  audio: separationCredentials,
  'audio process': separationCredentials,
  stems: separationCredentials,
  'stems separate': separationCredentials,
  lyrics: [...alignmentCredentials, 'genius'],
  'lyrics align': alignmentCredentials,
  'lyrics download': ['genius'],
  song: Object.keys(credentialsStore.credentialProviders),
  'song create': Object.keys(credentialsStore.credentialProviders),
  integrations: [...separationCredentials, ...alignmentCredentials],
  'integrations list': [...separationCredentials, ...alignmentCredentials],
  'integrations credential-file': Object.keys(credentialsStore.credentialProviders),
  'integrations set-key': [...separationCredentials, ...alignmentCredentials],
  'integrations verify': [...separationCredentials, ...alignmentCredentials],
};

function credentialHelp(target) {
  const ids = target ? credentialHelpTargets[target] : Object.keys(credentialsStore.credentialProviders);
  if (!ids) return [];
  return ['', 'Provider credentials',
    '  Priority: explicit CLI credential, manually saved key, valid profile file, then environment.',
    '  Use integrations set-key with --from-stdin or --from-file to save a key securely.',
    '  Cloud commands accept --credential-file provider=path or --credential-stdin provider.',
    '  The default file directory is ~/.config/tpv-ktools.',
    '  $XDG_CONFIG_HOME/tpv-ktools takes precedence when set to an absolute path.',
    '  KARASTUDIO_CREDENTIALS_DIR selects a different credential directory.',
    ...ids.map(id => {
      const { name, variables, file, format, aliases } = credentialsStore.credentialProviders[id];
      return `  ${name}  ${variables.join(aliases ? ' or ' : ' + ')}  |  ${file} (${format})`;
    }),
  ];
}

function usage(commandName, command, syntax, standaloneCommands) {
  const project = standaloneCommands.has(command) ? '' : ' [--project <file>]';
  return commandName + ' ' + command + syntax + project + ' [--settings <file>] [options]';
}

function presetHelp(target) {
  const sectionNote = 'Use --sections with a comma-separated list: ' + appearanceSections.join(', ') + '.';
  if (target === 'presets' || target === 'presets apply' || target === 'presets save') {
    return ['', 'Appearance presets share lyric styling, backdrop, title-screen styling, logo, animations, and palette.',
      'Title and subtitle text stay with the project. Legacy lyrics and title kinds select one section.',
      ...(target === 'presets apply' ? [sectionNote] : []),
      ...(target === 'presets save' ? ['For appearance, --file reads a preset exported by KaraStudio.'] : [])];
  }
  if (target === 'presets import' || target === 'presets export') {
    const fontNote = target === 'presets export'
      ? 'Use --no-font to keep verified font references and omit embedded files.'
      : 'Use --no-font to use bundled fonts for the imported appearance sections.';
    return ['', 'Appearance preset transfers include all available sections and custom fonts by default.', sectionNote,
      'Use --fonts to choose lyrics or title fonts. Media references are relative to your home or the preset.', fontNote,
      ...(target === 'presets export' ? ['Use --include-media to copy media beside an appearance or title preset.'] : [])];
  }
  return [];
}

export function commandHelp({ commandName, productName, version, commands, standaloneCommands }, target = '') {
  const globals = [
    'Options:',
    '  -h, --help           Show help for this command or group.',
    '  -v, --version        Show version, commit, and build date.',
    '  -F, --format <mode>  Format the result as text or json. [default: text]',
    '      --json           Shortcut for --format json.',
    '  -q, --quiet          Suppress progress messages.',
    '      --verbose        Log command execution on stderr.',
    '      --debug          Include diagnostic details on stderr.',
    '      --no-color       Suppress ANSI color. Respects NO_COLOR.',
    '      --settings <file>  Use this CLI preferences file.',
    '      --project-config <file>  Use this project configuration.',
    '      --profile <folder>  Use this desktop profile for desktop assets and preferences.',
  ];
  if (target === 'completion') {
    return [commandsByGroup.completion, '', 'Usage:',
      '  ' + commandName + ' completion' + commands.completion,
      '  ' + commandName + ' completion install' + commands['completion install'], '',
      'Omit the shell to detect it. The install action loads completion when the shell next starts.', '',
      'Examples:', '  ' + commandName + ' completion powershell', '  ' + commandName + ' completion install bash'].join('\n');
  }
  if (Object.hasOwn(commands, target)) {
    const project = standaloneCommands.has(target) ? [] : ['      --project <file>   Use this project file. [default: studio.json.psj]'];
    const output = hasFileOutput(commands[target]) ? [] : ['      --output <mode>    Alias for --format.'];
    const tools = ['song import', 'song create', 'audio download', 'audio process'].includes(target)
      ? ['', 'Use KARASTUDIO_YT_DLP or --yt-dlp to choose a different downloader.',
        'Install FFmpeg on PATH or set --ffmpeg to its executable.'] : [];
    if (target === 'lyrics find' || target === 'lyrics replace') tools.push('',
      'Searches visible cue text, ignoring case by default. Use --regex for JavaScript expressions.',
      target === 'lyrics find' ? 'Each match includes its cue and word or line start time.' : 'Replaces all matches unless --first is set. Use $1 or $<name> for captured text.');
    if (target === 'project presentation') tools.push('',
      'Use --set titleCard.autoDuration=true for independent opening and closing titles (minDuration=2, maxDuration=4 seconds).',
      'Use --set openingAnimation.autoSpeed=true --set closingAnimation.autoSpeed=true to fit each clip (minSpeed=1, maxSpeed=2).',
      'Use --set "openingAudio.path=Intro.wav" for MP4 audio starting at the first frame.',
      'Use --set openingAudio.overlapSong=false to stop it at the song start.',
      'Use --set openingAudio.fourClicks=true to add four beats before the first timed lyric in MP4 and MP3+G.',
      'The count-in is off by default and uses the song tempo or 120 BPM when unset.');
    if (target === 'lyrics shift') tools.push('', 'Omit line numbers to shift all cues and words. Negative offsets move lyrics earlier.');
    if (target === 'lyrics copy' || target === 'lyrics move') tools.push('',
      'Use one-based line numbers or line:word pairs. A selected line includes all its words.',
      target === 'lyrics copy' ? 'Create new lines starting at --at, retaining relative gaps and singers.' : 'Move the selection together. Negative offsets move it earlier.');
    if (target === 'song import') tools.push('', 'Use --output to create a song folder inside an existing directory.',
      'Use --output-dir to name the new song folder yourself.');
    if (target === 'export batch') tools.push('', 'Choose comma-separated formats in export order. Use mp3g for a CD+G and MP3 ZIP.',
      'Existing outputs require --force. A failed render leaves completed files in place and the remaining formats still run.',
      'Lyric offsets apply to playback exports. Kits and original-cdg preserve the original timing.');
    if (target === 'song create') tools.push('', 'Use --project-only to save a review-ready .psj without exporting.',
      'Use --audio with --instrumental and --lead-vocal to reuse prepared stems.',
      'Use --require-lead to prevent AI Sync from falling back to the original mix.',
      'Use --appearance to apply a preset. --backdrop overrides its main media, and --no-loop turns off looping.');
    return [commandsByGroup[target.split(' ')[0]], '', 'Usage:', '  ' + usage(commandName, target, commands[target], standaloneCommands),
      '', ...globals, ...project, ...output, ...tools, ...presetHelp(target), ...credentialHelp(target), '', 'Example:', '  ' + commandName + ' ' + (examples[target] ?? target)].join('\n');
  }
  if (target) {
    const members = Object.entries(commands).filter(([name]) => name.startsWith(target + ' '));
    return [commandsByGroup[target], '', 'Usage:', ...members.map(([name, syntax]) => '  ' + usage(commandName, name, syntax, standaloneCommands)),
      '', ...globals, ...presetHelp(target), ...credentialHelp(target), '', 'Examples:', ...members.filter(([name]) => examples[name]).slice(0, 3).map(([name]) => '  ' + commandName + ' ' + examples[name])].join('\n');
  }
  const groups = [...new Set(Object.keys(commands).map(name => name.split(' ')[0]))];
  return [productName + ' ' + version, '', 'Usage:', '  ' + commandName + ' <group> <command> [options]',
    '  ' + commandName + ' <group> --help', '', 'Groups:', ...groups.map(group => '  ' + group.padEnd(15) + commandsByGroup[group]),
    '', ...globals, ...credentialHelp(), '', 'Example:', '  ' + commandName + ' ' + examples['song create']].join('\n');
}

export function outputFormat(options, hasFileOutput) {
  const mode = options.format ?? (!hasFileOutput ? options.output : undefined);
  if (mode !== undefined && mode !== 'text' && mode !== 'json') {
    const flag = options.format === undefined ? '--output' : '--format';
    throw Object.assign(new Error('Choose text or json for ' + flag + '.'), { exitCode: 2 });
  }
  if (options.json && mode && mode !== 'json') {
    throw Object.assign(new Error('Use --json or --format text.'), { exitCode: 2 });
  }
  return options.json ? 'json' : mode ?? 'text';
}

const label = key => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, first => first.toUpperCase());

function printable(value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return stripVTControlCharacters(value).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
  return String(value);
}

function lines(value, depth = 0) {
  const indent = '  '.repeat(depth);
  if (value === null || typeof value !== 'object') return [indent + printable(value)];
  if (Array.isArray(value)) {
    if (!value.length) return [indent + '(none)'];
    return value.flatMap(item => {
      const [first, ...rest] = lines(item, depth + 1);
      return [indent + '- ' + first.slice(indent.length + 2), ...rest];
    });
  }
  return Object.entries(value).flatMap(([key, item]) =>
    item !== null && typeof item === 'object'
      ? [indent + label(key), ...lines(item, depth + 1)]
      : [indent + label(key) + '  ' + printable(item).replaceAll('\n', '\n' + indent + '  ')]);
}

export function resultText(value, format) {
  return format === 'json' ? JSON.stringify(value) : lines(value).join('\n');
}

export function errorStatus(error) {
  if (error?.exitCode) return error.exitCode;
  const code = error?.code ?? error?.cause?.code;
  if (typeof code === 'string' && code.startsWith('ERR_PARSE_ARGS_')) return 2;
  if (code === 'ENOENT' || code === 'ENOTDIR') return 66;
  if (code === 'configuration' || code === 'trust') return 78;
  if (code === 'network') return 75;
  if (code === 'EACCES' || code === 'EPERM') return 77;
  if (code === 'ABORT_ERR') return 130;
  if (['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND'].includes(code)) return 69;
  if (['EAGAIN', 'ETIMEDOUT', 'ECONNRESET'].includes(code)) return 75;
  if (code === 'EEXIST' || code === 'ENOSPC') return 73;
  return 1;
}

export function diagnosticText(value, env = process.env) {
  const secrets = Object.entries(env)
    .filter(([key, secret]) => /(?:TOKEN|API_KEY|APP_KEY|SECRET|PASSWORD|CREDENTIAL)$/i.test(key) && typeof secret === 'string' && secret.trim().length >= 4)
    .map(([, secret]) => secret.trim()).sort((first, second) => second.length - first.length);
  let message = stripVTControlCharacters(String(value)).replace(/https?:\/\/[^\s<>'"]+/gi, '[URL]');
  for (const secret of secrets) message = message.replaceAll(secret, '[redacted]');
  return message.replace(/\b(Authorization|Cookie|Set-Cookie)\s*:[^\r\n]*/gi, '$1: [redacted]')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').slice(-10_000);
}
