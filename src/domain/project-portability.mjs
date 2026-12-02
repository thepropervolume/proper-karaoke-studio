/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, realpath, rm, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import fonts from '../main/lyric-fonts.cjs';
import { mapProjectMedia, nativeProjectPath, sharedDropboxRoot } from './project-media.mjs';

const missing = error => error.code === 'ENOENT' || error.code === 'ENOTDIR';

async function ensureAssetDirectory(directory) {
  await mkdir(directory).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error(`KaraStudio cannot store project fonts at ${directory}. Choose a project location with a writable assets folder.`);
  }
}

async function existingFont(file, bytes) {
  const info = await lstat(file).catch(error => {
    if (!missing(error)) throw error;
    return null;
  });
  if (!info) return false;
  if (!info.isFile() || info.size !== bytes.length || !(await readFile(file)).equals(bytes)) {
    throw new Error(`The saved project font does not match its expected contents: ${file}. Move that file aside and save again.`);
  }
  return true;
}

async function copyProjectFont(file, projectPath) {
  const extension = extname(file).toLowerCase();
  if (!fonts.FONT_EXTENSIONS.has(extension)) return null;
  // Keep unresolved font references so unrelated edits can still be saved.
  const source = await stat(file).catch(() => null);
  if (!source?.isFile()) return null;
  const font = await fonts.fontFile(file).catch(() => null);
  if (!font) return null;

  const assets = projectPath + '.assets';
  const directory = join(assets, 'fonts');
  const hash = createHash('sha256').update(font.bytes).digest('hex');
  const target = join(directory, hash + extension);
  await ensureAssetDirectory(assets);
  await ensureAssetDirectory(directory);
  if (await existingFont(target, font.bytes)) return target;

  const temporary = join(directory, `.${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(font.bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    // Publish complete font bytes without replacing a prior file, including a concurrent save.
    await link(temporary, target).catch(async error => {
      if (error.code !== 'EEXIST' || !(await existingFont(target, font.bytes))) throw error;
    });
  } finally {
    await rm(temporary, { force: true });
  }
  return target;
}

export async function portableProjectMedia(project, projectPath) {
  const destination = resolve(projectPath);
  const directory = dirname(destination);
  const dropbox = sharedDropboxRoot(destination);
  const fontCopies = new Map();
  const sharePaths = new Map();
  const forwardSlashes = reference => reference.split(sep).join('/');
  const portableReference = reference => reference && !isAbsolute(reference) && (sep !== '/' || !reference.includes('\\'));
  const canonicalShare = share => {
    if (!sharePaths.has(share)) sharePaths.set(share, realpath(share).catch(() => null));
    return sharePaths.get(share);
  };
  return mapProjectMedia(project, async (file, kind) => {
    if (!nativeProjectPath(file)) return file;
    const reference = relative(directory, file);
    if (portableReference(reference) && reference !== '..' && !reference.startsWith('..' + sep)) return forwardSlashes(reference);
    const assetDropbox = dropbox && sharedDropboxRoot(file);
    if (assetDropbox) {
      // Locate a common share without requiring each asset to be available locally.
      if (!relative(dropbox, assetDropbox) && portableReference(reference)) return forwardSlashes(reference);
      const [projectRoot, assetRoot] = await Promise.all([canonicalShare(dropbox), canonicalShare(assetDropbox)]);
      if (projectRoot && assetRoot && !relative(projectRoot, assetRoot)) {
        const fromProjectRoot = join(dropbox, relative(assetDropbox, file));
        const withinShare = relative(directory, fromProjectRoot);
        if (portableReference(withinShare)) return forwardSlashes(withinShare);
      }
    }

    if (kind === 'lyric-font' || kind === 'footer-font') {
      if (!fontCopies.has(file)) fontCopies.set(file, copyProjectFont(file, destination));
      const font = await fontCopies.get(file);
      if (font) return forwardSlashes(relative(directory, font));
    }
    return file;
  });
}
