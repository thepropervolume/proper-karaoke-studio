/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { mkdirSync, readSync } = require('node:fs');
const path = require('node:path');
const { createIntegrationCatalog } = require('./integration-catalog.cjs');
const { createIntegrationSecrets } = require('./integration-secrets.cjs');
const { credentialProviders, manualCredential } = require('./provider-credentials.cjs');
const { maximumCredentialMessageBytes } = require('./credential-stdio.cjs');

function validRequest(request) {
  const { action, id, profile, key } = request ?? {};
  return typeof profile === 'string' && profile.length <= 4096 && path.isAbsolute(profile) && !profile.includes('\0')
    && typeof id === 'string' && (Object.hasOwn(credentialProviders, id) && id !== 'genius'
      || /^custom-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(id))
    && (action === 'read' && key === undefined || action === 'write' && typeof key === 'string');
}

async function performCredentialRequest(request, safeStorage) {
  if (!validRequest(request)) throw new Error('Invalid credential request.');
  const { profile, id, action } = request;
  const directory = path.join(profile, 'integrations');
  const secrets = createIntegrationSecrets({ directory: path.join(directory, 'keys'), safeStorage });
  const catalog = createIntegrationCatalog({ directory, secrets });
  if (action === 'read') return { key: await catalog.readKey(id) };
  const item = id.startsWith('custom-') ? (await catalog.list()).find(entry => entry.id === id) : undefined;
  const value = manualCredential(id, request.key, { customProvider: item });
  await catalog.setKey(id, id === 'dango-ai' ? JSON.stringify(value) : value);
  return { saved: true };
}

function readRequest() {
  // Read the inherited pipe before Electron opens its profile. The Windows
  // GUI process can expose an empty process.stdin stream despite having fd 0.
  const bytes = Buffer.alloc(maximumCredentialMessageBytes + 1);
  try {
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(0, bytes, length, bytes.length - length, null);
      if (!count) break;
      length += count;
    }
    if (length > maximumCredentialMessageBytes) throw new Error('Credential request is too large.');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
  } finally {
    bytes.fill(0);
  }
}

// This mode is invoked by the CLI with one request on an anonymous pipe. It never
// creates a browser window, waits for a desktop editor, or listens for local clients.
async function runCredentialHelper({ app, safeStorage }) {
  if (process.stdin.isTTY || process.stdout.isTTY) return app.exit(2);
  app.disableHardwareAcceleration();
  let reply;
  try {
    const request = JSON.parse(readRequest());
    if (!validRequest(request)) throw new Error('Invalid credential request.');
    if (request.action === 'write') mkdirSync(request.profile, { recursive: true, mode: 0o700 });
    app.setPath('userData', request.profile);
    await app.whenReady();
    app.dock?.hide();
    reply = { ok: true, ...await performCredentialRequest(request, safeStorage) };
  } catch {
    reply = { ok: false };
  }
  process.stdout.write(JSON.stringify(reply), () => {
    if (reply.ok) app.quit();
    else app.exit(1);
  });
}

module.exports = { performCredentialRequest, runCredentialHelper };
