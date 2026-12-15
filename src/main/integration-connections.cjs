/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { createHmac, randomBytes } = require('node:crypto');

/** Track only checks for the active credential, with no raw key stored in the verification cache. */
function createIntegrationConnections() {
  const salt = randomBytes(32);
  const attempts = new Map();

  function fingerprint(credential) {
    return createHmac('sha256', salt).update(JSON.stringify(credential)).digest('hex');
  }

  async function verify(id, resolve, check) {
    const attempt = {};
    attempts.set(id, attempt);
    try {
      const credential = await resolve();
      const result = await check(credential);
      if (result.connected) attempt.fingerprint = fingerprint(credential);
      return result;
    } finally {
      if (!attempt.fingerprint && attempts.get(id) === attempt) attempts.delete(id);
    }
  }

  async function connected(id, resolve) {
    const attempt = attempts.get(id);
    if (!attempt?.fingerprint) return false;
    const credential = await resolve().catch(() => null);
    if (attempts.get(id) !== attempt) return false;
    if (credential && attempt.fingerprint === fingerprint(credential)) return true;
    attempts.delete(id);
    return false;
  }

  return { verify, connected, reset: id => attempts.delete(id) };
}

module.exports = { createIntegrationConnections };
