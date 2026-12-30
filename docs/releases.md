# KaraStudio installers

KaraStudio installers are served from [the KaraStudio download page](https://release.thepropervolume.com/studio). Each version links its corresponding source commit and SHA-256 checksums. Compare the checksum from the version page with the file you downloaded. Run `Get-FileHash -Algorithm SHA256 -LiteralPath <installer>` on Windows, `sha256sum <installer>` on Linux, or `shasum -a 256 <installer>` on macOS before opening it. On platforms with a signed release feed, `karastudio-cli update status` verifies the release information before it reports a compatible version.

## Install KaraStudio

- On Windows x64, run the setup EXE or extract the portable ZIP and open Studio from the extracted folder.
- On Linux x64, install the Debian package on a compatible system or make the AppImage executable and launch it.
- On macOS, choose Apple silicon for an M-series Mac running macOS 13 Ventura or later, or Intel for an Intel Mac running macOS 12 Monterey or later. Both 1.1.0 builds are signed with Developer ID and notarized by Apple. Open the DMG and move the app into Applications. [Apple’s explanation of macOS app alerts](https://support.apple.com/en-us/102445)

The Windows installer registers `karastudio-cli` on PATH for the selected installation scope. Open a new terminal after setup. Windows lists the Studio name and version separately. Upgrades in the same installation folder and scope preserve the existing shortcut identity used for Start and taskbar pins. The Debian package adds the command under `/usr/bin`. Portable and drag-and-drop builds can run the CLI from the application folder. See the [CLI guide](cli.md).

Keep project media beside your editable project or back it up in a TPV kit before switching machines. On supported platforms, Studio sets up its AI Sync runtime on demand. Local stem separation and video export use separately installed tools.

<a id="update-studio"></a>

## Update KaraStudio

Open **Preferences → Updates**. Studio saves the selection immediately. **Notify Me on Startup** is the default. When an automatic check finds a new version, Studio shows a dismissible update notice below the toolbar. Choose **Download Automatically** to prepare the update, **Install on Quit** to apply it after you close Studio, or **Turn Off Automatic Checks** to check manually. **Help → Check for Updates** checks immediately and shows the result in Preferences in every mode on packaged builds.

### Find KaraStudio in desktop search

After installation, search for **KaraStudio** by name. The app also supplies TPV, Proper Volume, Karaoke Studio, Lyrics, Synchronize, LRC, CDG, SRT, and related terms to platform launchers. Search matches depend on the platform’s index and launcher. AppImage launchers need desktop integration to register the entry.

Karaoke Core verifies the signed release manifest and the selected download. Studio checks the file again before handing it to the operating system. A prepared update waits for a normal quit after Studio saves its recovery draft. Closing the editor window on macOS can leave Studio running. Use **Quit KaraStudio** to exit the application.

Windows setup, Debian packages, and macOS disk images use the platform's installer or package flow and may require approval. AppImage builds replace their own executable when the file and its directory allow a safe replacement. Portable Windows ZIPs can download and reveal a verified replacement for manual installation.

## Build locally

Use Node.js 24 and the native operating system for each package. Use the same clean Git commit for every platform. Set the release version in `package.json` and `package-lock.json` before building. Linux packaging needs `dpkg` and `fakeroot`.

Run `npm ci` and `npm test` in the Studio checkout, then build the platform's packages in `release/`.

Packaging downloads the native yt-dlp executable from a pinned upstream release. The build verifies the length and SHA-256 of the executable and its license notices, then places them in the desktop resources. Subsequent packages can reuse the verified files in `dist-electron/tool-cache/`. The regular development build requires no yt-dlp download.

| Platform | Build command | Packages |
| --- | --- | --- |
| Windows x64 | `npm run package:win -- --x64 --publish never` | NSIS setup EXE and portable ZIP |
| Linux x64 | `npm run package:linux -- --x64 --publish never` | AppImage and Debian package |
| macOS Apple silicon and Intel | `npm run package:mac:release` on Big Daddy Mac Mini | DMG and ZIP for each architecture |

Run the macOS release command from the intended release commit with a build umask of `022`. It packages Apple silicon into `release/macos-arm64/` and Intel into `release/macos-x64/`. The Intel compatibility build uses Electron 43.9.2. The updater currently selects by architecture. Verify OS-aware selection before replacing the Intel feed with a Ventura-only build. Check the [Electron support schedule](https://releases.electronjs.org/schedule) before making another Monterey release.

### Sign and notarize the Mac release

Install a valid Developer ID Application signing identity, including its private key, in the build user's keychain. Install Apple's `notarytool` and `stapler`. Set `STUDIO_MAC_TEAM_ID` to the signing team's ID and `APPLE_KEYCHAIN_PROFILE` to the profile created by `xcrun notarytool store-credentials`. Set `APPLE_KEYCHAIN` if the notary profile is stored in a separate keychain. Keep credentials in the keychain. [Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) · [Apple notarization guide](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/)

The release command signs and notarizes the app before creating the ZIP. It submits and staples the signed DMG separately. Prepare the public checksums after stapling. Use `npm run package:mac:release -- --ad-hoc` for a local preview in `release/preview/`.

For each Mac build, verify the app signature with `codesign --verify --deep --strict`, validate the app and DMG tickets with `xcrun stapler validate`, and check the executable architecture and minimum macOS version. Mount the DMG and open the app from a fresh, quarantined download with a disposable profile. Use Big Daddy Mac Mini for the Apple silicon check and Big Daddy MacBook for the Intel Monterey check. Verify the bundled CLI reports the same version and source commit. Use Record Stem on a disposable project to check that the signed app requests microphone permission and can capture audio after approval. Check the macOS public download links and the signed update feed for both architectures after publication.

Run `./scripts/windows/test-installer.ps1` in a clean, elevated Windows VM after the build to check the Installed apps entry, shortcut identity, CLI installation, and PATH restoration. Pass `-PreviousInstaller <older-setup.exe>` to test a cross-version upgrade. The Windows setup EXE is unsigned.

## Publish

Prepare each native build using its platform identifier. The command validates the two packages, gives them their public filenames, and writes checksums in `release/staged/<platform>/`.

    node scripts/upload-studio-release.mjs prepare linux-x64 release

For release-service SSH, set `STUDIO_RELEASE_SSH_KEY` and the pinned `apps.thepropervolume.com` host entry in `STUDIO_RELEASE_SSH_KNOWN_HOSTS`. From a machine that already has verified server-admin SSH access, set `STUDIO_RELEASE_SERVER_ADMIN=1` to invoke the same publisher as the release-service account.

Stage each built platform from the matching release checkout. The server groups the platform pairs by version and source commit. If the local checkout has advanced since packaging, set `STUDIO_RELEASE_COMMIT` to the commit used for the builds.

    node scripts/upload-studio-release.mjs stage linux-x64

Stage Windows, Linux, Apple silicon, and Intel before publishing a regular release. Use `publish-available` for a release explicitly limited to one or more platforms. The download page keeps the most recent earlier downloads for missing platforms and labels them with their version.

The origin retains the five most recent downloadable KaraStudio releases, including partial releases. A version also stays downloadable while needed by a platform fallback, an outgoing latest alias, or a signed update feed. Once those references move to a newer release, the next publication can retire that version.

Retired releases keep their version URL, source commit, original manifest, checksums, screenshot gallery, and release history. The archive page links to the saved original download page as text and the retirement record. Publication only removes verified installer files from retired versions. A repeat publication or screenshot refresh preserves the archive.

    node scripts/upload-studio-release.mjs prepare macos-arm64 release/macos-arm64
    node scripts/upload-studio-release.mjs prepare macos-x64 release/macos-x64
    node scripts/upload-studio-release.mjs stage macos-arm64
    node scripts/upload-studio-release.mjs stage macos-x64

    node scripts/upload-studio-release.mjs publish
    node scripts/upload-studio-release.mjs publish-available

Publication verifies the manifest's version, source commit, and package sizes. Repeat the check with `verify` for a full release or `verify-available` for a partial release. The server uses [deploy/studio-release.py](../deploy/studio-release.py) at `/opt/tpv-studio-releases/release-command.py`.

The **Sync hosted KaraStudio downloads to GitHub Releases** workflow checks for new hosted releases twice an hour. It creates the matching `vVERSION` tag at the source commit in the verified manifest and adds the download links, checksums, and manifest to [GitHub Releases](https://github.com/thepropervolume/proper-karaoke-studio/releases). Run it manually after publication to list a release immediately. When the download site shows packages from an earlier version for a missing platform, the GitHub entry labels those downloads with their own version.

### Release screenshots

Capture the desktop editor, lyric timing, and Preferences from the release source using a disposable profile and synthetic project. Use at least one Day and one Night view. Keep user media, names, system notifications, account pages, and credentials out of the frame.

On a machine with Node.js 24, the desktop capture helper opens a synthetic project in a disposable profile and saves seven 1440 × 900 screens covering Appearance, title cards, export, timing, search, singer assignments and keyboard preferences. Build the checkout first, or pass the path to the packaged desktop executable as the last argument.

    node scripts/screenshots/capture-studio.mjs release/screenshots

Use the basenames and captions in [the gallery manifest](screenshots/screenshots.json). In the capture directory, give each item a `file`, `alt`, `platform`, and `theme` in `screenshots.json`. The helper records dimensions, SHA-256, version, and the source commit. Pass the exact checkout or tag used for capture.

    node scripts/studio-screenshots.mjs prepare <capture-directory> <release-ref>
    node scripts/studio-screenshots.mjs verify <capture-directory> <release-ref>

Use the verified gallery to update the README and Debian AppStream images. Keep those basenames stable so images work in older metainfo files. The Debian package also includes the gallery under `/usr/share/doc/proper-karaoke-studio/screenshots/`.

The hosted gallery uses `/studio/screenshots/VERSION/` with the manifest and images together. Use content-hashed basenames for hosted images. The release renderer checks the exact release source before showing a gallery. Hosted screenshots travel separately from the installer manifest and signed update feed, including when refreshing screenshots for an already published version.

With the release connection configured, upload the verified gallery and publish it once that same version and source commit are on the release site. Use a numeric run ID and attempt to identify the same upload in both commands. Repeat verification with the same upload if publication needs to be retried.

    node scripts/upload-studio-release.mjs gallery-upload <gallery-directory> <run-id> <attempt>
    node scripts/upload-studio-release.mjs gallery-publish <gallery-directory> <run-id> <attempt>

The gallery command verifies published image sizes and hashes. Update the GitHub release mirror after that check. The Studio landing page shows older galleries only for platforms whose current installer links still reference those versions.

The publisher loads its sibling `gallery.py` only for screenshot commands. The shared deployment runbook pins the helper and private image decoder and documents how to verify them on the release host. [Shared gallery deployment runbook](https://github.com/thepropervolume/proper-karaoke-booth/blob/d6f0900c5efd877e6047e1efb6448f9c27a24007/deploy/release-gallery/README.md)

Studio's download pages use the Booth release site's shared stylesheet and social icons. Deploy the updated shared assets to `/srv/tpv-downloads/public/assets/` before regenerating the Studio pages.
