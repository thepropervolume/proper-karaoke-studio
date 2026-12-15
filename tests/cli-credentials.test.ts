/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test, { type TestContext } from 'node:test';
import { createCliCredentialResolver, readManualCredentialInput } from '../src/cli/cli-credentials.mjs';
import { integrationCommand } from '../src/cli/service-commands.mjs';
import helper from '../src/main/credential-helper.cjs';

async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'karastudio-cli-manual-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const profile = join(home, 'desktop');
  const sources = join(home, 'files');
  await mkdir(sources);
  const env = {
    KARASTUDIO_CREDENTIALS_DIR: sources,
    DANGO_APP_KEY: 'fixture-env-app',
    DANGO_APP_SECRET: 'fixture-env-secret',
    VULTR_INFERENCE_API_KEY: 'fixture-env-vultr',
  };
  return { profile, sources, env };
}

function fakeSafeStorage() {
  // Linux validates the key provider prefix before accepting the ciphertext.
  return {
    async isAsyncEncryptionAvailable() { return true; },
    async encryptStringAsync(value: string) { return Buffer.from('v11' + Buffer.from(value).toString('base64')); },
    async decryptStringAsync(bytes: Buffer) {
      return { result: Buffer.from(bytes.subarray(3).toString(), 'base64').toString() };
    },
  };
}

test('CLI manual save writes the desktop store and resolves ahead of file and environment', async t => {
  const { profile, sources, env } = await fixture(t);
  const options = { profile };
  const requests: string[] = [];
  const safeStorage = fakeSafeStorage();
  const context = {
    env,
    requestDesktopCredential: async (request: unknown) => {
      requests.push((request as { action: string }).action);
      return helper.performCredentialRequest(request, safeStorage);
    },
  };
  const args = { positional: ['dango'], options: { ...options, 'from-stdin': true } };
  const file = join(sources, 'dango.credentials');
  await writeFile(file, 'fixture-profile-app:fixture-profile-secret');
  const absent = await createCliCredentialResolver(options, context);
  assert.equal((await absent('dango-ai')).source, 'profile');
  assert.deepEqual(requests, []);
  const saved = await integrationCommand('set-key', args, { ...context, stdin: Readable.from(['fixture-stored-app:', 'fixture-stored-secret\n']) });
  assert.deepEqual(saved, { id: 'dango-ai', saved: true, credentialSource: 'desktop' });
  assert(!JSON.stringify(saved).includes('fixture-stored'));
  const stored = await readFile(join(profile, 'integrations', 'keys', 'provider-dango-ai.bin'));
  assert(!stored.includes(Buffer.from('fixture-stored-secret')));
  const list = await integrationCommand('list', { positional: [], options }, context);
  assert.equal(list.integrations.find((entry: { id: string }) => entry.id === 'dango-ai').credentialSource, 'desktop');
  const resolve = await createCliCredentialResolver(options, context);
  assert.deepEqual(await resolve('dango'), {
    value: { appKey: 'fixture-stored-app', appSecret: 'fixture-stored-secret' }, source: 'desktop',
  });
  assert.strictEqual(await resolve('dango-ai'), await resolve('dango'));
  assert.deepEqual(requests, ['write', 'read']);
});

test('per-command overrides win and hand a connection only the selected credentials', async t => {
  const { profile, sources, env } = await fixture(t);
  await writeFile(join(sources, 'vultr.inference.credentials'), 'fixture-profile-vultr');
  const override = join(sources, 'Dango Override');
  await writeFile(override, 'fixture-command-app:fixture-command-secret', { mode: 0o600 });
  const context = { env, readDesktop: async () => { throw new Error('Should not consult the desktop store.'); } };
  const options = { profile, 'credential-file': ['dango=' + override], 'credential-stdin': 'vultr' };
  const resolve = await createCliCredentialResolver(options, { ...context, stdin: Readable.from(['fixture-command-vultr\r\n']) });
  assert.deepEqual(await resolve('dango-ai'), {
    value: { appKey: 'fixture-command-app', appSecret: 'fixture-command-secret' }, source: 'manual',
  });
  assert.deepEqual(await resolve('vultr'), { value: 'fixture-command-vultr', source: 'manual' });
  assert.deepEqual(await integrationCommand('verify', { positional: ['vultr'], options }, {
    ...context, stdin: Readable.from(['fixture-command-vultr']), fetchImpl: async (_url: string, init: RequestInit) => {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-command-vultr');
      return Response.json({ status: 'ok' });
    },
  }), { id: 'vultr', connected: true });
  await assert.rejects(createCliCredentialResolver({ ...options, 'credential-stdin': 'dango' }, context), /duplicate credential/);
});

test('an inaccessible stored key fails visibly and leaves the profile fallback untouched', async t => {
  const { profile, sources, env } = await fixture(t);
  const keyDirectory = join(profile, 'integrations', 'keys');
  await mkdir(keyDirectory, { recursive: true });
  await writeFile(join(keyDirectory, 'provider-vultr.bin'), 'encrypted-key-marker');
  await writeFile(join(sources, 'vultr.inference.credentials'), 'fixture-lower-priority');
  const resolve = await createCliCredentialResolver({ profile }, {
    env,
    requestDesktopCredential: async () => { throw new Error('System keyring is locked.'); },
  });
  await assert.rejects(resolve('vultr'), /keyring is locked/);
});

test('manual input rejects empty, oversized, and interactive terminal data', async () => {
  for (const value of [' \r\n', 'x'.repeat(4097)]) {
    await assert.rejects(readManualCredentialInput({ fromStdin: true }, { stdin: Readable.from([value]) }), /credential/i);
  }
  await assert.rejects(readManualCredentialInput({ fromStdin: true }, { stdin: { isTTY: true } }), /Pipe the credential/);
});
