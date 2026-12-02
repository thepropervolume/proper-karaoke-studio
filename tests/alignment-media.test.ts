/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { findProjectLeadAudio } from '../src/main/alignment-media.cjs';

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'tpv-project-lead-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = await realpath(root);
  const project = join(directory, 'Song.tpv.json');
  const source = join(directory, 'Original.wav');
  const stems = project + '.stems';
  await Promise.all([writeFile(project, '{}'), writeFile(source, 'original audio'), mkdir(stems)]);
  async function track(folder: string, seconds: number, filename = 'Lead Vocals.wav') {
    const directory = join(stems, folder);
    await mkdir(directory, { recursive: true });
    const file = join(directory, filename);
    await writeFile(file, 'stem audio');
    await utimes(file, seconds, seconds);
    return file;
  }
  return { directory, project, source, stems, track };
}

test('uses the newest compatible exact lead in the saved project stem folder', async t => {
  const { project, source, track } = await fixture(t);
  const old = await track('tpv-separated-old111', 1_700_000_000);
  const good = await track('tpv-mvsep-good12', 1_700_000_100);
  const wrongDuration = await track('tpv-separated-bad123', 1_700_000_200);
  await track('tpv-separated-mix123', 1_700_000_300, 'Vocals.wav');
  await track('unrecognized-run', 1_700_000_400);
  const durations = new Map([[source, 189], [old, 189], [good, 188.91], [wrongDuration, 180]]);
  const visited: string[] = [];
  const result = await findProjectLeadAudio(project, source, 'custom-ffmpeg', {
    probe: async (file: string, executable: string) => {
      assert.equal(executable, 'custom-ffmpeg');
      visited.push(file);
      return durations.get(file);
    },
  });
  assert.equal(result, good);
  assert.deepEqual(visited, [source, wrongDuration, good]);
});

test('does not follow linked locations or nested output directories', async t => {
  const { directory, project, source, stems, track } = await fixture(t);
  await track('tpv-separated-one123/nested', 1_700_000_000);
  const outside = join(directory, 'outside');
  await mkdir(outside);
  await writeFile(join(outside, 'Lead Vocals.wav'), 'outside audio');
  await symlink(outside, join(stems, 'tpv-separated-lnk123'), process.platform === 'win32' ? 'junction' : 'dir');
  const inputs: string[] = [];
  const probe = async (file: string) => { inputs.push(file); return 189; };
  assert.equal(await findProjectLeadAudio(project, source, 'ffmpeg', { probe }), null);

  const otherProject = join(dirname(project), 'Other.tpv.json');
  await writeFile(otherProject, '{}');
  await symlink(outside, otherProject + '.stems', process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(await findProjectLeadAudio(otherProject, source, 'ffmpeg', { probe }), null);
  assert.deepEqual(inputs, []);
});

test('falls back when the source cannot be verified and skips the currently selected lead', async t => {
  const { project, source, track } = await fixture(t);
  const lead = await track('', 1_700_000_000);
  const inputs: string[] = [];
  const probe = async (file: string) => {
    inputs.push(basename(file));
    throw new Error('no duration');
  };
  assert.equal(await findProjectLeadAudio(project, undefined, 'ffmpeg', { probe }), null);
  assert.equal(await findProjectLeadAudio(project, lead, 'ffmpeg', { probe }), null);
  assert.equal(await findProjectLeadAudio(project, source, 'ffmpeg', { probe }), null);
  assert.deepEqual(inputs, ['Original.wav']);
});
