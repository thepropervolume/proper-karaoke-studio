/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import electronBuilder from 'electron-builder';

const { Arch, Platform, build } = electronBuilder;
if (process.platform !== 'darwin') throw new Error('Build the macOS release on a Mac.');

const targets = [
  { arch: Arch.arm64, output: 'release/macos-arm64' },
  // Electron 43 is the last release line whose Intel binaries run on Monterey.
  { arch: Arch.x64, output: 'release/macos-x64', electronVersion: '43.9.2' },
];

for (const { arch, output, electronVersion } of targets) {
  await build({
    targets: Platform.MAC.createTarget(['dmg', 'zip'], arch),
    publish: 'never',
    config: {
      ...(electronVersion ? { electronVersion } : {}),
      directories: { output },
      mac: { identity: '-', notarize: false },
    },
  });
}
