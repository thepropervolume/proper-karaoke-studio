/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { after, test } from 'node:test';
import { buildSync } from 'esbuild';

const work = mkdtempSync(join(tmpdir(), 'karastudio-cli-'));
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

test('workflow, credential, and upgrade commands are discoverable from the bundled CLI grammar', () => {
  for (const [args, expected] of [
    [['song', 'create'], /--project-only.*--approve-cloud/],
    [['integrations', 'set-key'], /--from-stdin.*--from-file/],
    [['update', 'install'], /karastudio-cli update install/],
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
  assert.equal(run('__complete', 'presets', 'inspect', '@cursor=').stdout, '@file\n');
  assert.equal(run('__complete', 'song', 'create', '--appearance', '@cursor=').stdout, '@file\n');
});
