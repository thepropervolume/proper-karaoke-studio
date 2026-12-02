/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { tmpdir } from 'node:os';
import { createDesktopUpdater } from '@thepropervolume/karaoke-core/desktop-updates';

const releasePage = 'https://release.thepropervolume.com/studio/';

function isNewer(latest, current) {
  const published = latest.split('.').map(Number);
  const installed = current.split('.').map(Number);
  const firstDifference = published.findIndex((part, index) => part !== installed[index]);
  return firstDifference !== -1 && published[firstDifference] > installed[firstDifference];
}

export async function checkStudioUpdate({ version, fetchImpl, platform, arch }) {
  const unavailable = { status: 'unavailable', currentVersion: version, latestVersion: null, url: releasePage };
  let updater;
  try {
    // Query from a baseline so Core returns the verified release even when the installed version is newer.
    // Notify mode leaves the cache untouched and requests only the signed manifest.
    updater = createDesktopUpdater({ product: 'studio', runningVersion: '0.0.0', cacheDirectory: tmpdir(),
      mode: 'notify', fetch: fetchImpl, platform, arch });
  } catch (error) {
    if (error.code === 'configuration') return unavailable;
    throw error;
  }
  const result = await updater.check({ manual: true });
  if (result.status !== 'available') return unavailable;
  const latestVersion = result.update.version;
  return {
    status: isNewer(latestVersion, version) ? 'available' : 'current',
    currentVersion: version, latestVersion, url: `${releasePage}v${latestVersion}/`,
  };
}
