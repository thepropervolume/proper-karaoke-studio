/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { lstat, readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const windowsExecutable = 'The Proper Volume Karaoke Studio.exe';
const linuxExecutable = 'proper-karaoke-studio';
const macExecutable = 'KaraStudio';
const linuxApplication = '/opt/KaraStudio/proper-karaoke-studio';
const macApplication = 'KaraStudio.app/Contents/MacOS/KaraStudio';

export function updateDownloadExample(platform = process.platform) {
  const filename = platform === 'win32' ? 'KaraStudio-Setup.exe'
    : platform === 'darwin' ? 'KaraStudio.dmg'
      : process.execPath === linuxApplication ? 'KaraStudio.deb' : 'KaraStudio.AppImage';
  return 'update download --output ' + filename;
}

export function isStudioExecutable(name, platform) {
  switch (platform) {
    case 'win32': return name.toLowerCase() === windowsExecutable.toLowerCase();
    case 'linux': return name === linuxExecutable;
    case 'darwin': return name === macExecutable;
    default: return false;
  }
}

/** Accept the desktop's own bundled CLI, which shares its version and resources. */
export async function bundledStudioRuntime({
  platform = process.platform, executable = process.execPath, resources = process.resourcesPath,
  entry = process.argv[1], electron = process.versions.electron, appImage = process.env.APPIMAGE, home = homedir(),
} = {}) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  if (!electron || !paths.isAbsolute(resources ?? '') || !entry || !isStudioExecutable(paths.basename(executable), platform)) return undefined;
  const equal = (a, b) => platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  try {
    const actual = await realpath(executable);
    const root = paths.dirname(actual);
    const expectedResources = paths.join(platform === 'darwin' ? paths.dirname(root) : root,
      platform === 'darwin' ? 'Resources' : 'resources');
    const actualResources = await realpath(resources);
    const bundledEntry = await realpath(paths.join(actualResources, 'studio-cli.cjs'));
    if (!equal(actualResources, expectedResources)
      || !equal(bundledEntry, paths.join(actualResources, 'studio-cli.cjs'))
      || !equal(await realpath(entry), bundledEntry)) return undefined;
    const info = { executable: actual, resources: actualResources };
    if (platform === 'win32') {
      const marker = paths.join(actualResources, 'tpv-studio-install-kind');
      const stat = await lstat(marker).catch(() => null);
      const installed = Boolean(stat?.isFile()) && stat.size === 4 && await readFile(marker, 'utf8') === 'nsis';
      return { ...info, kind: installed ? 'nsis' : 'zip', installable: installed };
    }
    if (platform === 'darwin') {
      const installable = [paths.join('/Applications', macApplication), paths.join(home, 'Applications', macApplication)].includes(actual);
      return { ...info, kind: 'dmg', installable };
    }
    if (paths.isAbsolute(appImage ?? '') && /\.appimage$/i.test(appImage) && /\/\.mount_[^/]+\//.test(actual)) {
      return { ...info, kind: 'appimage', appImage, installable: true };
    }
    return { ...info, kind: 'deb', installable: actual === linuxApplication };
  } catch {
    return undefined;
  }
}
