/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { bundledYtDlpAsset, preparePinnedYtDlpAsset, ytDlpVersion } from '../scripts/package-ytdlp.mjs';

test('bundled yt-dlp resolves immutable assets for each native build', () => {
  assert.equal(bundledYtDlpAsset('win32', 'x64')?.name, 'yt-dlp.exe');
  assert.equal(bundledYtDlpAsset('linux', 'arm64')?.name, 'yt-dlp_linux_aarch64');
  assert.equal(bundledYtDlpAsset('darwin', 'arm64'), bundledYtDlpAsset('darwin', 'x64'));
  assert.equal(bundledYtDlpAsset('win32', 'mips'), undefined);
  const asset = bundledYtDlpAsset('linux', 'x64');
  assert.equal(asset?.url, `https://github.com/yt-dlp/yt-dlp/releases/download/${ytDlpVersion}/yt-dlp_linux`);
});

test('package hook keeps only the length- and SHA-256-verified upstream asset', async t => {
  const work = await mkdtemp(join(tmpdir(), 'tpv-package-ytdlp-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const payload = Buffer.from('fixed fixture');
  const url = 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/fixture';
  const redirected = 'https://release-assets.githubusercontent.com/path';
  const pin = { name: 'fixture', bytes: payload.length, sha256: createHash('sha256').update(payload).digest('hex'), url };
  await assert.rejects(preparePinnedYtDlpAsset(work, pin, async () => new Response('same length!!')), /SHA-256/);
  await assert.rejects(preparePinnedYtDlpAsset(work, pin, async () => Response.redirect('https://example.test/path')), /Unexpected download location/);
  assert.deepEqual(await readdir(work), []);
  const requests: string[] = [];
  const installed = await preparePinnedYtDlpAsset(work, pin, async (address, request) => {
    requests.push(address);
    assert.equal(request.redirect, 'manual');
    assert.equal(request.credentials, 'omit');
    return address === url ? Response.redirect(redirected) : new Response(payload);
  });
  assert.deepEqual(requests, [url, redirected]);
  assert.deepEqual(await readFile(installed), payload);
  assert.equal(await preparePinnedYtDlpAsset(work, pin, () => { throw new Error('Expected cache hit'); }), installed);
  assert.deepEqual(await readdir(work), [pin.name]);
});
