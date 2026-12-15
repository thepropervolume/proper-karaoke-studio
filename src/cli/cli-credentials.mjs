/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access } from 'node:fs/promises';
import path from 'node:path';
import credentialStore from '../main/provider-credentials.cjs';
import credentialStdio from '../main/credential-stdio.cjs';
import integrationSecrets from '../main/integration-secrets.cjs';
import { bundledStudioRuntime } from './desktop-runtime.mjs';
import { desktopProfileDirectory } from './profile-commands.mjs';

const { credentialProviders, manualCredential, maximumCredentialBytes, providerCredential, readCredentialFile } = credentialStore;
const { credentialHelperFlag, maximumCredentialMessageBytes, readBoundedText } = credentialStdio;

function usage(message) {
  return Object.assign(new Error(message), { exitCode: 2 });
}

function configuration(message) {
  return Object.assign(new Error(message), { exitCode: 78 });
}

export const credentialProviderId = value => value === 'dango' ? 'dango-ai' : value;

export function cliIntegrationStore(profile) {
  return integrationSecrets.createIntegrationSecrets({ directory: path.join(profile, 'integrations', 'keys'),
    safeStorage: { isAsyncEncryptionAvailable: () => false } });
}

async function helperLaunch() {
  const linux = process.platform === 'linux' ? ['--headless', '--ozone-platform=headless'] : [];
  const runtime = await bundledStudioRuntime();
  if (runtime) return { executable: runtime.executable, args: [credentialHelperFlag, ...linux] };
  const root = typeof __dirname === 'string' ? path.dirname(__dirname) : process.cwd();
  const directory = path.join(root, 'node_modules', 'electron', 'dist');
  const executable = process.platform === 'win32' ? path.join(directory, 'electron.exe')
    : process.platform === 'darwin' ? path.join(directory, 'Electron.app', 'Contents', 'MacOS', 'Electron')
      : path.join(directory, 'electron');
  await access(executable);
  return { executable, args: [root, credentialHelperFlag, ...linux] };
}

/** Invoke Electron's normal, OS-protected main process through private stdio. */
async function requestDesktopCredential(request) {
  let child;
  try {
    const { executable, args } = await helperLaunch();
    const variables = new Set(Object.values(credentialProviders).flatMap(provider => provider.variables));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      !variables.has(name.toUpperCase()) && !/^(?:ELECTRON_|NODE_OPTIONS$|NODE_PATH$|KARASTUDIO_CUSTOM_.*_API_KEY$)/iu.test(name)));
    if (process.platform === 'win32') env.ELECTRON_NO_ATTACH_CONSOLE = '1';
    const payload = JSON.stringify(request);
    if (Buffer.byteLength(payload) > maximumCredentialMessageBytes) throw new Error();
    child = spawn(executable, args, {
      env, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore'],
      signal: AbortSignal.timeout(30_000),
    });
    child.stdin.on('error', () => {});
    const closed = once(child, 'close');
    child.stdin.end(payload);
    const [output, [code]] = await Promise.all([readBoundedText(child.stdout, maximumCredentialMessageBytes), closed]);
    const result = JSON.parse(output);
    if (code === 0 && result?.ok === true && (request.action === 'read'
      ? typeof result.key === 'string' || result.key === null : result.saved === true)) return result;
  } catch {
    child?.kill();
  }
  throw configuration('Could not access KaraStudio’s saved credentials. Run the bundled CLI under your desktop user with the system keyring unlocked.');
}

export async function readManualCredentialInput({ file, fromStdin }, context = {}) {
  if (Boolean(file?.trim()) === Boolean(fromStdin)) throw usage('Choose either a credential file or standard input.');
  const stdin = context.stdin ?? process.stdin;
  if (fromStdin && stdin.isTTY) throw usage('Pipe the credential through standard input or use a private file.');
  try {
    const value = file ? await readCredentialFile(path.resolve(context.cwd ?? process.cwd(), file), {
      privateFile: true, platform: context.platform,
    }) : await readBoundedText(stdin, maximumCredentialBytes);
    if (value.trim()) return value;
  } catch {
    throw configuration('Could not read the credential. Use a private UTF-8 file (mode 0600 on Unix) or pipe it through standard input.');
  }
  throw configuration('The supplied credential is empty.');
}

export async function saveCliCredential(id, key, options, context = {}) {
  const request = context.requestDesktopCredential ?? requestDesktopCredential;
  const profile = desktopProfileDirectory(options, context);
  await request({ action: 'write', id, profile, key });
}

/** Capture per-command overrides once. Always consult the same desktop store before file and environment fallback. */
export async function createCliCredentialResolver(options = {}, context = {}) {
  const suppliedFiles = options['credential-file'] ?? [];
  const files = Array.isArray(suppliedFiles) ? suppliedFiles : [suppliedFiles];
  const overrides = new Map();
  for (const pair of files) {
    const separator = pair.indexOf('=');
    const id = credentialProviderId(pair.slice(0, separator));
    if (separator <= 0 || !Object.hasOwn(credentialProviders, id) || overrides.has(id)) {
      throw usage('Use --credential-file <provider=path> once per provider.');
    }
    overrides.set(id, { file: pair.slice(separator + 1) });
  }
  if (options['credential-stdin'] !== undefined) {
    const id = credentialProviderId(options['credential-stdin']);
    if (!Object.hasOwn(credentialProviders, id) || overrides.has(id)) {
      throw usage('Use --credential-stdin <provider> without a duplicate credential file for that provider.');
    }
    // Read this now so piped stdin is never inherited or consumed by another tool.
    overrides.set(id, { raw: await readManualCredentialInput({ fromStdin: true }, context) });
  }
  const profile = desktopProfileDirectory(options, context);
  const store = cliIntegrationStore(profile);
  const request = context.requestDesktopCredential ?? requestDesktopCredential;
  const cache = new Map();
  async function readDesktop(id) {
    if (id === 'genius' || !(await store.getStatus(id)).configured) return null;
    return (await request({ action: 'read', id, profile })).key;
  }
  async function resolve(id, { optional = false } = {}) {
    const supplied = overrides.get(id);
    if (supplied) {
      const raw = supplied.raw ?? await readManualCredentialInput(supplied, context);
      return { value: manualCredential(id, raw, context), source: 'manual' };
    }
    return providerCredential(id, { ...context, readDesktop: context.readDesktop ?? readDesktop, optional });
  }
  return (providerId, requestOptions = {}) => {
    const id = credentialProviderId(providerId);
    const key = id + ':' + Boolean(requestOptions.optional);
    if (!cache.has(key)) cache.set(key, resolve(id, requestOptions));
    return cache.get(key);
  };
}
