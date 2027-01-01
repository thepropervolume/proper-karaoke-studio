import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { resolveSettings, settingsCommand, settingsFile } from '../src/cli/settings.mjs';

test('uses the existing profile across platforms and honors explicit settings path precedence', () => {
  const home = resolve('home');
  const cwd = resolve('current');
  const profile = join('tpv-karaoke-studio-cli', 'settings.json');
  assert.equal(settingsFile({}, { platform: 'win32', home, env: {} }), join(home, 'AppData', 'Roaming', profile));
  assert.equal(settingsFile({}, { platform: 'darwin', home, env: {} }), join(home, 'Library', 'Application Support', profile));
  assert.equal(settingsFile({}, { platform: 'linux', home, env: { XDG_CONFIG_HOME: 'relative' } }), join(home, '.config', profile));
  assert.equal(settingsFile({}, { platform: 'linux', home, env: { XDG_CONFIG_HOME: cwd } }), join(cwd, profile));
  assert.equal(settingsFile({}, { cwd, env: { KARASTUDIO_SETTINGS: 'environment.json' } }), join(cwd, 'environment.json'));
  assert.equal(settingsFile({ settings: 'explicit.json' }, { cwd, env: { KARASTUDIO_SETTINGS: 'environment.json' } }), join(cwd, 'explicit.json'));
});

test('applies command, environment, adjacent project, user, and default settings in precedence order', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'tpv-cli-settings-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'profile.json');
  const projectDirectory = join(cwd, 'song');
  await mkdir(projectDirectory);
  await writeFile(file, JSON.stringify({ alignmentEngine: 'whisperx', alignmentLanguage: 'es', separatorAdapter: 'demucs', ffmpegPath: 'profile-ffmpeg' }));
  await writeFile(join(projectDirectory, '.karastudiorc.json'), '\uFEFF' + JSON.stringify({ alignmentEngine: 'qwen', alignmentLanguage: 'pt' }));
  const choices = { settings: file, project: join('song', 'Song.tpv.json'), language: 'ko', ffmpeg: 'flag-ffmpeg' };
  const state = resolveSettings(choices, 'lyrics align', { cwd, env: { KARASTUDIO_ALIGNMENT_LANGUAGE: 'fr', KARASTUDIO_FFMPEG_PATH: 'env-ffmpeg', KARASTUDIO_LYRIC_FORMAT: '{"minLength":9,"targetLength":17,"maxLength":23}' } });
  assert.equal(state.settings.alignmentEngine, 'qwen');
  assert.equal(state.settings.alignmentLanguage, 'ko');
  assert.equal(state.settings.ffmpegPath, 'flag-ffmpeg');
  assert.equal(state.settings.separatorModel, 'htdemucs');
  assert.deepEqual(state.settings.lyricFormat, { minLength: 9, targetLength: 17, maxLength: 23 });
  assert.equal(state.sources.alignmentEngine, 'project');
  assert.equal(state.sources.alignmentLanguage, 'flag');
  assert.equal(state.sources.lyricFormat, 'environment');
  assert.equal(state.sources.separatorAdapter, 'user');
  assert.equal(state.sources.separatorModel, 'default');
  assert.equal(state.projectPath, join(projectDirectory, '.karastudiorc.json'));
  const explanation = settingsCommand('explain', { positional: ['alignmentEngine'], options: {} }, state);
  assert.equal(explanation.environment, 'KARASTUDIO_ALIGNMENT_ENGINE');
  assert.equal(explanation.flag, '--engine');
  assert.equal(explanation.projectConfig, true);
  assert.throws(() => resolveSettings({ ...choices, 'project-config': 'missing.json' }, 'lyrics align', { cwd, env: {} }), { exitCode: 66 });
  assert.equal(resolveSettings({ settings: file, python: 'ktools-interpreter' }, 'lyrics download', { cwd, env: {} }).settings.lyricAlignerExecutable, '');
});

test('edits only user overrides and reports invalid inputs without exposing file contents', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'tpv-cli-settings-write-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'profile.json');
  const config = join(cwd, '.karastudiorc.json');
  const env = { KARASTUDIO_ALIGNMENT_ENGINE: 'qwen', KARASTUDIO_UPDATE_MODE: 'install' };
  const args = { positional: ['alignmentLanguage', 'fr'], options: { settings: file } };
  await writeFile(config, '{"alignmentLanguage":"it"}');
  const read = (command: string) => resolveSettings(args.options, command, { cwd, env });
  assert.deepEqual(settingsCommand('get', { ...args, positional: ['alignmentLanguage'] }, read('settings get')), {
    path: file, key: 'alignmentLanguage', value: 'it', source: 'project',
  });
  settingsCommand('set', args, read('settings set'));
  const toggle = { ...args, positional: ['updateMode'] };
  assert.equal(settingsCommand('toggle', toggle, read('settings toggle')).settings.updateMode, 'off');
  assert.equal(settingsCommand('toggle', toggle, read('settings toggle')).settings.updateMode, 'notify');
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { alignmentLanguage: 'fr', updateMode: 'notify' });
  assert.equal(read('settings show').settings.updateMode, 'install');

  assert.throws(() => settingsCommand('set', { ...args, positional: ['alignmentEngine', 'unknown'] }, read('settings set')), { exitCode: 2 });
  const inPlace = resolveSettings({ settings: config }, 'settings set', { cwd, env });
  assert.throws(() => settingsCommand('set', args, inPlace), /must be separate/);
  assert.equal(await readFile(config, 'utf8'), '{"alignmentLanguage":"it"}');

  await writeFile(config, '{"separatorExecutable":"untrusted-value"}');
  assert.throws(() => read('settings show'), error => error.exitCode === 78 && !error.message.includes('untrusted-value'));
  await writeFile(config, 'sensitive-key-example');
  assert.throws(() => read('settings show'), error => error.exitCode === 78 && !error.message.includes('sensitive-key-example'));
});

test('CLI settings can inspect and save a syllable marker without changing lyric input notation', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'tpv-cli-syllable-marker-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'profile.json');
  const args = { positional: ['syllableMarker', '~'], options: { settings: file } };
  const state = (command: string, env = {}) => resolveSettings(args.options, command, { cwd, env });
  const explanation = settingsCommand('explain', { ...args, positional: ['syllableMarker'] }, state('settings explain'));
  assert.equal(explanation.default, '|');
  assert.match(explanation.description, /CLI lyric input uses slash notation/);
  assert.equal(settingsCommand('set', args, state('settings set')).settings.syllableMarker, '~');
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { syllableMarker: '~' });
  assert.equal(state('settings show', { KARASTUDIO_SYLLABLE_MARKER: '/' }).settings.syllableMarker, '/');
  assert.throws(() => settingsCommand('set', { ...args, positional: ['syllableMarker', 'a'] }, state('settings set')), { exitCode: 2 });
  assert.throws(() => state('settings show', { KARASTUDIO_SYLLABLE_MARKER: '🎵' }), { exitCode: 78 });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { syllableMarker: '~' });
});

test('export defaults and project audio selections respect higher-priority choices', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'studio-settings-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, '.karastudiorc.json'), JSON.stringify({ resolution: '720p', quality: 'maximum', lyricOffsetMs: -200 }));
  const { settings } = resolveSettings({ settings: 'user.json', language: 'de' }, 'song create', {
    cwd, env: { KARASTUDIO_LYRIC_OFFSET_MS: '-260' },
    audioSettings: { lyricSynchronization: { alignmentEngine: 'whisperx', alignmentLanguage: 'en' } },
  });
  assert.deepEqual([settings.resolution, settings.quality, settings.lyricOffsetMs, settings.alignmentLanguage], ['720p', 'maximum', -260, 'de']);
});
