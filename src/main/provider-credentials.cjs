/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { constants } = require('node:fs');
const { lstat, open } = require('node:fs/promises');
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

function providerFor(id) {
  if (!Object.hasOwn(credentialProviders, id)) throw new Error('Choose a supported credential provider.');
  return credentialProviders[id];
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

function environmentConfigured(provider, env) {
  const values = envValues(provider, env);
  return values.length > 0 && values.every(Boolean);
}

async function credentialFile(provider, context) {
  for (const directory of profileDirectories(context)) {
    const file = path.join(directory, provider.file);
    const info = await lstat(file).catch(error => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw invalidConfig(`Could not inspect ${provider.name} credentials in your profile.`);
    });
    if (!info) continue;
    if (!info.isFile() || info.size < 1 || info.size > maxBytes) {
      throw invalidConfig(`Use a regular ${provider.file} file containing ${provider.format}.`);
    }
    return file;
  }
  return null;
}

async function readProfile(file, provider) {
  try {
    const handle = await open(file, fileFlags);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size < 1 || stat.size > maxBytes) throw new Error();
      const bytes = Buffer.alloc(maxBytes + 1);
      const { bytesRead } = await handle.read(bytes);
      if (!bytesRead || bytesRead > maxBytes) throw new Error();
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytesRead)).trim();
    } finally {
      await handle.close();
    }
  } catch {
    throw invalidConfig(`Could not read ${provider.file} in your profile. Check that it contains ${provider.format}.`);
  }
}

function readValue(id, source, raw) {
  const provider = providerFor(id);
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
    if (id === 'vultr' && key.includes(':')
        && (source === 'profile' || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}:/i.test(key))) {
      const colon = key.indexOf(':');
      if (!/^[!-~]+$/u.test(key.slice(0, colon))) throw new Error();
      key = key.slice(colon + 1);
    }
    if (!/^[!-~]{1,1024}$/u.test(key)) throw new Error();
    return key;
  } catch {
    if (source === 'profile') throw invalidConfig(`Set ${provider.file} to ${provider.format}.`);
    if (source === 'desktop') throw invalidConfig(`Replace the saved ${provider.name} credentials in Preferences → Integrations.`);
    throw invalidConfig(`Set ${provider.variables.join(provider.aliases ? ' or ' : ' and ')} to valid ${provider.name} credentials.`);
  }
}

async function credentialStatus(id, context = {}) {
  if (!Object.hasOwn(credentialProviders, id)) return { variables: [], environmentConfigured: false, profileConfigured: false };
  const provider = credentialProviders[id];
  const complete = environmentConfigured(provider, context.env ?? process.env);
  // The status path must stay usable even if the profile contains a malformed credential file.
  const profileConfigured = Boolean(await credentialFile(provider, context).catch(() => null));
  return { variables: provider.variables, environmentConfigured: complete, profileConfigured };
}

/** Resolve the complete credential from one source. Never combine keys saved for different accounts. */
async function providerCredential(id, context = {}) {
  const provider = providerFor(id);
  const values = envValues(provider, context.env ?? process.env);
  if (values.length && values.every(Boolean)) {
    return { value: readValue(id, 'environment', values), source: 'environment' };
  }
  const saved = await context.readDesktop?.(id);
  if (saved) return { value: readValue(id, 'desktop', saved), source: 'desktop' };
  const file = await credentialFile(provider, context);
  if (file) return { value: readValue(id, 'profile', await readProfile(file, provider)), source: 'profile' };
  if (values.some(Boolean)) throw invalidConfig(`Set both ${provider.variables.join(' and ')} to use the environment credential.`);
  if (context.optional) return null;
  const desktop = context.readDesktop ? 'Save credentials in Preferences → Integrations, set ' : 'Set ';
  const variables = provider.variables.join(provider.aliases ? ' or ' : ' and ');
  throw invalidConfig(`${desktop}${variables}, or provide ${provider.file} in your credential folder.`);
}

module.exports = { credentialProviders, credentialStatus, providerCredential };
