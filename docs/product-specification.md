# KaraStudio — Product Specification

## Purpose

KaraStudio is a desktop authoring tool for creating karaoke tracks from audio stems and timed lyrics. It previews the result with the same lyric renderer used in KaraBooth, then exports a video or a portable TPV kit.

## One-command karaoke production

1. Provide one recording URL, confirm the artist and title, and pick a reusable brand setup. The setup points to a lyric style, title and logo settings, and an optional song backdrop. Explicit flags can override those choices for one recording.
2. Download the source to the job folder. Use supplied lyrics when available, or use the configured ktools lookup and formatting rules. Keep the selected lyrics and lookup report beside the editable project for review.
3. Separate the accompaniment from the lead. Use a model that can retain backing vocals in the accompaniment or provide them as a separate stem. For separate stems, mix the accompaniment plus the chosen backing gain while keeping lead muted. Preserve the stems for re-editing.
4. Align the lyrics to the same recording. Prefer an isolated lead when available. Check for timing drift and save cues that still need attention in the project. Keep explicitly supplied timings only when requested.
5. Render the branded MP4, a JPEG from the composed title screen, a CD+G/MP3 ZIP, and Enhanced LRC. The CD+G graphics, paired MP3, and Enhanced LRC use the same song clock. The MP4 also carries the presentation timing for titles and animation. Keep a review manifest with the outputs and flagged cues.
6. Review the recording version, audible backing mix, cue accuracy, and title layout. Revise the project and regenerate the package without repeating the download or separation. Publication to YouTube requires a separate human action.

The workflow is available through `song create --package` and `export package`. Use **File → Import Song from URL** or `song import` to download a recording as a WAV and start an editable `.json.psj` without running production. Imports use structured track metadata when available and allow edits. The production command checkpoints the project after acquiring audio, after lyric lookup, and after separation. Picking the right version for fully automatic production and resuming a production job in one command remain separate work. A complete production profile would retain the separator and model, alignment engine, lyric source, output quality, naming, and branding.

## Prototype 0.25.1

### Implemented

- Import multiple local audio files and label each as instrumental, lead, backing, or other; voice names are editable.
- Preview synchronized stems with independent stem gain and master volume.
- Assign lyric cues to up to four singers with their own colors and optional names. Cues can overlap in the preview and authored graphics, with one font shared across all singers.
- Use the two panel buttons beside the song information to hide or restore navigation and the resizable Cue Sheet. Click lyric text in either view to move the playback position and edit at the cursor. Replacing words in place keeps their timings. Changing the number of timed parts flags the cue for review.
- In multi-singer songs, mark the first entrance, changes of singer and returns after all the lyrics have cleared.
- Capture line or word starts at the playhead, with undo, redo, and session cancellation. Set individual timing fields from the context menu or split a line into an editable word draft.
- Shift all lyric cues, a selection, or one line by a shared offset that also moves its word timings. Undo the most recent shift.
- Scrub, pan, and zoom at the pointer in a resizable waveform. Move a cue to the playhead while retaining word offsets. Transport can skip back 5 seconds or ahead 10 seconds.
- Work in a Booth-style workspace with Studio's Bouncing Ball icon, Day and Night appearance, selectable accents, a large singer preview, a resizable editor, and fixed playback controls. [Workspace guide](workspace.md)
- Show the Studio Bouncing Ball and website link on the desktop splash, using the saved Day or Night appearance.
- Save a bundled or custom lyric font, font size, leading, casing, colors, and two to six rows. Four rows are the default. Finished lines hold until halfway through the next sung line when the row is available. The preview and MP4 share lyric and bar timing. Authored CD+G uses the lyric timing with a format-specific layout and palette.
- A moving lead-in cursor meets the first lyric at its sung onset, with 1.5 seconds of approach. Preview and MP4 add only the silent time needed to show it. Repeats after later lyric gaps are optional and default to gaps of at least four seconds.
- Save shared defaults and reusable presets for lyric appearance and title cards. Select the sections and custom fonts when exporting or importing, with all available options selected by default. Presets carry footer text and leave song title and subtitle text in the project.
- Edit lyric appearance and video presentation beside the live preview with Save and Cancel. Retain each look's preset name and transfer separate brand palettes of up to 15 colors.
- Format imported or pasted lyrics with adjustable minimum, target, and maximum line lengths. The formatter leaves timed cues available until the user rebuilds them. [Formatting guide](workspace.md)
- Fetch and format a draft by artist and title through the installed ktools scripts. Preview the result before applying the draft. [Lyric workspace](workspace.md)
- Force-align supplied lyrics to a selected audio track with WhisperX or Qwen locally, or with Vultr or AudioShake after upload approval. Studio retains supplied words and line breaks, limits Qwen timestamps to the selected audio, and handles missing WhisperX tokenizer data without a shared-directory download. [Lyric Sync](lyric-synchronization.md)
- Sync an existing cue range within explicit audio bounds and retain the rest of the song’s timing. Review suspicious gaps and unusually long words after alignment. [Section sync](lyric-synchronization.md#repair-one-section)
- Split a lyric cue at the playhead with Ctrl+Enter or the cue menu. Save manual cue flags with the project and re-sync discontiguous bounded parts without editing other cues. [Flagged sync](lyric-synchronization.md#sync-flagged-cues)
- Import and export the Studio lyrics JSON schema, Enhanced LRC word timestamps, and SRT line cues. Studio uses Karaoke Core for LRC, SRT, and the common timing types.
- Map external timed lyric JSON through explicit JSON Pointer paths and time units in the [CLI](json-lyric-import.md).
- Render an MP4 with mixed audio, karaoke highlighting, and optional still, GIF, or muted MP4 backgrounds. Animated backgrounds support looping; the preview and rendered action follow the song timeline.
- Compose an MP4 with a logo overlay, title cards, and optional opening and closing animations. Preview uses the export timeline. A long opening can delay song audio while preserving cue offsets and the full audio duration.
- Import and preview original CD+G graphics with local audio, render them to MP4, and author new CD+G graphics from timed cues. [CD+G workflow](cdg.md)
- Export a ZIP-based TPV kit containing relative-path project metadata, lyrics, audio stems, and optional backdrop media and original CD+G graphics.
- Reopen a TPV kit from **Open Project** or the CLI. Studio creates an editable project with its own adjacent media folder and preserves its cue and stem settings.
- Reopen the last 10 projects from **File → Open Recent**. History is saved in the local application profile and can be cleared from the menu.
- Preview and export adjacent video scenes with cuts, fades, slides, or cross dissolves. Title screens support inherited or custom backdrops, a color tint, and independently styled footer text. TPV kits carry the title media and footer font.
- Export 720p, 1080p, or 4K MP4s with selectable quality. Projects default to 4K UHD and High quality. Appearance presets can transfer resolution, quality, lyric offset, stem separation, lyric synchronization and lyric formatting independently. Apply a signed millisecond offset to rendered or exported lyrics. Lead-in cues are on by default for gaps of at least four seconds.
- Download verified model weights or reuse local Ultimate Vocal Remover models. Audio Separator ensembles can combine models and split the result into lead, backing, and instrumental tracks. [Model library](models.md)
- Save the project before separating stems. Continue editing lyrics while separation runs. Outputs go to the project’s stem folder, and the transport reports progress and time remaining when available. [Stem separation](audio-separation.md)
- Manage encrypted credentials for Dango AI, MVSEP, and GAUDIO. Review and approve each cloud stem-separation request. Custom entries store credentials for other services.
- Retain Preferences across launches and keep separate defaults for individual field resets. Assign keyboard shortcuts and open the JSON preferences and keybindings files from Studio.
- Open bundled documentation and keyboard-shortcut preferences from Help. Check for desktop updates from Help using Karaoke Core's signed release feed. Studio shows a startup notice when an automatic check finds a new version. Preferences can download and verify updates, prepare installation at normal quit, or turn off automatic checks. Studio finishes its project-recovery write before handing off a prepared installer. [Update behavior](releases.md#update-karastudio)
- Provide application search terms in Windows Start shortcut, macOS Spotlight, and Linux desktop launcher metadata. [Desktop search](releases.md#find-studio-in-desktop-search)
- Show the running version and bundled release notes in **Help → About** and **Help → What’s New**.
- Record a microphone take, audition the take, and save it as a labeled local WAV stem from the [desktop editor](voice-recording.md).
- Open and save editable Studio projects in one shared file format for the desktop editor and CLI.
- Keep local snapshots of unsaved desktop edits and pending lyric text. [Project recovery](project-recovery.md) restores these snapshots after reopening Studio.
- Operate projects, stems, model downloads, lyric download and timing, backdrop, preferences and exports from the [CLI](cli.md). Set title cards, animations, and lyric cue bars with project commands or apply exported appearance presets. Shift selected cue and word timings by a signed millisecond offset. Lyric downloads use the existing TPV ktools installation and report its version warnings.
- Format lyrics and separate stems without a project. Align supplied lyrics into a new project, a timed lyric file, or JSON on stdout. The Windows installer adds the bundled `karastudio-cli` executable to the appropriate PATH.
- Download one song from a yt-dlp-supported HTTP(S) URL to WAV. With one CLI command, take a URL or audio file and supplied lyrics, separate stems, align the lyrics or use their existing timestamps, and save an editable project and a rendered karaoke MP4. Cloud processing requires explicit approval.
- Build preview installers for Windows, Linux and macOS and publish them directly to the [Studio release server](releases.md).

### Not yet implemented

- Convert CD+G graphics into editable text cues. The source format stores colored pixels.
- A graphical JSON mapping editor, punch-in and overdub recording, and optional remote inference.
- Validate alignment on complete songs and physical microphone recording on supported platforms.
- Signed Windows packages, notarized macOS installers, and installation and upgrade checks on physical devices.
- Adopt the common timing types in Booth and move the remaining provider-neutral playback and rendering interfaces into Karaoke Core.

## Audio separation design

Studio runs the configured Audio Separator or Demucs executable, or an approved Dango AI, MVSEP, or GAUDIO cloud job. A local second pass can split lead and backing vocals. Studio checks pinned upstream checksums when downloading its recommended models. [Stem separation guide](audio-separation.md)

## Project and kit format

A TPV kit is a ZIP archive containing manifest.json, lyrics/lyrics.json, lyrics/lyrics.enhanced.lrc, lyrics/lyrics.srt, and a stems/ directory. Optional CD+G graphics, backdrop media, and the selected custom lyric font live under source/, background/, and fonts/. Paths in the manifest are relative to the kit. Kit schema version 1 is private to Studio until its format is reviewed and published.

## File-format support

| Format | Import | Export | Prototype behavior |
| --- | --- | --- | --- |
| TPV Studio JSON | Yes | Yes | Versioned Studio lyric/project schema |
| Enhanced LRC | Yes | Yes | Preserves imported word timestamps and exports edited word timings |
| SRT | Yes | Yes | Line-level cue times |
| CD+G | Yes | Yes | Graphics preview, MP4 rendering, original copy, and authoring from timed cues |

## Shared-code boundary

Studio uses Karaoke Core 0.1.3 for provider-neutral timing, LRC/SRT interchange, verified desktop updates, and shell completion scripts and installation. The Studio CLI retains its own command grammar and uses the shared shell protocol. Studio currently pins a copy of Booth's Web Audio player and canvas lyric renderer. Application shells, providers, project files, and packaging belong in the respective apps.

## AI lyric synchronization

The user supplies and edits lyric text first. The selected engine receives the song audio and the supplied lyrics for forced alignment. The app attaches word timestamps and keeps the prior timing whenever alignment fails or the returned words do not match the supplied text.

Choose an engine and supported language in Preferences. Studio and the CLI use separate private runtimes for WhisperX and Qwen. Vultr and AudioShake use encrypted credentials in the desktop app or environment variables in the CLI. The desktop app requests approval before uploading the selected audio and supplied lyrics. [AI Sync guide](lyric-synchronization.md)

The Windows smoke test ran the actual CPU model against a generated voice recording with a 1.5-second lead-in and placed all nine supplied words. Full-song timing quality across vocal styles and languages still needs review.
