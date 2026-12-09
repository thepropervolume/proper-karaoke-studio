/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { notarize } from '@electron/notarize';
import electronBuilder from 'electron-builder';

const { Arch, Platform, build } = electronBuilder;
if (process.platform !== 'darwin') throw new Error('Build the macOS release on a Mac.');

const args = process.argv.slice(2);
const preview = args.length === 1 && args[0] === '--ad-hoc';
if (args.length && !preview) throw new Error('Use --ad-hoc only for a local preview build.');

function distributionSigning() {
  const team = process.env.STUDIO_MAC_TEAM_ID?.trim();
  if (!/^[A-Z0-9]{10}$/.test(team ?? '')) throw new Error('Set STUDIO_MAC_TEAM_ID to the Apple Developer Team ID for this release.');
  const identity = '(' + team + ')';
  const identities = execFileSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
  if (!identities.split(/\r?\n/).some(line => line.includes('"Developer ID Application:') && line.trimEnd().endsWith(identity + '"'))) {
    throw new Error('Install a valid Developer ID Application signing identity and its private key for the selected team in the Mac keychain.');
  }
  const keychainProfile = process.env.APPLE_KEYCHAIN_PROFILE?.trim();
  if (!keychainProfile) throw new Error('Store notarization credentials in the Mac keychain and set APPLE_KEYCHAIN_PROFILE to that profile name.');
  const keychain = process.env.APPLE_KEYCHAIN?.trim();
  for (const tool of ['notarytool', 'stapler']) execFileSync('/usr/bin/xcrun', ['--find', tool]);
  return { identity, keychainProfile, ...(keychain ? { keychain } : {}) };
}

const signing = preview ? null : distributionSigning();
async function notarizeArtifact(appPath) {
  console.log('Submitting ' + appPath + ' for Apple notarization.');
  const { keychainProfile, keychain } = signing;
  await notarize({ appPath, keychainProfile, keychain });
  execFileSync('/usr/bin/xcrun', ['stapler', 'validate', appPath], { stdio: 'inherit' });
}

const targets = [
  { arch: Arch.arm64, output: 'release/macos-arm64' },
  // Electron 43 is the last release line whose Intel binaries run on Monterey.
  { arch: Arch.x64, output: 'release/macos-x64', electronVersion: '43.9.2' },
];

for (const { arch, output, electronVersion } of targets) {
  const artifacts = await build({
    targets: Platform.MAC.createTarget(['dmg', 'zip'], arch),
    publish: 'never',
    config: {
      ...(electronVersion ? { electronVersion } : {}),
      directories: { output: preview ? output.replace('release/', 'release/preview/') : output },
      forceCodeSigning: !preview,
      mac: { identity: signing?.identity ?? '-', notarize: false },
      // Staple the app before creating the ZIP, then notarize the signed disk image separately.
      ...(signing ? {
        dmg: { sign: true },
        afterSign: ({ appOutDir, packager }) => notarizeArtifact(join(appOutDir, packager.appInfo.productFilename + '.app')),
      } : {}),
    },
  });
  if (signing) {
    const dmg = artifacts.find(file => file.endsWith('.dmg'));
    if (!dmg) throw new Error('The signed build did not produce a disk image.');
    const diskImage = resolve(dmg);
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', diskImage], { stdio: 'inherit' });
    await notarizeArtifact(diskImage);
  }
}
