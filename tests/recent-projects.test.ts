/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import recentProjects from '../src/main/recent-projects.cjs';

const { createRecentProjects } = recentProjects;

async function temporaryDirectory(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'studio-recents-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('recent projects persist in most-recent order, with ten unique paths', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'profile', 'recent-projects.json');
  const history = createRecentProjects(file);
  assert.deepEqual(history.list(), []);
  const projects = Array.from({ length: 12 }, (_, index) => join(directory, `${index}.tpv.json`));
  for (const project of projects) history.remember(project);
  assert.deepEqual(createRecentProjects(file).list(), projects.slice(-10).reverse());
  const sameProject = `${directory}${sep}drafts${sep}..${sep}5.tpv.json`;
  history.remember(sameProject);
  assert.deepEqual(history.list(), [projects[5], ...projects.slice(-10).reverse().filter(project => project !== projects[5])]);
  assert.deepEqual(await readdir(join(directory, 'profile')), ['recent-projects.json']);
});

test('recent projects recover from malformed history and ignore invalid entries', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'recent-projects.json');
  const history = createRecentProjects(file);
  await writeFile(file, '{');
  assert.deepEqual(history.list(), []);
  const project = join(directory, 'project.JSON');
  await writeFile(file, JSON.stringify([null, 1, '../relative.json', project, project]));
  assert.deepEqual(history.list(), [project]);
  assert.deepEqual(history.remember('other-relative.json'), [project]);
  const another = join(directory, 'project-without-an-extension');
  assert.deepEqual(history.remember(another), [another, project]);
  assert.deepEqual(createRecentProjects(file).list(), [another, project]);
});

test('recent project clearing and path casing follow the application profile and platform', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'recent-projects.json');
  const history = createRecentProjects(file);
  const first = join(directory, 'Demo.tpv.json');
  const second = join(directory, 'DEMO.tpv.json');
  assert.deepEqual(history.remember(first), [first]);
  const secondWindow = createRecentProjects(file);
  assert.deepEqual(secondWindow.remember(second), process.platform === 'win32' ? [second] : [second, first]);
  assert.deepEqual(history.clear(), []);
  assert.deepEqual(secondWindow.list(), []);
});

test('a failed history write cleans up the temporary file', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'recent-projects.json');
  await mkdir(file);
  const history = createRecentProjects(file);
  assert.throws(() => history.remember(join(directory, 'demo.json')));
  assert.deepEqual(await readdir(directory), ['recent-projects.json']);
});
