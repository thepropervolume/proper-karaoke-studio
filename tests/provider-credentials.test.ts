/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import store from '../src/main/provider-credentials.cjs';
import { commandHelp } from '../src/cli/terminal.mjs';

async function scratch(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'karastudio-credentials-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const profile = join(home, '.config', 'tpv-ktools');
  await mkdir(profile, { recursive: true });
  return { home, profile, env: {} };
}

test('credentials use manual storage, then the populated user profile, then the environment', async t => {
  const fixture = await scratch(t);
  await writeFile(join(fixture.profile, 'vultr.inference.credentials'), 'instance-id:profile-key\r\n');
  const readDesktop = async () => 'desktop-key';
  const env = { VULTR_INFERENCE_API_KEY: '  env-key  ' };
  assert.deepEqual(await store.providerCredential('vultr', { ...fixture, readDesktop, env }),
    { source: 'desktop', value: 'desktop-key' });
  assert.deepEqual(await store.providerCredential('vultr', { ...fixture, env }), { source: 'profile', value: 'profile-key' });
  const copiedKey = 'bfd1f60f-8d1e-407f-b482-65bf534dbd82:copied-key';
  assert.deepEqual(await store.providerCredential('vultr', { ...fixture, readDesktop: async () => copiedKey }),
    { source: 'desktop', value: 'copied-key' });
  assert.deepEqual(await store.providerCredential('vultr', fixture), { source: 'profile', value: 'profile-key' });
  assert.deepEqual(await store.credentialStatus('vultr', fixture), {
    variables: ['VULTR_INFERENCE_API_KEY'], environmentConfigured: false, profileConfigured: true,
    profileFile: { path: join(fixture.profile, 'vultr.inference.credentials'), format: 'api-key or id:api-key' },
  });
  await rm(join(fixture.profile, 'vultr.inference.credentials'));
  assert.deepEqual(await store.providerCredential('vultr', { ...fixture, env: { VULTR_INFERENCE_API_KEY: copiedKey } }),
    { source: 'environment', value: 'copied-key' });
  assert.deepEqual(await store.providerCredential('dango-ai', { ...fixture, readDesktop: async () => '{"appKey":"desktop-key","appSecret":"desktop-secret"}' }),
    { source: 'desktop', value: { appKey: 'desktop-key', appSecret: 'desktop-secret' } });
});

test('all built-in integration files are empty on creation and do not mask environment values', async t => {
  const fixture = await scratch(t);
  const cases = [
    ['dango-ai', { DANGO_APP_KEY: 'app-key', DANGO_APP_SECRET: 'app-secret' }, 'file-key:file-secret'],
    ['mvsep', { MVSEP_API_KEY: 'env-key' }, 'file-key'],
    ['gaudio', { GAUDIO_API_KEY: 'env-key' }, 'file-key'],
    ['audioshake', { AUDIOSHAKE_API_KEY: 'env-key' }, 'file-key'],
    ['vultr', { VULTR_INFERENCE_API_KEY: 'env-key' }, 'file-key'],
  ] as const;
  for (const [id, env, raw] of cases) {
    const context = { ...fixture, env };
    const target = join(fixture.profile, store.credentialProviders[id].file);
    assert.equal((await store.credentialStatus(id, context)).profileFile?.path, target);
    assert.equal(await store.ensureCredentialFile(id, context), target);
    assert.equal(await readFile(target, 'utf8'), '');
    if (process.platform !== 'win32') assert.equal((await stat(target)).mode & 0o777, 0o600);
    assert.equal((await store.providerCredential(id, context))?.source, 'environment');
    assert.equal((await store.credentialStatus(id, context)).profileConfigured, false);
    await writeFile(target, ' \t\n');
    assert.equal((await store.providerCredential(id, context))?.source, 'environment');
    await writeFile(target, 'invalid value with spaces');
    assert.equal((await store.providerCredential(id, context))?.source, 'environment');
    assert.equal((await store.credentialStatus(id, context)).profileConfigured, false);
    await writeFile(target, raw);
    assert.equal(await store.ensureCredentialFile(id, context), target);
    assert.equal(await readFile(target, 'utf8'), raw);
    assert.equal((await store.providerCredential(id, context))?.source, 'profile');
    assert.equal((await store.credentialStatus(id, context)).profileConfigured, true);
  }
});

test('Dango uses one complete pair and keeps malformed values out of errors', async t => {
  const fixture = await scratch(t);
  const file = join(fixture.profile, 'dango.credentials');
  await writeFile(file, 'profile-app:profile-secret');
  const partial = { ...fixture, env: { DANGO_APP_KEY: 'private-half' } };
  assert.deepEqual(await store.providerCredential('dango-ai', partial), { source: 'profile', value: { appKey: 'profile-app', appSecret: 'profile-secret' } });
  await rm(file);
  await assert.rejects(store.providerCredential('dango-ai', partial), error => {
    assert.match(String(error), /DANGO_APP_KEY and DANGO_APP_SECRET/);
    return !String(error).includes('private-half');
  });
  await writeFile(file, 'private-invalid-value');
  await assert.rejects(store.providerCredential('dango-ai', fixture), error => {
    assert.match(String(error), /dango.credentials.*app-key:app-secret/);
    return !String(error).includes('private-invalid-value');
  });
});

test('profile secret loading rejects a credential symlink', { skip: process.platform === 'win32' }, async t => {
  const fixture = await scratch(t);
  const source = join(fixture.home, 'elsewhere');
  await writeFile(source, 'private-value');
  const file = join(fixture.profile, 'mvsep.credentials');
  await symlink(source, file);
  await assert.rejects(store.providerCredential('mvsep', fixture), /regular mvsep.credentials/);
  await assert.rejects(store.ensureCredentialFile('mvsep', fixture), /could not create or open/i);
  assert.equal(await readFile(source, 'utf8'), 'private-value');
});

test('credential folder overrides and the Genius alias use established locations', async t => {
  const fixture = await scratch(t);
  await writeFile(join(fixture.profile, 'mvsep.credentials'), 'fallback-key\n');
  const xdg = join(fixture.home, 'xdg');
  await mkdir(join(xdg, 'tpv-ktools'), { recursive: true });
  assert.equal((await store.providerCredential('mvsep', { ...fixture, env: { XDG_CONFIG_HOME: xdg } })).value, 'fallback-key');
  await writeFile(join(xdg, 'tpv-ktools', 'mvsep.credentials'), '');
  assert.equal(await store.ensureCredentialFile('mvsep', { ...fixture, env: { XDG_CONFIG_HOME: xdg } }),
    join(fixture.profile, 'mvsep.credentials'));
  await writeFile(join(xdg, 'tpv-ktools', 'mvsep.credentials'), 'xdg-key');
  assert.equal((await store.providerCredential('mvsep', { ...fixture, env: { XDG_CONFIG_HOME: xdg } })).value, 'xdg-key');
  await assert.rejects(store.providerCredential('mvsep', { ...fixture, env: { KARASTUDIO_CREDENTIALS_DIR: xdg } }), /MVSEP_API_KEY/);
  await assert.rejects(store.providerCredential('mvsep', { ...fixture, env: { KARASTUDIO_CREDENTIALS_DIR: 'relative' } }), /absolute directory/);
  await writeFile(join(xdg, 'genius.credentials'), 'switch-key');
  assert.equal((await store.providerCredential('genius', { ...fixture, env: { KARASTUDIO_CREDENTIALS_DIR: xdg } })).value, 'switch-key');
  assert.equal((await store.providerCredential('genius', { ...fixture, env: { APIKEY_GENIUSLYRICS_ACCESSTOKEN: 'legacy-key' } })).value, 'legacy-key');
  assert.equal(await store.providerCredential('genius', { ...fixture, optional: true }), null);
});

test('saved custom integrations have stable paths and variables and reject arbitrary provider paths', async t => {
  const fixture = await scratch(t);
  const id = 'custom-bfd1f60f-8d1e-407f-b482-65bf534dbd82';
  const context = { ...fixture, customProvider: { id, name: 'My provider' } };
  const { variables } = await store.credentialStatus(id, context);
  assert.deepEqual(variables, ['KARASTUDIO_CUSTOM_BFD1F60F_8D1E_407F_B482_65BF534DBD82_API_KEY']);
  const file = await store.ensureCredentialFile(id, context);
  assert.equal(file, join(fixture.profile, id + '.credentials'));
  assert.equal((await store.providerCredential(id, { ...context, env: { [variables[0]]: 'custom-env-key' } }))?.source, 'environment');
  await writeFile(file, 'custom-profile-key');
  assert.equal((await store.providerCredential(id, context))?.source, 'profile');
  await assert.rejects(store.ensureCredentialFile(id, fixture), /supported credential provider/);
  await assert.rejects(store.ensureCredentialFile('../escape', { ...context, customProvider: { id: '../escape', name: 'Invalid' } }),
    /supported credential provider/);
});

test('CLI help, Markdown and the man page document every supported credential name', async () => {
  const help = commandHelp({ commandName: 'karastudio-cli', productName: 'KaraStudio', version: 'test', commands: {}, standaloneCommands: new Set() });
  const manual = await readFile(new URL('../docs/karastudio-cli.1', import.meta.url), 'utf8');
  const guide = await readFile(new URL('../docs/cli.md', import.meta.url), 'utf8');
  for (const name of Object.values(store.credentialProviders).flatMap(({ variables, file }) => [...variables, file])) {
    for (const content of [help, manual, guide]) assert.ok(content.includes(name), name);
  }
});
