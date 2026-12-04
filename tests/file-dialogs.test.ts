import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { defaultProjectFile, launchProjectFile, studioProjectFileName } from '../src/domain/project-filename.mjs';
import fileDialogs from '../src/main/file-dialogs.cjs';

test('project associations handle local paths and file URLs with the launching working directory', () => {
  const directory = path.resolve('project fixtures');
  const project = path.join(directory, 'Karaoke #1.json.psj');
  const previous = path.join(directory, 'Karaoke #1.tpv.json');
  assert.equal(launchProjectFile([project], directory), project);
  assert.equal(launchProjectFile(['--flag', 'Karaoke #1.json.psj'], directory), project);
  assert.equal(launchProjectFile([pathToFileURL(project).href], directory), project);
  assert.equal(launchProjectFile([previous], directory), previous);
  assert.equal(launchProjectFile(['--studio-project=' + previous], directory), previous);
  assert.equal(launchProjectFile(['https://example.test/song', 'settings.json'], directory), null);
  assert.equal(studioProjectFileName('Karaoke.json.psj'), 'Karaoke.json.psj');
  assert.equal(studioProjectFileName('Karaoke.psj'), 'Karaoke.json.psj');
  assert.equal(studioProjectFileName('Karaoke.tpv.json'), 'Karaoke.json.psj');
});

test('the CLI defaults to new project names and retains older default projects', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'tpv-project-filename-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const current = path.join(directory, 'studio.json.psj');
  const previous = path.join(directory, 'studio.tpv.json');
  assert.equal(defaultProjectFile(directory), current);
  await writeFile(previous, '{}');
  assert.equal(defaultProjectFile(directory), previous);
  await writeFile(current, '{}');
  assert.equal(defaultProjectFile(directory), current);
});

test('picker directory survives restart, ignores cancellation, and falls back to the open project', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'tpv-picker-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const session = path.join(directory, 'session'), assets = path.join(directory, 'assets');
  await Promise.all([mkdir(session), mkdir(assets)]);
  const history = path.join(directory, 'file-dialog-directory.json');
  const seen: (string | undefined)[] = [];
  let result = { canceled: true, filePaths: [] as string[] };
  const dialog = {
    async showOpenDialog(_: unknown, options: { defaultPath?: string }) { seen.push(options.defaultPath); return result; },
    async showSaveDialog(_: unknown, options: { defaultPath?: string }) { seen.push(options.defaultPath); return { canceled: true }; },
  };
  const create = () => fileDialogs.createFileDialogs(dialog, history, () => ({}), () => assert.fail('Could not save picker history.'));
  const initial = create();
  initial.currentProject(path.join(session, 'song.json.psj'));
  await initial.open({});
  result = { canceled: false, filePaths: [path.join(assets, 'lyric.lrc')] };
  await initial.open({});
  result = { canceled: true, filePaths: [path.join(session, 'unused.lrc')] };
  const restarted = create();
  restarted.currentProject(path.join(session, 'song.json.psj'));
  await restarted.open({});
  await restarted.save({ defaultPath: 'next.json.psj' });
  await rmdir(assets);
  await restarted.open({});
  assert.deepEqual(seen, [session, session, assets, path.join(assets, 'next.json.psj'), session]);
});
