/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, mkdtemp, rename, rmdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { Arch } from 'electron-builder';

export const ytDlpVersion = '2026.12.06';
const releaseRoot = `https://github.com/yt-dlp/yt-dlp/releases/download/${ytDlpVersion}`;
const sourceRoot = `https://raw.githubusercontent.com/yt-dlp/yt-dlp/${ytDlpVersion}`;
const cacheRoot = fileURLToPath(new URL('../dist-electron/tool-cache/', import.meta.url));
const githubCdn = new Set(['https://release-assets.githubusercontent.com', 'https://objects.githubusercontent.com']);

const asset = (name, bytes, sha256, base = releaseRoot) => ({ name, bytes, sha256, url: `${base}/${name}` });

// Upstream immutable release assets and SHA2-256SUMS for this exact version.
const windowsX64 = asset('yt-dlp.exe', 23634477, 'ac8abef21e2c2a6a341cff7969b05497aad40390b22beb5ab1bd1cdcf8792df5');
const windowsArm64 = asset('yt-dlp_arm64.exe', 22827788, 'c573b573e0a12d6889ab9c39a96377026cfb31b50503499f9793cca69c0f6c82');
const linuxX64 = asset('yt-dlp_linux', 41146552, 'babeaad74de6d6457ea026b3934fff8de57e0d65a353d93895957af07c427046');
const linuxArm64 = asset('yt-dlp_linux_aarch64', 40762104, '08f4e51c5b8ed97db1a9ee4b0a30d4865472223f8ebb8684dc343f726e2cac31');
const macUniversal = asset('yt-dlp_macos', 37491008, '4cc85940e10e5d7f8705d1461dba87fda6d9f703fc3ea3de978349c4492c1417');
const assetsByTarget = new Map([
  ['win32:x64', windowsX64], ['win32:arm64', windowsArm64],
  ['linux:x64', linuxX64], ['linux:arm64', linuxArm64],
  ['darwin:x64', macUniversal], ['darwin:arm64', macUniversal], ['darwin:universal', macUniversal],
]);

const notices = [
  asset('LICENSE', 1211, '7e12e5df4bae12cb21581ba157ced20e1986a0508dd10d0e8a4ab9a4cf94e85c', sourceRoot),
  asset('THIRD_PARTY_LICENSES.txt', 245018, '510233b06ab5222b087d3384ac82ee3f369fde9991fb71e08175d88b72383584', sourceRoot),
];

export function bundledYtDlpAsset(platform, arch) {
  return assetsByTarget.get(`${platform}:${arch}`);
}

async function matches(path, pin) {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size !== pin.bytes) return false;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest('hex') === pin.sha256;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function preparePinnedYtDlpAsset(directory, pin, fetchAsset = fetch) {
  await mkdir(directory, { recursive: true });
  const cached = join(directory, pin.name);
  if (await matches(cached, pin)) return cached;

  const scratch = await mkdtemp(join(directory, '.download-'));
  const pending = join(scratch, 'asset');
  try {
    const request = { redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(180_000) };
    let response = await fetchAsset(pin.url, request);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      const target = location && URL.parse(location);
      if (!target || !githubCdn.has(target.origin) || target.username || target.password) throw new Error('Unexpected download location.');
      response = await fetchAsset(target.href, request);
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`Download unavailable (HTTP ${response.status}).`);
    }
    const hash = createHash('sha256');
    let bytes = 0;
    const check = new Transform({ transform(chunk, _encoding, done) {
      bytes += chunk.length;
      if (bytes > pin.bytes) return done(new Error('Download exceeds its pinned size.'));
      hash.update(chunk);
      done(null, chunk);
    } });
    await pipeline(Readable.fromWeb(response.body), check, createWriteStream(pending, { flags: 'wx', mode: 0o600 }), { signal: request.signal });
    if (bytes !== pin.bytes || hash.digest('hex') !== pin.sha256) throw new Error('Download failed its SHA-256 or size check.');
    await rename(pending, cached);
    return cached;
  } catch (error) {
    throw new Error(`Could not stage bundled yt-dlp asset ${pin.name}. ${error.message}`, { cause: error });
  } finally {
    await unlink(pending).catch(() => {});
    await rmdir(scratch).catch(() => {});
  }
}

// electron-builder invokes this for each target before platform signing and installer creation.
export default async function packYtDlp({ electronPlatformName: platform, arch, appOutDir, packager }) {
  const architecture = Arch[arch];
  const binary = bundledYtDlpAsset(platform, architecture);
  if (!binary) throw new Error(`No bundled yt-dlp asset for ${platform}/${architecture}.`);
  const resources = packager.getResourcesDir(appOutDir);
  const toolDirectory = join(resources, 'media-tools');
  const licenseDirectory = join(resources, 'licenses', 'yt-dlp');
  await Promise.all([mkdir(toolDirectory, { recursive: true }), mkdir(licenseDirectory, { recursive: true })]);
  const cache = join(cacheRoot, ytDlpVersion);
  await Promise.all([binary, ...notices].map(async pin => {
    const isExecutable = pin === binary;
    const output = isExecutable ? join(toolDirectory, platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp') : join(licenseDirectory, pin.name);
    await copyFile(await preparePinnedYtDlpAsset(cache, pin), output);
    if (!await matches(output, pin)) throw new Error(`The packaged yt-dlp asset ${pin.name} failed verification.`);
    if (platform !== 'win32') await chmod(output, isExecutable ? 0o755 : 0o644);
  }));
}
