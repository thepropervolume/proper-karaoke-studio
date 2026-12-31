/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { bundledStudioRuntime } from '../src/cli/desktop-runtime.mjs';
import { installStudioUpdate, requireClosed, studioProcessIds } from '../src/cli/update-install.mjs';

const args = { positional: [], options: {} };

async function temp(t: TestContext) {
  const directory = await mkdtemp(path.join(tmpdir(), 'karastudio-upgrade-fixture-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function fixture(t: TestContext, platform = 'win32', kind = 'nsis', extension = '.exe') {
  const version = '0.26.8';
  const latestVersion = '0.26.9';
  const payload = Buffer.from('Synthetic installer contents.');
  const digest = createHash('sha256').update(payload).digest('hex');
  const arch = 'x64';
  const file = 'karastudio' + extension;
  const artifacts = [{ platform, arch, kind, file, bytes: payload.length, sha256: digest }];
  const manifest = Buffer.from(JSON.stringify({ format: 1, product: 'studio', version: latestVersion, artifacts }));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const envelope = { payload: manifest.toString('base64url'), signature: sign(null, manifest, privateKey).toString('base64url') };
  const calls: string[] = [];
  const launched: { program: string; arguments_: string[]; options: Record<string, unknown> }[] = [];
  const cacheDirectory = await temp(t);
  const controls = { changed: false, blockedAtHandoff: false };
  const context = {
    version, platform, arch, publicKey: publicKey.export({ format: 'pem', type: 'spki' }), cacheDirectory,
    async resolveDesktop() { return { kind, installable: true }; },
    async fetchImpl(url: string) {
      if (url.endsWith('.json')) { calls.push('check'); return Response.json(envelope); }
      calls.push('download');
      assert.equal(url, 'https://release.thepropervolume.com/studio/v' + latestVersion + '/' + file);
      return new Response(controls.changed ? 'Unexpected contents.' : payload);
    },
    async ensureClosed(target: string) {
      assert.equal(target, platform);
      if (controls.blockedAtHandoff && calls.includes('download')) throw Object.assign(new Error('KaraStudio is running.'), { exitCode: 75 });
      calls.push('closed');
    },
    async choices() { return { global: true, location: 'C:\\Studio', values: { 'add-cli': true } }; },
    async runSetup(program: string, command: string) {
      calls.push('launch');
      launched.push({ program, arguments_: [command], options: {} });
      return 42;
    },
    async start(program: string, arguments_: string[], options: Record<string, unknown>) {
      calls.push('launch');
      launched.push({ program, arguments_, options });
    },
  };
  return { context, controls, calls, digest, payload, latestVersion, launched };
}

test('Windows upgrades exempt only their own host and stop on unreliable process checks', async () => {
  const self = process.pid;
  await requireClosed('win32', undefined, async () => ({ stdout: self + '\r\n' }));
  await assert.rejects(requireClosed('win32', undefined, async () => ({ stdout: self + '\r\n' + (self + 1) })),
    { exitCode: 75, message: /another bundled command is running/ });
  for (const probe of [
    async () => ({ stdout: '' }),
    async () => ({ stdout: String(self + 1) }),
    async () => { throw new Error('Enumeration failed'); },
  ]) {
    await assert.rejects(requireClosed('win32', undefined, probe),
      { exitCode: 75, message: /Could not confirm.*karastudio-cli update download --output KaraStudio-Setup\.exe/ });
  }
});

test('Windows PowerShell reports success when either or both Studio names are missing', {
  skip: process.platform !== 'win32',
}, async () => {
  // Use the real Windows PowerShell child and the test runner as known processes.
  // Leave the editor and any other installed Studio sessions alone.
  const missing = 'MissingStudio' + process.pid;
  const runner = path.basename(process.execPath, '.exe');
  await requireClosed('win32', undefined, async (exe: string, args: string[]) => {
    for (const [first, second] of [[missing, missing + 'Alt'], ['powershell', missing], [missing, runner], ['powershell', runner]]) {
      const command = args.at(-1)!.replace("'The Proper Volume Karaoke Studio'", "'" + first + "'")
        .replace("'KaraStudio'", "'" + second + "'");
      const result = spawnSync(exe, [...args.slice(0, -1), command], {
        encoding: 'utf8', windowsHide: true, timeout: 8000,
      });
      assert.equal(result.status, 0, result.stderr);
      const observed = studioProcessIds(result.stdout, 'win32');
      assert.equal(observed.includes(process.pid), second === runner);
      assert.equal(observed.includes(result.pid), first === 'powershell');
      if (first === missing && second !== runner) assert.deepEqual(observed, []);
    }
    return { stdout: String(process.pid) };
  });
});

test('a verified Windows upgrade waits for a real installer acknowledgement', async t => {
  const { context, calls, payload, latestVersion, launched, digest } = await fixture(t);
  const result = await installStudioUpdate(args, context);
  assert.deepEqual(calls, ['check', 'closed', 'download', 'closed', 'launch']);
  assert.equal(result.status, 'install-requested');
  assert.equal(result.currentVersion, context.version);
  assert.equal(result.latestVersion, latestVersion);
  assert.deepEqual(await readFile(result.installer), payload);
  const command = launched[0];
  assert.match(command.program, /powershell\.exe$/i);
  const script = Buffer.from(command.arguments_.at(-1)!, 'base64').toString('utf16le');
  assert.match(script, /\.WaitForExit/);
  assert.match(script, /Get-Process -ErrorAction Stop \| Where-Object .*ProcessName -in \$desktopNames/);
  assert.match(script, /Get-FileHash -LiteralPath[\s\S]*Start-Process[\s\S]*STARTED/);
  const encoded = /FromBase64String\('([^']+)'\)/.exec(script)?.[1];
  assert.ok(encoded);
  assert.deepEqual(JSON.parse(Buffer.from(encoded, 'base64').toString()), {
    file: result.installer, sha256: digest, cliPid: process.pid, launcherPid: process.ppid,
    plan: await context.choices(), notify: false, version: latestVersion, registry: '321faa76-60f3-5c20-8c07-0637c3638748',
    desktopNames: ['The Proper Volume Karaoke Studio', 'KaraStudio'], exe: 'The Proper Volume Karaoke Studio.exe',
  });
});

test('normal install handoffs preserve installer consent and describe when the user must finish the update', async t => {
  const mac = await fixture(t, 'darwin', 'dmg', '.dmg');
  const macResult = await installStudioUpdate(args, mac.context);
  assert.equal(macResult.status, 'install-requested');
  assert.match(macResult.message, /Drag KaraStudio to Applications/);
  assert.equal(mac.launched[0].program, '/usr/bin/open');
  assert.deepEqual(mac.launched[0].arguments_, [macResult.installer]);

  const deb = await fixture(t, 'linux', 'deb', '.deb');
  const debResult = await installStudioUpdate(args, deb.context);
  assert.equal(debResult.status, 'installed');
  assert.equal(debResult.currentVersion, deb.latestVersion);
  assert.equal(deb.launched[0].options.showOutput, true);
  assert.deepEqual(deb.launched[0].arguments_.slice(-2), ['install', debResult.installer]);
  assert.ok(!deb.launched[0].arguments_.includes('-y'));
});

test('install checks avoid writes and system launch for standalone, portable, already current, and busy cases', async t => {
  const { context, controls, calls, latestVersion } = await fixture(t);
  await assert.rejects(installStudioUpdate(args, { ...context, async resolveDesktop() { return undefined; } }), /use its package manager/);
  await assert.rejects(installStudioUpdate(args, { ...context, async resolveDesktop() { return { kind: 'zip', installable: false }; } }), /manual upgrades/);
  assert.deepEqual(calls, []);
  assert.deepEqual(await installStudioUpdate(args, { ...context, version: latestVersion }),
    { status: 'current', currentVersion: latestVersion });
  assert.deepEqual(calls, ['check']);
  calls.length = 0;
  await assert.rejects(installStudioUpdate(args, { ...context, async ensureClosed() { throw new Error('KaraStudio is running.'); } }), /running/);
  assert.deepEqual(calls, ['check']);
  calls.length = 0;
  controls.blockedAtHandoff = true;
  await assert.rejects(installStudioUpdate(args, context), /running/);
  assert.deepEqual(calls, ['check', 'closed', 'download']);
});

test('a tampered download cannot launch a system installer', async t => {
  const { context, controls, calls } = await fixture(t);
  controls.changed = true;
  await assert.rejects(installStudioUpdate(args, context), { code: 'artifact' });
  assert.deepEqual(calls, ['check', 'closed', 'download']);
});

test('process probes identify the shipped executables and keep literal installer paths out of the Windows script', () => {
  assert.deepEqual(studioProcessIds('  19    proper-karaoke-\n20   node\n21   /opt/KaraStudio/proper-karaoke-studio', 'linux'), [19, 21]);
  assert.deepEqual(studioProcessIds('13 /Applications/KaraStudio.app/Contents/MacOS/KaraStudio\n19 KaraStudio Helper', 'darwin'), [13]);
  assert.deepEqual(studioProcessIds('19\r\n 56 \r\nnot-a-process', 'win32'), [19, 56]);

});

test('bundled desktop detection requires the shipped runtime and exact resources entry', async t => {
  const directory = await temp(t);
  const platform = process.platform;
  const root = platform === 'darwin' ? path.join(directory, 'KaraStudio.app', 'Contents') : directory;
  const binaryDirectory = platform === 'darwin' ? path.join(root, 'MacOS') : root;
  const application = platform === 'win32' ? 'The Proper Volume Karaoke Studio.exe' : platform === 'darwin' ? 'KaraStudio' : 'proper-karaoke-studio';
  const executable = path.join(binaryDirectory, application);
  const resources = path.join(root, platform === 'darwin' ? 'Resources' : 'resources');
  const entry = path.join(resources, 'studio-cli.cjs');
  await mkdir(binaryDirectory, { recursive: true });
  await mkdir(resources);
  await writeFile(executable, '');
  await writeFile(entry, '');
  const runtime = { platform, executable, resources, entry, electron: '45.2.3' };
  assert.equal(await bundledStudioRuntime({ ...runtime, entry: executable }), undefined);
  assert.equal(await bundledStudioRuntime({ ...runtime, electron: '' }), undefined);
  const detected = await bundledStudioRuntime(runtime);
  assert.ok(detected);
  assert.equal(detected.installable, false);
  if (platform === 'win32') {
    await writeFile(path.join(resources, 'tpv-studio-install-kind'), 'nsis');
    assert.equal((await bundledStudioRuntime(runtime))?.kind, 'nsis');
    assert.equal((await bundledStudioRuntime(runtime))?.installable, true);
  }
});
