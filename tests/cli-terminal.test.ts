/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { after, test } from 'node:test';
import { buildSync } from 'esbuild';
import { loadProject, saveProject } from '../src/domain/project-file.mjs';

const work = mkdtempSync(join(realpathSync(tmpdir()), 'karastudio-cli-'));
const cli = join(work, 'cli.cjs');
const settings = join(work, 'test-settings.json');
buildSync({
  entryPoints: ['src/cli/cli.mjs'],
  outfile: cli,
  bundle: true,
  platform: 'node',
  target: 'node24',
  loader: { '.wasm': 'binary' },
  define: { __STUDIO_EMBED_WASM__: 'true', __STUDIO_BUILD_INFO__: JSON.stringify({ commit: 'abc123', buildDate: '2026-12-02T17:00:00Z' }) },
});
after(() => rmSync(work, { recursive: true, force: true }));

function run(...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: work,
    env: { ...process.env, KARASTUDIO_SETTINGS: settings },
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.ifError(result.error);
  return result;
}

test('CLI prints contextual help and reports build metadata to automation', () => {
  const group = run('lyrics', '-h');
  assert.equal(group.status, 0);
  assert.match(group.stdout, /Usage:[\r\n]+ {2}karastudio-cli lyrics import/);
  const command = run('help', 'lyrics', 'align');
  assert.match(command.stdout, /--first-cue/);
  assert.match(command.stdout, /--from-cue/);
  assert.match(command.stdout, /Example:/);
  const version = run('-v', '-F', 'json');
  assert.equal(version.status, 0);
  assert.deepEqual(Object.keys(JSON.parse(version.stdout)), ['version', 'commit', 'buildDate']);
  assert.equal(JSON.parse(version.stdout).commit, 'abc123');
  assert.equal(version.stderr, '');
});

test('lyrics align can target a new project when lyrics are supplied', () => {
  const args = ['lyrics', 'align', '--engine', 'vultr', '--project', 'new.json.psj', '--audio', 'track.wav'];
  const creating = run(...args, '--lyrics', 'draft.txt');
  assert.notEqual(creating.status, 0);
  assert.match(creating.stderr, /--approve-cloud/);
  const existing = run(...args);
  assert.notEqual(existing.status, 0);
  assert.match(existing.stderr, /Project file not found/);
});

test('workflow, credential, and upgrade commands are discoverable from the bundled CLI grammar', () => {
  for (const [args, expected] of [
    [['song', 'create'], /--project-only.*--approve-cloud/],
    [['integrations', 'set-key'], /--from-stdin.*--from-file/],
    [['update', 'install'], /karastudio-cli update install/],
    [['update', 'download'], process.platform === 'win32'
      ? /karastudio-cli update download --output KaraStudio-Setup\.exe/ : /karastudio-cli update download --output KaraStudio\./],
    [['upgrade'], /karastudio-cli upgrade/],
  ] as const) {
    const help = run(...args, '--help');
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, expected);
  }
  const sourceUpdate = run('upgrade', '--json');
  assert.equal(sourceUpdate.status, 69);
  assert.match(sourceUpdate.stderr, /bundled with your installed copy/);
});

test('an export without an explicit destination uses artist and title beside the project', () => {
  const project = join(work, 'naming-project.json.psj');
  const args = ['--project', project, '--json'];
  assert.equal(run('project', 'init', '--artist', 'Juniper Arcade', '--title', 'Northbound Lights', ...args).status, 0);
  assert.equal(run('lyrics', 'set', '--text', 'Follow the lights', ...args).status, 0);
  const exported = run('export', 'lyrics', 'lrc', ...args);
  assert.equal(exported.status, 0, exported.stderr);
  const output = join(work, 'Juniper Arcade - Northbound Lights.lrc');
  assert.equal(JSON.parse(exported.stdout).output, output);
  assert.match(readFileSync(output, 'utf8'), /Follow the lights/);
  assert.match(run('export', 'lyrics', 'lrc', ...args).stderr, /Output already exists/);
});

test('batch CLI preserves order, reports JSON output paths and offers unused formats in completion', () => {
  const file = join(work, 'batch.json.psj');
  const directory = join(work, 'Batch Results');
  const args = ['--project', file, '--profile', join(work, 'disposable-profile'), '--json'];
  assert.equal(run('project', 'init', '--title', 'Demo', ...args).status, 0);
  assert.equal(run('lyrics', 'set', '--text', 'Sample', ...args).status, 0);
  const batch = ['export', 'batch', '--output-dir', directory, ...args];
  const saved = run(...batch, '--formats', 'SRT,lrc,json', '--lyric-offset-ms', '250');
  assert.equal(saved.status, 0, saved.stderr);
  assert.equal(saved.stderr, '');
  const { outputs } = JSON.parse(saved.stdout);
  assert.deepEqual(Object.keys(outputs), ['srt', 'lrc', 'json']);
  assert.equal(outputs.json, join(directory, 'Demo.json'));
  assert.equal(JSON.parse(readFileSync(outputs.json, 'utf8')).lyrics[0].startSeconds, 0.25);
  assert.equal(run(...batch, '--formats', 'srt,srt').status, 2);
  assert.equal(run(...batch, '--formats', 'mp4,unknown').status, 2);
  assert.match(run(...batch, '--formats', 'srt,lrc').stderr, /Output already exists/);
  assert.equal(run(...batch, '--formats', 'srt,lrc', '--force').status, 0);
  assert.equal(run('__complete', 'export', 'batch', '--formats', '@cursor=mp4,mp').stdout, 'mp4,mp3g\n');
});

test('song create uses every appearance section and accepts an explicit backdrop override', {
  skip: spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status !== 0, timeout: 45_000,
}, async () => {
  const folder = join(work, 'branded-workflow');
  const assets = join(folder, 'assets');
  const presets = join(folder, 'presets');
  mkdirSync(assets, { recursive: true });
  mkdirSync(presets);
  const makeMedia = (...args: string[]) => {
    const result = spawnSync('ffmpeg', ['-v', 'error', ...args], { windowsHide: true, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  const audio = join(assets, 'source.wav');
  const instrumental = join(assets, 'instrumental.wav');
  const backdrop = join(assets, 'Singer Stage.mp4');
  const titleBackground = join(assets, 'Title Stage.mp4');
  const opening = join(assets, 'Opening.mp4');
  const closing = join(assets, 'Closing.mp4');
  const logo = join(assets, 'Brand.svg');
  makeMedia('-f', 'lavfi', '-i', 'sine=duration=6', audio);
  makeMedia('-f', 'lavfi', '-i', 'color=c=purple:s=160x90:r=6:d=1', '-pix_fmt', 'yuv420p', backdrop);
  copyFileSync(audio, instrumental);
  for (const target of [titleBackground, opening, closing]) copyFileSync(backdrop, target);
  writeFileSync(logo, '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="44"><rect width="80" height="44" fill="#601ce9"/></svg>');

  const profile = join(folder, 'profile');
  const source = join(folder, 'Template.json.psj');
  const presetFile = join(presets, 'Stage.json');
  const lrc = join(folder, 'lyrics.lrc');
  const invoke = (...args: string[]) => {
    const result = run(...args, '--profile', profile, '--json');
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  writeFileSync(lrc, '[00:01.00]First line\n[00:04.00]Second line\n');
  invoke('project', 'init', '--project', source, '--title', 'Template title', '--duration', '6');
  const brandPalette = { colors: ['#601ce9', '#d5167a'] };
  const videoExportOptions = { resolution: '720p', quality: 'maximum', lyricOffsetMs: -170 };
  await saveProject(source, { ...await loadProject(source), brandPalette, videoExportOptions,
    audioSettings: { lyricFormatting: { syllableMarker: '+', lyricFormat: { minLength: 8, targetLength: 14, maxLength: 25 } } } });
  invoke('project', 'backdrop', backdrop, '--no-loop', '--project', source);
  const style = join(folder, 'lyrics-style.json');
  writeFileSync(style, JSON.stringify({
    font: 'mono', linesPerScreen: 6, progressBar: { enabled: true, y: 17, opacity: .5 },
    leadInCue: { enabled: false, minimumGap: 8 }, countdownBar: { enabled: true, minimumBreak: 9 },
  }));
  const presentation = join(folder, 'presentation.json');
  writeFileSync(presentation, JSON.stringify({
    titleCard: { enabled: true, title: 'Private template title', subtitle: 'Private template artist',
      footer: 'The Proper Volume', backgroundPath: titleBackground, backgroundLoop: false },
    logo: { path: logo, marginX: -2, width: 31 }, openingAnimation: { path: opening, speed: 1.5 },
    closingAnimation: { path: closing, exit: 'slide-right' },
  }));
  invoke('project', 'style', '--file', style, '--project', source);
  invoke('project', 'presentation', '--file', presentation, '--project', source);
  const savedPreset = invoke('presets', 'save', 'appearance', 'Branded Stage', '--project', source);
  invoke('presets', 'export', 'appearance', savedPreset.preset.id, '--output', presetFile);
  const portable = readFileSync(presetFile, 'utf8');
  assert.doesNotMatch(portable, /Private template (?:title|artist)/);
  const reference = JSON.parse(portable).style.backdrop.backgroundPath;
  assert.equal(isAbsolute(reference), false);
  assert.equal(reference.startsWith('~/') ? resolve(homedir(), reference.slice(2)) : resolve(presets, reference), backdrop);

  const create = (destination: string, ...overrides: string[]) => invoke('song', 'create', '--project-only',
    '--audio', audio, '--instrumental', instrumental, '--artist', 'New Artist', '--title', 'New Song',
    '--lyrics', lrc, '--timing', 'keep', '--appearance', presetFile, '--output-dir', join(folder, destination), ...overrides);
  const review = await loadProject(create('review').project);
  assert.deepEqual(review.videoExportOptions, videoExportOptions);
  assert.equal(review.audioSettings.lyricFormatting.syllableMarker, '+');
  assert.equal(review.backgroundPath, backdrop);
  assert.equal(review.backgroundLoop, false);
  assert.equal(review.title, 'New Song');
  assert.equal(review.artist, 'New Artist');
  assert.equal(review.lyricStyle.font, 'mono');
  assert.equal(review.lyricStyle.linesPerScreen, 6);
  assert.equal(review.lyricStyle.progressBar.enabled, true);
  assert.equal(review.lyricStyle.progressBar.y, 17);
  assert.equal(review.lyricStyle.progressBar.opacity, .5);
  assert.deepEqual(review.lyricStyle.leadInCue, { enabled: false, minimumGap: 8 });
  assert.equal(review.lyricStyle.countdownBar.enabled, true);
  assert.equal(review.lyricStyle.countdownBar.minimumBreak, 9);
  assert.equal(review.videoPresentation.titleCard.backgroundPath, titleBackground);
  assert.equal(review.videoPresentation.titleCard.backgroundLoop, false);
  assert.equal(review.videoPresentation.titleCard.title, '');
  assert.equal(review.videoPresentation.titleCard.subtitle, '');
  assert.equal(review.videoPresentation.titleCard.footer, 'The Proper Volume');
  assert.equal(review.videoPresentation.logo.path, logo);
  assert.equal(review.videoPresentation.logo.marginX, -2);
  assert.equal(review.videoPresentation.openingAnimation.path, opening);
  assert.equal(review.videoPresentation.openingAnimation.speed, 1.5);
  assert.equal(review.videoPresentation.closingAnimation.path, closing);
  assert.equal(review.videoPresentation.closingAnimation.exit, 'slide-right');
  assert.deepEqual(review.brandPalette, brandPalette);

  const packedPreset = join(presets, 'Stage with media.json');
  invoke('presets', 'export', 'appearance', savedPreset.preset.id, '--output', packedPreset,
    '--sections', 'title,backdrop', '--include-media');
  const packedStyle = JSON.parse(readFileSync(packedPreset, 'utf8')).style;
  assert.deepEqual(Object.keys(packedStyle), ['title', 'backdrop']);
  const packedBackdrop = resolve(dirname(packedPreset), packedStyle.backdrop.backgroundPath);
  const packedTitle = resolve(dirname(packedPreset), packedStyle.title.backgroundPath);
  assert.notEqual(packedBackdrop, backdrop);
  assert.notEqual(packedTitle, titleBackground);
  assert.deepEqual(readFileSync(packedBackdrop), readFileSync(backdrop));
  assert.deepEqual(readFileSync(packedTitle), readFileSync(titleBackground));

  const override = join(assets, 'Replacement Stage.mp4');
  renameSync(backdrop, override);
  const overridden = await loadProject(create('alternate review', '--backdrop', override, '--no-loop',
    '--resolution', '1080p', '--lyric-offset-ms', '80').project);
  assert.deepEqual(overridden.videoExportOptions, { resolution: '1080p', quality: 'maximum', lyricOffsetMs: 80 });
  assert.equal(overridden.backgroundPath, override);
  assert.equal(overridden.backgroundLoop, false);
  assert.deepEqual(overridden.videoPresentation, review.videoPresentation);
  assert.deepEqual(overridden.lyricStyle, review.lyricStyle);
  const { preset: imported } = invoke('presets', 'import', 'appearance', packedPreset);
  assert.equal(imported.style.backdrop.backgroundPath, packedBackdrop);
});

test('completion prints scripts and installs one managed stanza in a disposable profile', () => {
  const script = run('completion', 'powershell');
  assert.equal(script.status, 0, script.stderr);
  assert.match(script.stdout, /karastudio-cli/);
  assert.match(script.stdout, /tpv-karastudio/);
  assert.equal(run('completion', 'generate', 'powershell').stdout, script.stdout);
  assert.match(run('completion', '--help').stdout, /karastudio-cli completion install/);
  const profile = join(work, 'Profile.ps1');
  const original = '# Keep existing profile settings\n';
  writeFileSync(profile, original);
  const args = ['completion', 'install', 'powershell', '--profile-file', profile, '--json'];
  const installed = run(...args);
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(JSON.parse(installed.stdout).changed, true);
  assert.equal(JSON.parse(run(...args).stdout).changed, false);
  assert.ok(readFileSync(profile, 'utf8').startsWith(original));
  assert.equal(run('__complete', 'completion', 'install', '@cursor=po').stdout, 'powershell\n');
});

test('canonical CLI edits timings, saves flags and configures a separate desktop profile', () => {
  const project = join(work, 'studio-parity.json.psj');
  const profile = join(work, 'desktop-parity');
  const invoke = (...args: string[]) => {
    const result = run(...args, '--project', project, '--profile', profile, '--json');
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  invoke('project', 'init', '--title', 'Fixture', '--duration', '12');
  invoke('lyrics', 'set', '--text', 'Two words\nSecond cue');
  invoke('lyrics', 'split', '1', '--at', '3');
  invoke('lyrics', 'flag', '2');
  const marks = join(work, 'fixture-marks.json');
  writeFileSync(marks, '[0.5, 4, 7]');
  assert.equal(invoke('lyrics', 'time', 'line', '--marks', marks, '--end', '10').marks, 3);
  assert.equal(invoke('lyrics', 'flags').flaggedCues[0].startSeconds, 4);
  const copied = invoke('project', 'copy', '--output', join(work, 'parity-copy'));
  assert.match(copied.output, /parity-copy\.json\.psj$/);
  assert.equal(invoke('settings', 'desktop', 'alignmentEngine', 'qwen').settings.alignmentEngine, 'qwen');
  assert.equal(invoke('settings', 'desktop', 'alignmentEngine', '--default').value, 'whisperx');
  assert.equal(invoke('settings', 'desktop', 'alignmentEngine', '--reset').settings.alignmentEngine, 'whisperx');
});

test('CLI rejects conflicting or invalid alignment scopes before running an engine', () => {
  const mixed = run('lyrics', 'align', '--from-cue', '2', '--last-cue', '4', '--json');
  assert.equal(mixed.status, 2);
  assert.match(JSON.parse(mixed.stderr).error, /selects the rest of the song/);
  const reversed = run('lyrics', 'align', '--first-cue', '4', '--last-cue', '2', '--json');
  assert.equal(reversed.status, 2);
  assert.match(JSON.parse(reversed.stderr).error, /first and last cue numbers in order/);
  const standalone = run('lyrics', 'align', '--lyrics', 'draft.txt', '--from-cue', '2', '--json');
  assert.equal(standalone.status, 2);
  assert.match(JSON.parse(standalone.stderr).error, /existing cues/);
});

test('CLI preserves output paths, supports scripted JSON and reports usable exit codes', () => {
  assert.equal(run('project', 'init', '--title', 'Test Song', '-q').status, 0);
  const info = run('project', 'info', '--output', 'json');
  assert.equal(info.status, 0);
  assert.match(info.stdout, /"title":"Test Song"/);
  assert.equal(info.stderr, '');
  const invalidOutput = run('project', 'info', '--output', join(work, 'report.json'));
  assert.equal(invalidOutput.status, 2);
  assert.match(invalidOutput.stderr, /--output/);
  const text = run('project', 'info', '--debug');
  assert.match(text.stdout, /Title  Test Song/);
  assert.match(text.stderr, /Running project info/);
  assert.doesNotMatch(text.stdout, /\u001b/);
  const file = run('export', 'lyrics', 'json', '--output', 'lyrics.json', '--json');
  assert.equal(file.status, 0);
  assert.match(file.stdout, /lyrics\.json/);
  const missing = run('project', 'info', '--project', 'missing.tpv.json', '-F', 'json');
  assert.equal(missing.status, 66);
  assert.equal(missing.stdout, '');
  assert.equal(JSON.parse(missing.stderr).exitCode, 66);
  const unknown = run('project', 'info', '--bogus', '--json');
  assert.equal(unknown.status, 2);
  assert.equal(JSON.parse(unknown.stderr).exitCode, 2);
  assert.equal(run('lyrics', 'word').status, 2);
});

test('song import treats --output as a folder with no format option', () => {
  const parent = join(work, 'Music Library', 'Example Artist');
  mkdirSync(parent, { recursive: true });
  const sentinel = join(parent, 'Keep this recording.txt');
  writeFileSync(sentinel, 'Keep my library\n');
  const args = ['song', 'import', '--url', 'https://example.invalid/song.mp4', '--ffmpeg', join(work, 'missing-ffmpeg')];
  const intoLibrary = run(...args, '--output', parent + sep);
  assert.equal(intoLibrary.status, 1);
  assert.match(intoLibrary.stderr, /^KaraStudio: Could not start FFmpeg/);
  const intoNewFolder = run(...args, '--output-dir', join(parent, 'New Song'), '--json');
  assert.equal(intoNewFolder.status, 1);
  assert.match(JSON.parse(intoNewFolder.stderr).error, /Could not start FFmpeg/);
  assert.deepEqual(readdirSync(parent), ['Keep this recording.txt']);
  assert.equal(readFileSync(sentinel, 'utf8'), 'Keep my library\n');

  for (const options of [[], ['--output', parent, '--output-dir', join(parent, 'New Song')]]) {
    const rejected = run(...args, ...options);
    assert.equal(rejected.status, 2);
    assert.match(rejected.stderr, /--output .*--output-dir/);
  }
  const help = run('song', 'import', '--help');
  assert.match(help.stdout, /--output <existing-directory>.*--output-dir <new-directory>/);
  assert.doesNotMatch(help.stdout, /--output <mode>/);
  assert.equal(run('__complete', 'song', 'import', '--output', '@cursor=').stdout, '@file\n');
});

test('CLI completion command passes through script and candidate output', () => {
  const script = run('completion', 'generate', 'powershell');
  assert.equal(script.status, 0);
  assert.match(script.stdout, /Register-ArgumentCompleter/);
  const candidates = run('completion', 'candidates', '--', 'lyrics', 'al');
  assert.equal(candidates.status, 0);
  assert.equal(candidates.stdout.trim(), 'align');
});

test('appearance transfers expose section choices in CLI help and completion', () => {
  const result = run('presets', 'import', '--help');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /<appearance\|palette\|lyrics\|title>/);
  assert.match(result.stdout, /all available sections and custom fonts by default/);
  assert.equal(run('__complete', 'presets', 'save', '@cursor=app').stdout, 'appearance\n');
  assert.equal(run('__complete', 'presets', 'export', 'appearance', 'Stage', '--sections', '@cursor=t').stdout, 'title\n');
  assert.equal(run('__complete', 'presets', 'export', 'appearance', 'Stage', '--sections', '@cursor=lyrics,b').stdout, 'lyrics,backdrop\n');
  assert.equal(run('__complete', 'presets', 'export', 'appearance', 'Stage', '@cursor=--sections=title,ti').stdout, '');
  assert.equal(run('__complete', 'presets', 'export', 'appearance', 'Stage', '@cursor=--incl').stdout, '--include-media\n');
  assert.equal(run('__complete', 'presets', 'inspect', '@cursor=').stdout, '@file\n');
  assert.equal(run('__complete', 'song', 'create', '--appearance', '@cursor=').stdout, '@file\n');
});
