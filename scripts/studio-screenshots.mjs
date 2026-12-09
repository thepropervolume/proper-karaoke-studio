/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifestName = 'screenshots.json';
const imageName = /^screenshot-studio-[a-z0-9]+(?:-[a-z0-9]+)*\.(?:png|jpg)$/;
const platformSlug = /^[a-z][a-z0-9-]{0,39}$/;
const themeSlug = /^[a-z][a-z0-9-]{0,23}$/;
const mebibyte = 1024 * 1024;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpegFrames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function imageDimensions(file, bytes) {
  if (file.endsWith('.png') && bytes.length >= 33 && bytes.subarray(0, 8).equals(pngSignature)
      && bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (file.endsWith('.jpg') && bytes.length >= 4 && bytes.readUInt16BE() === 0xffd8) {
    let offset = 2;
    while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
      const marker = bytes[offset + 1];
      if (marker === 0xff) {
        offset++;
        continue;
      }
      const size = bytes.readUInt16BE(offset + 2);
      if (size < 2 || offset + size + 2 > bytes.length || marker === 0xda) break;
      if (jpegFrames.has(marker) && size >= 8) {
        return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) };
      }
      offset += size + 2;
    }
  }
  throw new Error('Invalid screenshot image header: ' + file);
}

async function inspectGallery(directory, entries) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 24) {
    throw new Error('Provide between one and 24 screenshot entries.');
  }
  const files = new Set();
  const screenshots = [];
  let totalBytes = 0;
  for (const entry of entries) {
    const { file, alt, platform, theme, caption } = entry ?? {};
    if (typeof file !== 'string' || file.length > 100 || basename(file) !== file || !imageName.test(file)
        || files.has(file) || typeof alt !== 'string' || !alt || alt.trim() !== alt || alt.length > 240
        || /[\u0000-\u001f\u007f]/u.test(alt)
        || typeof platform !== 'string' || !platformSlug.test(platform)
        || typeof theme !== 'string' || !themeSlug.test(theme)
        || (caption !== undefined && (typeof caption !== 'string' || !caption || caption.trim() !== caption
          || caption.length > 120 || /[\u0000-\u001f\u007f]/u.test(caption)))) {
      throw new Error('Invalid or duplicate screenshot metadata for ' + (file ?? 'unknown file') + '.');
    }
    files.add(file);
    const path = join(directory, file);
    const info = await lstat(path);
    if (!info.isFile() || info.size > 8 * mebibyte) {
      throw new Error('Expected a regular screenshot of up to 8 MiB: ' + file);
    }
    totalBytes += info.size;
    if (totalBytes > 64 * mebibyte) throw new Error('Screenshots together must be 64 MiB or smaller.');
    const bytes = await readFile(path);
    const { width, height } = imageDimensions(file, bytes);
    if (width < 320 || height < 320 || width > 4096 || height > 4096) {
      throw new Error('Unexpected screenshot dimensions: ' + file);
    }
    screenshots.push({
      file, alt, platform, theme, width, height, bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      ...(caption === undefined ? {} : { caption }),
    });
  }
  const unlisted = (await readdir(directory)).find(file => imageName.test(file) && !files.has(file));
  if (unlisted) throw new Error('Add the screenshot to ' + manifestName + ': ' + unlisted);
  return screenshots;
}

function sourceRelease(ref) {
  const options = { cwd: root, encoding: 'utf8' };
  const sourceCommit = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], options).trim();
  const { version } = JSON.parse(execFileSync('git', ['show', sourceCommit + ':package.json'], options));
  return { version, sourceCommit };
}

async function main() {
  const [action, folder, ref, ...extra] = process.argv.slice(2);
  if (!folder || !['prepare', 'verify'].includes(action) || extra.length) {
    throw new Error('Use studio-screenshots.mjs prepare <directory> [source-ref] or verify <directory> [source-ref].');
  }
  const directory = resolve(folder);
  const path = join(directory, manifestName);
  if ((await lstat(path)).size > 64 * 1024) throw new Error('Screenshot manifests must be 64 KiB or smaller.');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  const screenshots = await inspectGallery(directory, manifest.screenshots);
  if (action === 'prepare') {
    const completed = { schemaVersion: 1, product: 'studio', ...sourceRelease(ref ?? 'HEAD'), screenshots };
    await writeFile(path, JSON.stringify(completed, null, 2) + '\n');
    console.log('Prepared ' + screenshots.length + ' KaraStudio screenshots for ' + completed.version + '.');
    return;
  }
  const expected = ref && sourceRelease(ref);
  if (manifest.schemaVersion !== 1 || manifest.product !== 'studio' || !/^\d+\.\d+\.\d+$/.test(manifest.version)
      || !/^[0-9a-f]{40}$/.test(manifest.sourceCommit)
      || (expected && (manifest.version !== expected.version || manifest.sourceCommit !== expected.sourceCommit))
      || screenshots.some((entry, i) =>
        ['width', 'height', 'bytes', 'sha256'].some(key => entry[key] !== manifest.screenshots[i][key]))) {
    throw new Error('Screenshot manifest version, dimensions, or SHA-256 does not match the gallery.');
  }
  console.log('Verified ' + screenshots.length + ' KaraStudio screenshots for ' + manifest.version + '.');
}

main().catch(error => {
  console.error('KaraStudio screenshots: ' + error.message);
  process.exitCode = 1;
});
