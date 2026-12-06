# Shared karaoke code

## Current integration

KaraStudio uses Proper Karaoke Core 0.1.3 for lyric timing types, LRC and SRT adapters, verified desktop updates, and shared shell completion scripts and installation. The CLI supplies its own grammar and completion candidates. The vendored tarball and its SHA-256 checksum are pinned. The archive includes its MPL 2.0 notice and corresponding source. A clean npm install uses the package from this checkout. [Proper Karaoke Core](https://github.com/thepropervolume/proper-karaoke-core)

Enhanced LRC imports preserve closing timestamps, and outputs include the closing marker for the last word. KaraStudio still owns its project JSON, ASS formatting for MP4 and CD+G, waveform edits, and TPV kits.

To update Core, download the tarball and SHA256SUMS.txt from its release or build it from the pinned Core source with npm pack. Verify or record the checksum, replace the previous version in vendor, and install the new tarball with npm install --save-exact. Commit the tarball, checksum, manifest, and lockfile together. Run npm ci, npm run build, and npm test from the KaraStudio checkout.

## Move into core

- Provider-neutral stem roles, mixer, playback clock, and timeline contracts.
- Remaining timing validation shared by the two apps.
- Canvas lyric renderer and reusable preview primitives.
- Audio decoding/output utilities that are not tied to one app's permissions or IPC.

## Keep in each app

- KaraFun, Karaoke Nerds, YouTube, and other provider/session code.
- Electron main/preload bridges, local file pickers, local database, and settings UI.
- KaraStudio's update choice and how the editor hands off a verified update after project recovery.
- KaraStudio authoring/editing, model selection, FFmpeg export, TPV kit workflow.
- Booth singer rotation, show management, remote queue, and display-window lifecycle.

## Next migration

KaraStudio still uses playback and renderer modules copied from Booth commit d783e04b52da3b71ded080be206663b310e12b30. Changes needed for KaraStudio's larger local audio and waveform are kept with KaraStudio. Before extracting the common renderer, migrate Booth's compatible lyric format entry points to the same Core package and run its playback and import tests.
