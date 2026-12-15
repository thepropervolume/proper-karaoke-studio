/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { createDesktopUpdater } from '@thepropervolume/karaoke-core/desktop-updates';
import { chmod, copyFile, lstat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import cloudAlignment from '../main/cloud-alignment.cjs';
import cloudSeparation from '../main/cloud-separators.cjs';
import dango from '../main/dango-separator.cjs';
import catalogService from '../main/integration-catalog.cjs';
import operations from '../main/studio-operations.cjs';
import credentialsStore from '../main/provider-credentials.cjs';
import { desktopProfileDirectory } from './profile-commands.mjs';
import { cliIntegrationStore, createCliCredentialResolver, credentialProviderId, readManualCredentialInput,
  saveCliCredential } from './cli-credentials.mjs';

const packageKinds = { '.exe': 'nsis', '.zip': 'zip', '.appimage': 'appimage', '.deb': 'deb', '.dmg': 'dmg', '.pkg': 'pkg' };

function usage(message) {
  throw Object.assign(new Error(message), { exitCode: 2 });
}

async function integrationStatus({ configured, storageAvailable: _storage, ...entry }, context) {
  const { variables, environmentConfigured, profileConfigured, profileFile } = await credentialsStore.credentialStatus(
    entry.id, entry.kind === 'custom' ? { ...context, customProvider: entry } : context);
  const credentialSource = configured ? 'desktop' : profileConfigured ? 'profile' : environmentConfigured ? 'environment' : null;
  return { ...entry, desktopCredentialSaved: configured, credentialVariables: variables,
    environmentConfigured, profileCredentialPresent: profileConfigured, credentialSource, credentialFile: profileFile };
}

async function verifyIntegration(id, options, context) {
  if (!Object.hasOwn(credentialsStore.credentialProviders, id) || id === 'genius') usage('Choose a built-in service from integrations list.');
  const { fetchImpl } = context;
  const resolve = await createCliCredentialResolver(options, context);
  const { value: key, source } = await resolve(id);
  if (id === 'dango-ai') await dango.checkDangoConnection(key, { fetchImpl });
  else if (Object.hasOwn(cloudSeparation.cloudSeparators, id)) await cloudSeparation.cloudSeparators[id].verify(key, { fetchImpl });
  else await cloudAlignment.testCloudAlignmentConnection(id, key, { fetchImpl, credentialSource: source });
  return { id, connected: true };
}

export async function integrationCommand(action, args, context = {}) {
  const { positional, options } = args;
  const expected = action === 'list' ? 0 : 1;
  if (positional.length !== expected) usage(`Run integrations ${action} --help for its arguments.`);
  const id = credentialProviderId(positional[0]);
  if (action === 'verify') return verifyIntegration(id, options, context);

  const profile = desktopProfileDirectory(options, context);
  const directory = path.join(profile, 'integrations');
  const secrets = cliIntegrationStore(profile);
  const catalog = catalogService.createIntegrationCatalog({ directory, secrets });
  let entries;
  switch (action) {
    case 'list': entries = await catalog.list(); break;
    case 'add': entries = await catalog.add({ name: positional[0], website: options.website }); break;
    case 'remove': entries = await catalog.remove(id); break;
    case 'remove-key': entries = await catalog.removeKey(id); break;
    case 'set-key': {
      const entry = (await catalog.list()).find(item => item.id === id);
      if (!entry) usage('Choose an integration from integrations list.');
      const key = await readManualCredentialInput({ file: options['from-file'], fromStdin: options['from-stdin'] }, context);
      credentialsStore.manualCredential(id, key, { customProvider: entry.kind === 'custom' ? entry : undefined });
      await saveCliCredential(id, key, options, context);
      return { id, saved: true, credentialSource: 'desktop' };
    }
    case 'credential-file': {
      const entry = (await catalog.list()).find(item => item.id === id);
      if (!entry && id !== 'genius') usage('Choose a provider from integrations list, or genius.');
      const resolver = entry?.kind === 'custom' ? { ...context, customProvider: entry } : context;
      const { profileFile } = await credentialsStore.credentialStatus(id, resolver);
      if (options.create) return { file: await credentialsStore.ensureCredentialFile(id, resolver), format: profileFile?.format };
      if (!profileFile) usage('Set KARASTUDIO_CREDENTIALS_DIR to an absolute directory path.');
      return { file: profileFile.path, format: profileFile.format };
    }
    default: usage('Choose an integration action. Run integrations --help.');
  }
  return { integrations: await Promise.all(entries.map(entry => integrationStatus(entry, context))) };
}

function preferredPackage(destination, requested) {
  const inferred = packageKinds[path.extname(destination).toLowerCase()];
  if (requested !== undefined && !Object.values(packageKinds).includes(requested)) usage('Choose nsis, zip, appimage, deb, dmg, or pkg for --kind.');
  if (requested && inferred && inferred !== requested) usage('The output extension and --kind must describe the same installer format.');
  return requested ?? inferred;
}

export async function downloadStudioUpdate({ positional, options }, { version, fetchImpl, platform, arch, publicKey, signal } = {}) {
  if (positional.length || typeof options.output !== 'string' || !options.output.trim()) usage('Supply --output <file> for the verified installer.');
  const output = path.resolve(options.output);
  const preferredKind = preferredPackage(output, options.kind);
  const exists = await lstat(output).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (exists) throw Object.assign(new Error('The output file already exists. Choose a new filename.'), { code: 'EEXIST' });
  const cacheDirectory = await mkdtemp(path.join(tmpdir(), 'karastudio-update-'));
  try {
    const updater = createDesktopUpdater({ product: 'studio', runningVersion: version, cacheDirectory, mode: 'notify',
      preferredKind, fetch: fetchImpl, platform, arch, publicKey });
    const result = await updater.check({ manual: true, signal });
    if (result.status !== 'available') return { status: result.status, currentVersion: version };
    const { update, path: verifiedPackage } = await updater.download(result.update, { signal });
    await operations.writeOutput(output, false, async destination => {
      signal?.throwIfAborted();
      await copyFile(verifiedPackage, destination);
      if (update.artifact.kind === 'appimage') await chmod(destination, 0o700);
      signal?.throwIfAborted();
    });
    return { status: 'downloaded', version: update.version, kind: update.artifact.kind,
      bytes: update.artifact.bytes, sha256: update.artifact.sha256, output };
  } finally { await rm(cacheDirectory, { recursive: true, force: true }).catch(() => {}); }
}
