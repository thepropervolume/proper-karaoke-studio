/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { downloadStudioUpdate, integrationCommand } from '../src/cli/service-commands.mjs';

async function scratch(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'karastudio-services-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('CLI integration metadata uses the desktop catalog and reports credentials by presence', async t => {
  const directory = await scratch(t);
  const env = { MVSEP_API_KEY: 'credential-value-do-not-display', KARASTUDIO_CREDENTIALS_DIR: directory };
  const run = (action: string, positional: string[] = [], options = {}) =>
    integrationCommand(action, { positional, options: { profile: directory, ...options } }, { env });
  const initial = await run('list');
  const mvsep = initial.integrations.find(entry => entry.id === 'mvsep');
  assert.equal(mvsep.environmentConfigured, true);
  assert.deepEqual(mvsep.credentialVariables, ['MVSEP_API_KEY']);
  assert.equal(mvsep.desktopCredentialSaved, false);
  assert.doesNotMatch(JSON.stringify(initial), /credential-value-do-not-display/);

  const added = await run('add', ['Provider Reference'], { website: 'https://example.com/docs' });
  const custom = added.integrations.find(entry => entry.kind === 'custom');
  assert.equal(custom.website, 'https://example.com/docs');
  const keys = join(directory, 'integrations', 'keys');
  await mkdir(keys);
  const saved = join(keys, `provider-${custom.id}.bin`);
  await writeFile(saved, Buffer.from('opaque-desktop-credential-fixture'));
  const listed = await run('list');
  assert.equal(listed.integrations.find(entry => entry.id === custom.id).desktopCredentialSaved, true);
  assert.doesNotMatch(JSON.stringify(listed), /opaque-desktop-credential-fixture/);

  await run('remove-key', [custom.id]);
  await assert.rejects(readFile(saved), { code: 'ENOENT' });
  assert.equal((await run('remove', [custom.id])).integrations.some(entry => entry.id === custom.id), false);
  await assert.rejects(run('add', ['Private'], { website: 'https://example.com/?api_key=example' }), /public website/);
});

test('CLI verifies environment credentials through the connection check and keeps provider fields private', async t => {
  const directory = await scratch(t);
  const env = { KARASTUDIO_CREDENTIALS_DIR: directory };
  const args = { positional: ['vultr'], options: { profile: directory } };
  const fetches: string[] = [];
  const mockFetch = async (url: string, request: RequestInit) => {
    fetches.push(url);
    assert.equal(new Headers(request.headers).get('Authorization'), 'Bearer sample-inference-key');
    assert.equal(request.method, 'GET');
    return Response.json({ status: 'ok', private: 'sample-inference-key' });
  };
  await assert.rejects(integrationCommand('verify', args, { env, fetchImpl: mockFetch }), /VULTR_INFERENCE_API_KEY/);
  assert.deepEqual(fetches, []);
  assert.deepEqual(await integrationCommand('verify', args, { env: { ...env, VULTR_INFERENCE_API_KEY: 'sample-inference-key' }, fetchImpl: mockFetch }),
    { id: 'vultr', connected: true });
  assert.deepEqual(fetches, ['https://api.vultrinference.com/v1/health']);
});

test('CLI creates a blank credential file and only prefers it over the environment when populated', async t => {
  const directory = await scratch(t);
  const env = { KARASTUDIO_CREDENTIALS_DIR: directory, VULTR_INFERENCE_API_KEY: 'other-existing-key' };
  const options = { profile: directory };
  const file = join(directory, 'vultr.inference.credentials');
  const pos = { positional: ['vultr'], options };
  const list = () => integrationCommand('list', { positional: [], options }, { env });
  assert.deepEqual(await integrationCommand('credential-file', pos, { env }), { file, format: 'api-key or id:api-key' });
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  assert.deepEqual(await integrationCommand('credential-file', { ...pos, options: { ...options, create: true } }, { env }),
    { file, format: 'api-key or id:api-key' });
  assert.equal(await readFile(file, 'utf8'), '');
  const blank = (await list()).integrations.find(item => item.id === 'vultr');
  assert.equal(blank.profileCredentialPresent, false);
  assert.equal(blank.credentialSource, 'environment');
  await writeFile(file, 'instance-123:private-profile-key');
  const status = await integrationCommand('list', { positional: [], options }, { env });
  const entry = status.integrations.find(item => item.id === 'vultr');
  assert.equal(entry.profileCredentialPresent, true);
  assert.equal(entry.environmentConfigured, true);
  assert.equal(entry.credentialSource, 'profile');
  assert.doesNotMatch(JSON.stringify(status), /private-profile-key|instance-123|other-existing-key/);
  const result = await integrationCommand('verify', { positional: ['vultr'], options }, { env, fetchImpl: async (_url, request) => {
    assert.equal(new Headers(request.headers).get('Authorization'), 'Bearer private-profile-key');
    return Response.json({ status: 'ok' });
  } });
  assert.deepEqual(result, { id: 'vultr', connected: true });
});

test('CLI publishes the signed package selected by its extension only after verifying it', async t => {
  const directory = await scratch(t);
  const keys = generateKeyPairSync('ed25519');
  const payloadBytes = Buffer.from('This is a synthetic installer.');
  const sha256 = createHash('sha256').update(payloadBytes).digest('hex');
  const artifact = { platform: 'linux', arch: 'x64', kind: 'deb', file: 'karastudio.deb', bytes: payloadBytes.length, sha256 };
  const appImage = { ...artifact, kind: 'appimage', file: 'karastudio.appimage' };
  const manifest = Buffer.from(JSON.stringify({ format: 1, product: 'studio', version: '9.0.1', artifacts: [appImage, artifact] }));
  const envelope = { payload: manifest.toString('base64url'), signature: sign(null, manifest, keys.privateKey).toString('base64url') };
  const requests: string[] = [];
  let tampered = true;
  const context = { version: '9.0.0', platform: 'linux', arch: 'x64', publicKey: keys.publicKey.export({ format: 'pem', type: 'spki' }),
    fetchImpl: async (url: string) => {
      requests.push(url);
      return url.endsWith('.json') ? Response.json(envelope) : new Response(tampered ? 'tampered' : payloadBytes);
    } };
  const output = join(directory, 'studio.deb');
  const args = { positional: [], options: { output } };
  await assert.rejects(downloadStudioUpdate(args, context), { code: 'artifact' });
  await assert.rejects(readFile(output), { code: 'ENOENT' });
  tampered = false;
  assert.deepEqual(await downloadStudioUpdate(args, context), { status: 'downloaded', version: '9.0.1', kind: 'deb',
    bytes: payloadBytes.length, sha256, output });
  assert.deepEqual(await readFile(output), payloadBytes);
  const requestCount = requests.length;
  await assert.rejects(downloadStudioUpdate(args, context), { code: 'EEXIST' });
  assert.equal(requests.length, requestCount);
  assert.ok(requests.every(url => url.endsWith('linux-x64.json') || url.endsWith('karastudio.deb')));
});
