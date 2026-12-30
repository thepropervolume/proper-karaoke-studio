/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import fonts from '../main/lyric-fonts.cjs';

const { createFontLibrary } = fonts;
const windowsAbsolute = file => /^[A-Za-z]:[\\/]/.test(file) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(file);
const dropboxName = name => /^Dropbox(?: \([^\\/]+\))?$/i.test(name);
const fontName = /^([a-f0-9]{64})(\.(?:ttf|otf))$/i;

export function nativeProjectPath(file) {
  if (process.platform === 'win32') return windowsAbsolute(file) || /^\/\/[^/]+\/[^/]+/.test(file);
  return !windowsAbsolute(file) && path.posix.isAbsolute(file);
}

/** Keep foreign absolute paths intact, so a missing asset can be relinked on either OS. */
export function projectMediaPath(file, projectFolder) {
  if (windowsAbsolute(file) || path.posix.isAbsolute(file) || /^[A-Za-z]:/.test(file)
    || (process.platform === 'win32' && file.startsWith('\\'))) return file;
  return path.resolve(projectFolder, file);
}

function parts(file) {
  return file.split(/[\\/]+/).filter(Boolean);
}

export function sharedDropboxRoot(file) {
  if (!nativeProjectPath(file)) return null;
  let folder = path.dirname(file);
  while (folder !== path.dirname(folder)) {
    if (dropboxName(path.basename(folder))) return folder;
    folder = path.dirname(folder);
  }
  return null;
}

function safeJoin(parent, suffix) {
  if (!suffix.length || suffix.some(part => part === '..' || part === '.' || /[\\/:\x00]/.test(part))) return null;
  return path.join(parent, ...suffix);
}

async function regularFile(file) {
  if (!file || !nativeProjectPath(file)) return false;
  return stat(file).then(info => info.isFile(), () => false);
}

function withFontRoots(projectFile, extra) {
  const home = homedir();
  const config = process.platform === 'win32'
    ? process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
    : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
      : process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  return [
    path.join(projectFile + '.assets', 'fonts'),
    ...extra,
    path.join(config, 'proper-karaoke-studio', 'lyric-fonts'),
    path.join(config, 'KaraStudio', 'lyric-fonts'),
    path.join(config, 'The Proper Volume Karaoke Studio', 'lyric-fonts'),
    path.join(config, 'tpv-karaoke-studio-cli', 'preset-fonts'),
  ];
}

function matchingLocalProjectSuffix(source, projectFile) {
  const folder = path.dirname(projectFile);
  const local = parts(folder);
  // An exact companion directory is stronger evidence than a name match.
  const siblings = new Set([path.basename(projectFile) + '.stems', path.basename(projectFile) + '.assets']);
  const companionIndex = source.findLastIndex(part => siblings.has(part));
  if (companionIndex >= 0) return safeJoin(folder, source.slice(companionIndex));
  const [parent, leaf] = local.slice(-2);
  const index = source.findLastIndex((component, at) => component === leaf && source[at - 1] === parent);
  return index < 0 ? null : safeJoin(folder, source.slice(index + 1));
}

async function resolveAsset(file, kind, projectFile, fontRoots, dropboxRoots) {
  const isFont = kind === 'lyric-font' || kind === 'footer-font';
  const source = parts(file);
  const share = source.findLastIndex(dropboxName);
  const relocated = share >= 0 ? dropboxRoots
    .filter(root => path.basename(root).toLowerCase() === source[share].toLowerCase())
    .map(root => safeJoin(root, source.slice(share + 1))) : [];
  const nearby = matchingLocalProjectSuffix(source, projectFile);
  const normalized = process.platform !== 'win32' && nativeProjectPath(file) && file.includes('\\')
    ? file.replaceAll('\\', '/') : null;
  const candidates = [...new Set([file, normalized, ...relocated, nearby].filter(candidate => candidate && nativeProjectPath(candidate)))];
  // Import used content-addressed names, so the identical cached face can be
  // recovered without guessing from the family name or regular/bold variants.
  const matches = isFont ? fontName.exec(source.at(-1) ?? '') : null;
  if (matches) {
    const [, digest, suffix] = matches;
    const roots = [...candidates.map(candidate => path.dirname(candidate)), ...fontRoots];
    for (const root of new Set(roots)) {
      const exact = await createFontLibrary(root).findByHash(digest.toLowerCase(), suffix.toLowerCase());
      if (exact) return exact.path;
    }
    return file;
  }
  for (const candidate of candidates) {
    if (await regularFile(candidate)) return candidate;
  }
  return file;
}

/** Apply the same reference traversal to opening and saving. Cue data never changes here. */
export async function mapProjectMedia(project, map) {
  const reference = (file, kind) => file ? map(file, kind) : file;
  const mapFont = async (font, kind) => font ? { ...font, path: await reference(font.path, kind) } : font;
  const [stems, importedCdg, backgroundPath, lyricFont, logo, opening, closing, openingAudio, titleBackdrop, footer] = await Promise.all([
    Promise.all(project.stems.map(async stem => ({ ...stem, path: await reference(stem.path, 'stem') }))),
    reference(project.importedCdg, 'graphic'),
    reference(project.backgroundPath, 'backdrop'),
    mapFont(project.lyricStyle.customFont, 'lyric-font'),
    reference(project.videoPresentation.logo.path, 'logo'),
    reference(project.videoPresentation.openingAnimation.path, 'opening'),
    reference(project.videoPresentation.closingAnimation.path, 'closing'),
    reference(project.videoPresentation.openingAudio?.path, 'opening-audio'),
    reference(project.videoPresentation.titleCard.backgroundPath, 'title-backdrop'),
    mapFont(project.videoPresentation.titleCard.footerCustomFont, 'footer-font'),
  ]);
  const presentation = project.videoPresentation;
  return {
    ...project, stems, importedCdg, backgroundPath,
    lyricStyle: { ...project.lyricStyle, ...(lyricFont ? { customFont: lyricFont } : {}) },
    videoPresentation: {
      ...presentation, titleCard: { ...presentation.titleCard, backgroundPath: titleBackdrop, ...(footer ? { footerCustomFont: footer } : {}) },
      logo: { ...presentation.logo, path: logo },
      openingAnimation: { ...presentation.openingAnimation, path: opening },
      closingAnimation: { ...presentation.closingAnimation, path: closing },
      openingAudio: { ...presentation.openingAudio, path: openingAudio },
    },
  };
}

export function resolveProjectMedia(project, projectFile, { fontRoots = [], dropboxRoots } = {}) {
  const file = path.resolve(projectFile);
  const alongside = sharedDropboxRoot(file);
  const roots = withFontRoots(file, fontRoots);
  const shares = [...new Set([alongside, ...(dropboxRoots ?? [
    path.join(homedir(), 'Dropbox'), path.join(homedir(), 'Library', 'CloudStorage', 'Dropbox'),
  ])].filter(Boolean))];
  const memo = new Map();
  return mapProjectMedia(project, (reference, kind) => {
    const key = (kind === 'lyric-font' || kind === 'footer-font' ? 'font:' : 'media:') + reference;
    if (!memo.has(key)) memo.set(key, resolveAsset(reference, kind, file, roots, shares));
    return memo.get(key);
  });
}
