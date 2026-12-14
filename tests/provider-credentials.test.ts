/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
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

test('credentials use environment, desktop storage, then the user profile', async t => {
  const fixture = await scratch(t);
  await writeFile(join(fixture.profile, 'vultr.inference.credentials'), 'instance-id:profile-key\r\n');
  const readDesktop = async () => 'desktop-key';
  assert.deepEqual(await store.providerCredential('vultr', { ...fixture, readDesktop, env: { VULTR_INFERENCE_API_KEY: '  env-key  ' } }),
    { source: 'environment', value: 'env-key' });
  assert.deepEqual(await store.providerCredential('vultr', { ...fixture, readDesktop }), { source: 'desktop', value: 'desktop-key' });
  const copiedKey = 'bfd1f60f-8d1e-407f-b482-65bf534dbd82:copied-key';
  assert.deepEqual(await store.providerCredential('vultr', { ...fixture, readDesktop: async () => copiedKey }),
    { source: 'desktop', value: 'copied-key' });
  assert.deepEqual(await store.providerCredential('vultr', { ...fixture, readDesktop, env: { VULTR_INFERENCE_API_KEY: copiedKey } }),
    { source: 'environment', value: 'copied-key' });
  assert.deepEqual(await store.providerCredential('vultr', fixture), { source: 'profile', value: 'profile-key' });
  assert.deepEqual(await store.credentialStatus('vultr', fixture), {
    variables: ['VULTR_INFERENCE_API_KEY'], environmentConfigured: false, profileConfigured: true,
  });
  assert.deepEqual(await store.providerCredential('dango-ai', { ...fixture, readDesktop: async () => '{"appKey":"desktop-key","appSecret":"desktop-secret"}' }),
    { source: 'desktop', value: { appKey: 'desktop-key', appSecret: 'desktop-secret' } });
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
  await symlink(source, join(fixture.profile, 'mvsep.credentials'));
  await assert.rejects(store.providerCredential('mvsep', fixture), /regular mvsep.credentials/);
});

test('credential folder overrides and the Genius alias use established locations', async t => {
  const fixture = await scratch(t);
  await writeFile(join(fixture.profile, 'mvsep.credentials'), 'fallback-key\n');
  const xdg = join(fixture.home, 'xdg');
  await mkdir(join(xdg, 'tpv-ktools'), { recursive: true });
  assert.equal((await store.providerCredential('mvsep', { ...fixture, env: { XDG_CONFIG_HOME: xdg } })).value, 'fallback-key');
  await writeFile(join(xdg, 'tpv-ktools', 'mvsep.credentials'), 'xdg-key');
  assert.equal((await store.providerCredential('mvsep', { ...fixture, env: { XDG_CONFIG_HOME: xdg } })).value, 'xdg-key');
  await assert.rejects(store.providerCredential('mvsep', { ...fixture, env: { KARASTUDIO_CREDENTIALS_DIR: xdg } }), /MVSEP_API_KEY/);
  await assert.rejects(store.providerCredential('mvsep', { ...fixture, env: { KARASTUDIO_CREDENTIALS_DIR: 'relative' } }), /absolute directory/);
  await writeFile(join(xdg, 'genius.credentials'), 'switch-key');
  assert.equal((await store.providerCredential('genius', { ...fixture, env: { KARASTUDIO_CREDENTIALS_DIR: xdg } })).value, 'switch-key');
  assert.equal((await store.providerCredential('genius', { ...fixture, env: { APIKEY_GENIUSLYRICS_ACCESSTOKEN: 'legacy-key' } })).value, 'legacy-key');
  assert.equal(await store.providerCredential('genius', { ...fixture, optional: true }), null);
});

test('CLI help, Markdown and the man page document every supported credential name', async () => {
  const help = commandHelp({ commandName: 'karastudio-cli', productName: 'KaraStudio', version: 'test', commands: {}, standaloneCommands: new Set() });
  const manual = await readFile(new URL('../docs/karastudio-cli.1', import.meta.url), 'utf8');
  const guide = await readFile(new URL('../docs/cli.md', import.meta.url), 'utf8');
  for (const name of Object.values(store.credentialProviders).flatMap(({ variables, file }) => [...variables, file])) {
    for (const content of [help, manual, guide]) assert.ok(content.includes(name), name);
  }
});
