/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkStudioUpdate } from '../src/cli/update-status.mjs';

const releasePage = 'https://release.thepropervolume.com/studio/';
// A public signed Linux release captured from the official feed, with no network access during tests.
const payload = '{"format":1,"product":"studio","version":"0.14.1","artifacts":[{"platform":"linux","arch":"x64","kind":"appimage","file":"tpv-karaoke-studio-0.14.1-linux-x64.AppImage","bytes":129107198,"sha256":"2e98818177b40d9c78e53047c3ba31db50657c795380468b66e089060ff8ed80"},{"platform":"linux","arch":"x64","kind":"deb","file":"tpv-karaoke-studio-0.14.1-linux-x64.deb","bytes":103290180,"sha256":"5eed54c95bfcf585dd4b6c6c57ffcc733516f681d228a6a0714e7446f9a55ea9"}]}';
const signature = 'oHC3G0o4-D0ZwUvN4ipUU6xmZpw4Ou5vImTvlKynDtw8IUYipDIsjfk6wJ9pKl4qKlsp3i0YlEvKNocQxc1gBw';
const response = (body = payload) => Response.json({ payload: Buffer.from(body).toString('base64url'), signature });

test('reports the signed compatible release from exactly one read-only request', async () => {
  for (const version of ['0.9.50', '0.14.1', '0.15.0']) {
    const requests: string[] = [];
    const result = await checkStudioUpdate({
      version, platform: 'linux', arch: 'x64',
      fetchImpl: async (url: string, options: RequestInit) => {
        requests.push(url);
        assert.equal(options.redirect, 'error');
        assert.equal(options.credentials, 'omit');
        return response();
      },
    });
    assert.deepEqual(requests, [releasePage + 'updates/linux-x64.json']);
    assert.deepEqual(result, {
      status: version === '0.9.50' ? 'available' : 'current', currentVersion: version,
      latestVersion: '0.14.1', url: releasePage + 'v0.14.1/',
    });
  }
});

test('does not advertise an update for another platform or architecture', async () => {
  const version = '0.13.0';
  const expected = { status: 'unavailable', currentVersion: version, latestVersion: null, url: releasePage };
  for (const target of [{ platform: 'darwin', arch: 'x64' }, { platform: 'linux', arch: 'arm64' }]) {
    assert.deepEqual(await checkStudioUpdate({ version, ...target, fetchImpl: async () => response() }), expected);
  }
  assert.deepEqual(await checkStudioUpdate({
    version, platform: 'freebsd', arch: 'x64',
    fetchImpl: async () => assert.fail('Unsupported targets must not request the feed'),
  }), expected);
});

test('rejects a manipulated signed feed', async () => {
  await assert.rejects(checkStudioUpdate({
    version: '0.13.0', platform: 'linux', arch: 'x64',
    fetchImpl: async () => response(payload.replace('0.14.1', '9.14.1')),
  }), { code: 'manifest' });
});
