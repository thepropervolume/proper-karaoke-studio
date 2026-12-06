/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { createDesktopUpdater } from '@thepropervolume/karaoke-core/desktop-updates';
import { chmod, copyFile, lstat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import cloudAlignment from '../main/cloud-alignment.cjs';
import cloudSeparation from '../main/cloud-separators.cjs';
import dango from '../main/dango-separator.cjs';
import catalogService from '../main/integration-catalog.cjs';
import secretsService from '../main/integration-secrets.cjs';
import operations from '../main/studio-operations.cjs';
import { desktopProfileDirectory } from './profile-commands.mjs';

const credentialVariables = {
  'dango-ai': ['DANGO_APP_KEY', 'DANGO_APP_SECRET'],
  mvsep: ['MVSEP_API_KEY'],
  gaudio: ['GAUDIO_API_KEY'],
  vultr: ['VULTR_INFERENCE_API_KEY'],
  audioshake: ['AUDIOSHAKE_API_KEY'],
};
const packageKinds = { '.exe': 'nsis', '.zip': 'zip', '.appimage': 'appimage', '.deb': 'deb', '.dmg': 'dmg', '.pkg': 'pkg' };

function usage(message) {
  throw Object.assign(new Error(message), { exitCode: 2 });
}

function integrationStatus({ configured, storageAvailable: _storage, ...entry }, env) {
  const variables = Object.hasOwn(credentialVariables, entry.id) ? credentialVariables[entry.id] : [];
  return { ...entry, desktopCredentialSaved: configured, credentialVariables: variables,
    environmentConfigured: variables.length > 0 && variables.every(variable => env[variable]?.trim()) };
}

async function verifyIntegration(id, env, fetchImpl) {
  if (!Object.hasOwn(credentialVariables, id)) usage('Choose a built-in service from integrations list.');
  const variables = credentialVariables[id];
  const values = variables.map(variable => env[variable]);
  if (values.some(value => !value?.trim())) usage(`Set ${variables.join(' and ')} in the environment before verifying ${id}.`);
  const [key, secret] = values;
  if (id === 'dango-ai') await dango.checkDangoConnection({ appKey: key, appSecret: secret }, { fetchImpl });
  else if (Object.hasOwn(cloudSeparation.cloudSeparators, id)) await cloudSeparation.cloudSeparators[id].verify(key, { fetchImpl });
  else await cloudAlignment.testCloudAlignmentConnection(id, key, { fetchImpl });
  return { id, connected: true };
}

export async function integrationCommand(action, args, context = {}) {
  const { positional, options } = args;
  const { env = process.env, fetchImpl } = context;
  const expected = action === 'list' ? 0 : 1;
  if (positional.length !== expected) usage(`Run integrations ${action} --help for its arguments.`);
  const id = positional[0] === 'dango' ? 'dango-ai' : positional[0];
  if (action === 'verify') return verifyIntegration(id, env, fetchImpl);

  const directory = path.join(desktopProfileDirectory(options, context), 'integrations');
  // This process can manage metadata and remove encrypted files. The desktop
  // safeStorage service alone writes or decrypts persisted credentials.
  const secrets = secretsService.createIntegrationSecrets({ directory: path.join(directory, 'keys'),
    safeStorage: { isAsyncEncryptionAvailable: () => false } });
  const catalog = catalogService.createIntegrationCatalog({ directory, secrets });
  let entries;
  switch (action) {
    case 'list': entries = await catalog.list(); break;
    case 'add': entries = await catalog.add({ name: positional[0], website: options.website }); break;
    case 'remove': entries = await catalog.remove(id); break;
    case 'remove-key': entries = await catalog.removeKey(id); break;
    default: usage('Choose an integration action. Run integrations --help.');
  }
  return { integrations: entries.map(entry => integrationStatus(entry, env)) };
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
