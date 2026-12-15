/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { constants } = require('node:fs');
const { lstat, mkdir, open } = require('node:fs/promises');
const { homedir } = require('node:os');
const path = require('node:path');
const { normalizeDangoCredentials } = require('./dango-separator.cjs');

const credentialProviders = {
  'dango-ai': { name: 'Dango AI', variables: ['DANGO_APP_KEY', 'DANGO_APP_SECRET'], file: 'dango.credentials', format: 'app-key:app-secret' },
  mvsep: { name: 'MVSEP', variables: ['MVSEP_API_KEY'], file: 'mvsep.credentials', format: 'api-key' },
  gaudio: { name: 'Gaudio', variables: ['GAUDIO_API_KEY'], file: 'gaudio.credentials', format: 'api-key' },
  vultr: { name: 'Vultr', variables: ['VULTR_INFERENCE_API_KEY'], file: 'vultr.inference.credentials', format: 'api-key or id:api-key' },
  audioshake: { name: 'AudioShake', variables: ['AUDIOSHAKE_API_KEY'], file: 'audioshake.credentials', format: 'api-key' },
  genius: { name: 'Genius (ktools)', variables: ['GENIUS_ACCESS_TOKEN', 'APIKEY_GENIUSLYRICS_ACCESSTOKEN'],
    file: 'genius.credentials', format: 'access-token', aliases: true },
};
const maxBytes = 4096;
const fileFlags = process.platform === 'win32' ? constants.O_RDONLY
  : constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

function invalidConfig(message) {
  return Object.assign(new Error(message), { exitCode: 78 });
}

function providerFor(id, context) {
  if (Object.hasOwn(credentialProviders, id)) return credentialProviders[id];
  if (context.customProvider?.id === id && /^custom-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(id)) {
    return {
      name: context.customProvider.name,
      variables: ['KARASTUDIO_' + id.toUpperCase().replaceAll('-', '_') + '_API_KEY'],
      file: id + '.credentials',
      format: 'api-key',
    };
  }
  throw new Error('Choose a supported credential provider.');
}

function profileDirectories({ env = process.env, home = homedir() }) {
  const preferred = env.KARASTUDIO_CREDENTIALS_DIR?.trim();
  if (preferred) {
    if (!path.isAbsolute(preferred)) throw invalidConfig('Set KARASTUDIO_CREDENTIALS_DIR to an absolute directory path.');
    return [preferred];
  }
  const defaults = [path.join(home, '.config', 'tpv-ktools')];
  if (env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME)) defaults.unshift(path.join(env.XDG_CONFIG_HOME, 'tpv-ktools'));
  return [...new Set(defaults)];
}

function envValues(provider, env) {
  const values = provider.variables.map(variable => (env[variable] ?? '').trim());
  return provider.aliases ? values.filter(Boolean).slice(0, 1) : values;
}

async function statIfPresent(file) {
  try { return await lstat(file); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function readCredentialFile(file, { privateFile = false, platform = process.platform } = {}) {
  const inspected = await lstat(file);
  if (!inspected.isFile() || inspected.size > maxBytes) throw new Error('Invalid credential file.');
  const handle = await open(file, fileFlags);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxBytes || inspected.dev !== info.dev || inspected.ino !== info.ino
        || (privateFile && platform !== 'win32' && (info.mode & 0o077) !== 0)) {
      throw new Error('Invalid credential file.');
    }
    const bytes = Buffer.alloc(maxBytes + 1);
    try {
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await handle.read(bytes, length, bytes.length - length, null);
        if (!bytesRead) break;
        length += bytesRead;
      }
      if (length > maxBytes) throw new Error('Invalid credential file.');
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)).trim();
    } finally {
      bytes.fill(0);
    }
  } finally {
    await handle.close();
  }
}

async function readProfile(file, provider) {
  try {
    return await readCredentialFile(file);
  } catch {
    throw invalidConfig(`Could not read ${provider.file} in your profile. Check that it contains ${provider.format}.`);
  }
}

function manualCredential(id, raw, context = {}) {
  const provider = providerFor(id, context);
  try {
    if (typeof raw !== 'string' || Buffer.byteLength(raw) > maxBytes || !raw.trim()) throw new Error();
    return readValue(id, provider, 'profile', raw.trim());
  } catch {
    throw invalidConfig(`Provide ${provider.name} credentials as ${provider.format}.`);
  }
}

function readValue(id, provider, source, raw) {
  try {
    if (id === 'dango-ai') {
      if (source === 'desktop') return normalizeDangoCredentials(JSON.parse(raw));
      if (source === 'environment') return normalizeDangoCredentials({ appKey: raw[0], appSecret: raw[1] });
      const colon = raw.indexOf(':');
      if (colon < 1) throw new Error();
      return normalizeDangoCredentials({ appKey: raw.slice(0, colon), appSecret: raw.slice(colon + 1) });
    }
    let key = source === 'environment' ? raw[0] : raw;
    // The dashboard's subscription UUID can prefix a Vultr key copied from a profile file.
    if (id === 'vultr' && key.includes(':')) {
      const colon = key.indexOf(':');
      const prefix = key.slice(0, colon).trim();
      if (source === 'profile' || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(prefix)) {
        if (!/^[!-~]+$/u.test(prefix)) throw new Error();
        key = key.slice(colon + 1).trim();
      }
    }
    if (!/^[!-~]{1,1024}$/u.test(key)) throw new Error();
    return key;
  } catch {
    if (source === 'profile') throw invalidConfig(`Set ${provider.file} to ${provider.format}.`);
    if (source === 'desktop') throw invalidConfig(`Replace the saved ${provider.name} credentials in Preferences → Integrations.`);
    throw invalidConfig(`Set ${provider.variables.join(provider.aliases ? ' or ' : ' and ')} to valid ${provider.name} credentials.`);
  }
}

async function profileCandidate(id, provider, context) {
  const files = profileDirectories(context).map(directory => path.join(directory, provider.file));
  let existing;
  let failure;
  for (const file of files) {
    try {
      const info = await statIfPresent(file);
      if (!info) continue;
      if (!info.isFile()) throw invalidConfig(`Use a regular ${provider.file} file containing ${provider.format}.`);
      existing ??= file;
      const raw = await readProfile(file, provider);
      if (raw) return { file, value: readValue(id, provider, 'profile', raw) };
    } catch (error) {
      failure ??= error.exitCode === 78 ? error : invalidConfig(`Could not inspect ${provider.file} in your profile.`);
    }
  }
  return { file: existing ?? files[0], value: null, failure };
}

function environmentCandidate(id, provider, context) {
  const values = envValues(provider, context.env ?? process.env);
  if (!values.length || !values.every(Boolean)) return { value: null, partial: values.some(Boolean) };
  try { return { value: readValue(id, provider, 'environment', values) }; }
  catch (failure) { return { value: null, failure }; }
}

async function credentialStatus(id, context = {}) {
  const provider = providerFor(id, context);
  const environment = environmentCandidate(id, provider, context);
  const profile = await profileCandidate(id, provider, context).catch(() => ({ value: null, file: null }));
  return {
    variables: provider.variables,
    environmentConfigured: Boolean(environment.value),
    profileConfigured: Boolean(profile.value),
    profileFile: profile.file ? { path: profile.file, format: provider.format } : null,
  };
}

/** Open an existing usable or editable candidate. A new file is empty and never truncates a saved credential. */
async function ensureCredentialFile(id, context = {}) {
  const provider = providerFor(id, context);
  const { file } = await profileCandidate(id, provider, context);
  try {
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const handle = await open(file, 'wx', 0o600).catch(error => {
      if (error.code === 'EEXIST') return null;
      throw error;
    });
    if (handle) await handle.close();
    else if (!(await lstat(file)).isFile()) throw new Error();
    return file;
  } catch {
    throw invalidConfig(`Could not create or open ${provider.file} in your credential folder.`);
  }
}

/** Resolve the complete credential from one source. Never combine keys saved for different accounts. */
async function providerCredential(id, context = {}) {
  const provider = providerFor(id, context);
  const saved = await context.readDesktop?.(id);
  if (saved) return { value: readValue(id, provider, 'desktop', saved), source: 'desktop' };
  const profile = await profileCandidate(id, provider, context).catch(failure => ({ value: null, failure }));
  if (profile.value) return { value: profile.value, source: 'profile' };
  const environment = environmentCandidate(id, provider, context);
  if (environment.value) return { value: environment.value, source: 'environment' };
  if (profile.failure) throw profile.failure;
  if (environment.failure) throw environment.failure;
  if (environment.partial) throw invalidConfig(`Set both ${provider.variables.join(' and ')} to use the environment credential.`);
  if (context.optional) return null;
  const desktop = context.readDesktop ? 'Save credentials in Preferences → Integrations, set ' : 'Set ';
  const variables = provider.variables.join(provider.aliases ? ' or ' : ' and ');
  throw invalidConfig(`${desktop}${variables}, or provide ${provider.file} in your credential folder.`);
}

module.exports = { credentialProviders, credentialStatus, ensureCredentialFile, providerCredential, manualCredential,
  readCredentialFile, maximumCredentialBytes: maxBytes };
