# What’s New in KaraStudio

## 1.3.0

- Click a line in the full-height Cue Sheet to seek the preview, waveform and playback together. Type directly in either view. Replacing the same number of words keeps their timing. Changes in word count preserve timing anchors and flag the line for review.
- Collapse either side from the toolbar for more room. Multi-singer markers appear on the first entrance, a singer change or a return after the lyrics disappear.
- New projects default to 4K UHD and High quality. Projects remember resolution, quality and lyric offset. Transfer each setting separately in presets, alongside stem separation, lyric synchronization and formatting defaults.
- Windows notifications and Start search use the KaraStudio identity.

## 1.2.0

- The backdrop keeps playing after the last lyric. Whenever the closing title and animation fit, they finish with the music. This also works for projects with fixed timings.
- Choose **Auto** in **Appearance → Title Screens**, **Opening Animation** or **Closing Animation**. Titles default to 2–4 seconds and clips to 1–2× speed in Auto. A short opening and a long ending get different timings. Your previous fixed values stay available.
- The preview shows the calculated times and any extra time outside the music. If the shortest sequence cannot fit, KaraStudio keeps the full clips and the vocal lead-in. Auto settings travel with presets, projects and TPV kits.
- Fixed the Windows CLI check that could block an upgrade even after quitting the editor. If your older version still reports this error, use `karastudio-cli update download --output KaraStudio-Setup.exe` in a writable folder, quit the app, then open the verified installer.

## 1.1.0

- Drag a selection box over waveform lines and words to move or copy them together. Find a lyric with **Ctrl+F** or **Cmd+F** and jump to the match. Replace text with optional regular expressions and retain matching timings. Shift the whole song or selected cues by signed milliseconds.
- Singer marks and lead-ins now show the upcoming singer’s sung color. Lyrics appear earlier when space permits. The countdown ends at the first sung word, overlaps the lead-in and stays hidden on short openings.
- Add tempo, key, DJ code, track number and studio under **Song details**. Optionally show tempo and key on title cards. Add an MP4 opening track and an optional four-click count-in.
- Save the project and pending Appearance edits together with **Ctrl+S** or **Cmd+S**. A saved lyric draft remains separate from timed cues until you build them.
- Select multiple formats in **Export** to write them in order. See progress for each file. Damaged images are identified before video encoding.
- Open **View → Activity Log** for recent events. Choose export notifications in Preferences. The companion CLI adds batch export, lyric editing, song metadata, desktop launch, safe quit and log access.

## 1.0.0

- Edit word and syllable text from the Cue Sheet or waveform. Delete an individual word, cut or copy it, and paste it at the playhead. Drag words within or between lines.
- Insert a line from either cue context menu or use the plus between Cue Sheet rows. Drag a Cue Sheet line by its handle to give it a different timing slot. Word and line edits support Undo.
- Turn on **Compact View** to read and reorder lyrics without the timing fields.
- Download KaraStudio for Windows x64, Linux x64, or macOS on Apple silicon and Intel.

## 0.27.2

- Edit lyrics, title screens, and video styling in one Appearance inspector. Use the pinned brand palette, pick translucent colors, and save the layout, media links, fonts, and singer fills together.
- Give each singer separate upcoming and sung colors. The singer preview and exported MP4 mark the first line of each visible singer group.
- Assign one singer to several cues by dragging or using keyboard ranges. Dismiss timing flags in the fixed review panel, merge adjacent cues, or delete a selected waveform cue.
- Mute and adjust stems beside the waveform. Undo and redo cue and appearance edits, and restore mixer levels during playback.

## 0.27.1

- Save lyric and video presentation together in one appearance preset. It carries song progress and cue settings, brand colors, backdrops, title footer, logo, and animations. The song supplies its own title and subtitle.
- Choose which sections and fonts to transfer. Appearance presets link to media by default using home-relative or preset-relative paths. Turn on **Copy linked media beside the preset** to transfer the media with it.
- Apply the same preset to a review project with `karastudio-cli song create --appearance`. Use `presets export appearance --include-media` to copy its linked media during export.

## 0.27.0

- Export using Artist - Track Name by default in the editor and CLI.
- Upgrade an installed copy from `karastudio-cli update install` or `karastudio-cli upgrade`.
- Save integration credentials from the CLI or supply a private file or stdin for one command.
- Prepare an editable project with `song create --project-only`. Reuse existing stems and require the isolated lead for AI Sync.
- Resize a lyric line and its word and syllable timings with `lyrics resize`.

## 0.26.8

- Integrations use a key saved in Preferences first, then a valid credential file, then environment variables. See which source is in use and open its credential file from the integration card.
- Successfully verified integrations show a green check. Vultr verifies its key at the Serverless Inference health endpoint without uploading audio.

## 0.26.7

- Try the singing-trained local aligner for supplied English lyrics. It reports progress while it analyzes the song and flags uncertain cues for review.
- Keep edits made while saving a preset. Add a missing section to a partial preset from Appearance.
- Use the full video preview with its own playback controls. Text edits after a lyric split and audio loading each preserve their project undo boundaries.

## 0.26.6

- Edit lyric styles, title cards, animations, and cues in the Appearance workspace with live previews.
- Drag or resize lyric lines and individual words on the waveform. Use project Undo and Redo for editing, including AI Sync.
- Edit the song title and artist from the toolbar and see stem separation and AI Sync progress in the sidebar.
- Linux launchers and windows use the rounded Bouncing Ball icon.

## 0.26.5

- Vultr verification identifies which credential source was rejected. KaraStudio accepts a bare API key or Vultr's `subscription-uuid:api-key` format in Preferences and in the environment.

## 0.26.4

- The Apple silicon and Intel Mac installers are signed with Developer ID and notarized by Apple. Download the disk image, then drag KaraStudio to Applications.
- Apple silicon requires macOS 13 Ventura or later. This release also includes an Intel compatibility build for macOS 12 Monterey or later. Electron 43 support is scheduled to end January 5, 2027. [Electron schedule](https://releases.electronjs.org/schedule)
- Song URL imports now work when the destination is reached through a symbolic link or directory junction.

## 0.26.3

- Install the Intel Mac preview on macOS 12 Monterey or later. The Apple silicon preview is available for macOS 13 Ventura or later.

## 0.26.2

- KaraStudio is available as a native Apple silicon preview. This release brings the current project editor, AI Sync, presets, and bundled CLI to M-series Macs.

## 0.26.1

- Use `karastudio-cli song import --output` to import a recording into a new subfolder of an existing library directory. The command prints the WAV and project paths as text by default.

## 0.26.0

- Use one preset library from Lyric Appearance or Video Presentation. Save lyric and title-screen styles together, including footer text. Each song keeps its own title and subtitle text.
- Choose the sections and custom fonts to transfer when importing or exporting. All available options start selected. Existing single-section preset files still work.

## 0.25.1

- Name recordings downloaded from a URL `Artist - Song Title.wav` before production. Provider uploads keep the audio filename with its correct extension. The original WAV stays beside the editable project for your library.

## 0.25.0

- Import a supported recording URL from File, Audio Stems, or `karastudio-cli song import`. KaraStudio opens an editable project saved beside its source WAV.
- Use the yt-dlp build included with the installer. Set `KARASTUDIO_YT_DLP` or pass `--yt-dlp` to choose your own executable.
- Open the saved source project if lyric lookup or stem separation fails during `song create`.
- Studio detects supported provider credentials from the user profile and environment. See the exact names in CLI help or `man karastudio-cli` on Debian.

## 0.24.0

- Run `song create --package` to make a local MP4, paired CD+G/MP3 ZIP, Enhanced LRC, and title thumbnail. Pass `--branding` to reuse your visual settings and assets.
- Supply lyrics or let the CLI fetch and format them through ktools. KaraStudio saves the editable project before alignment, then flags cues that still need review.
- Review or edit the project and run `export package` to create a new review folder from the saved stems and timings.
- Fixed a video export stall in FFmpeg 9.1 when music starts after a period of silence.

## 0.23.0

- Use `karastudio-cli` in a new terminal. Existing launcher names still work.
- Print shell completion with `completion [shell]` or install it for your user with `completion install [shell]`. The scripts use Karaoke Core.
- Edit singers, cue splits, syllable timings, flags, and media links from the CLI. Re-sync marked sections with `lyrics align --flagged`.
- Manage desktop preferences, fonts, presets, shortcuts, and project recovery. Check provider credentials and download verified Studio updates from the CLI.

## 0.22.1

- Split a lyric cue at the playhead with Ctrl+Enter or the cue’s context menu. Timed words and syllables keep their existing timing.
- Mark cues while reviewing a song, then run **AI Sync Flagged Cues**. KaraStudio sends only the flagged lyrics and their bounded audio sections to the selected engine.

## 0.22.0

- Open new `.json.psj` projects from your file manager. Older projects still open, and pickers remember the last folder you used.
- Edit Lyric Appearance and Video Presentation beside the preview, with fixed Save and Cancel buttons. See the selected backdrop in its settings.
- Add lyric letter spacing, adjust the progress bar's opacity, and keep reusable brand palettes of up to 15 colors. The editor remembers the preset name.
- Use SVG logos and set positive or negative margins. Title cards and the song show the logo by default.
- Keep saved preferences, including the AI Sync engine, when KaraStudio restarts.

## 0.21.0

- Assign lyric cues to up to four singers. Each singer has a color and optional name, and everyone shares one lyric font.
- See each singer's cues on the waveform and in the singer preview. Overlapping cues let singers sing together. MP4 and authored CD+G exports preserve singer colors.

## 0.20.0

- Open projects moved between Windows, Linux, and macOS. KaraStudio reconnects files inside a matching Dropbox folder and restores cached fonts by exact file hash.
- Saved projects use relative paths for nearby and shared Dropbox files. Local-only custom fonts are saved in a project assets folder.
- Use Review Files to locate unavailable audio, fonts, and video assets. Previews can use an included font while the custom face is unavailable.

## 0.19.0

- Split a lyric word with a configurable marker, `|` by default, or suggest English syllables across a cue or song.
- Drag the boundary between timed syllables. New splits start evenly and AI Sync preserves manually adjusted proportions within the word.

## 0.18.0

- Jump to highlighted AI Sync cues that need review. Listen to each cue in context and re-sync it directly in the lyric editor.
- Slow down Time Lines and Time Words to 50–100% and capture the next timing with Shift+Space. Taps stay on the original song timeline.

## 0.17.0

- AI Sync prefers an isolated lead vocal and rechecks likely drift with local alignment. It keeps uncertain cues flagged for review.
- Sync selected lyrics, or sync from a cue or the playhead through the end. KaraStudio finds the audio boundaries automatically. Manual Range is still available.

## 0.16.0

- The CLI has contextual help, readable text output, and explicit JSON output for scripts. Use --version --json for version, commit, and build date.
- Generate completions for Bash, Zsh, Fish, and PowerShell. Inspect settings with settings explain and check the signed release feed with update status.

## 0.15.0

- Fetch and format lyrics by artist and title in the Lyrics workspace using your installed ktools. Review the new draft before building cues.
- Resync just the cues that have drifted. Choose a cue range and audio bounds in **Sync Section** or use the CLI. KaraStudio also flags suspicious word timings for review.

## 0.14.1

- Run the CLI as `tpv-karastudio`. Existing scripts can continue using `tpv-karaoke-studio`.

## 0.14.0

- Use `song create` to download one recording, separate stems, align supplied lyrics, and render karaoke video from a single CLI command.
- Configure title screens, transitions, lyric styling, and cue bars with `project presentation` and `project style`. Both commands can apply matching desktop-exported presets.
- Shift all lyrics or selected lines by a signed offset, and download verified separation models from the CLI.

## 0.13.1

- See exactly when to start singing. A moving cursor meets the first letter on cue in the preview and MP4 export. The opening lyric always gets a count-in, including songs that start right on the vocal.

## 0.13.0

- Fade or cross dissolve directly between title screens, songs, and animations. Closing scenes finish without flashing back to the song backdrop.
- Use a title backdrop and color tint, and add a footer with its own font. Title assets travel with TPV kits.
- Cue singers after lyric gaps with the default four-second lead-in marker. Export up to 4K UHD with a quality preset and a signed lyric offset.
- Open **Help → About The Proper Volume** to learn who makes KaraStudio and visit the website.

## 0.12.7

- MP4 lyrics and title cards use the selected font face and match the preview's text size more closely. Existing projects keep their font selection.

## 0.12.6

- Reopen your last 10 projects from **File → Open Recent**. The list is saved between launches.

## 0.12.5

- Find KaraStudio under its new name in the editor, Help menu, desktop launchers, and downloads. Existing projects, preferences, and the `tpv-karaoke-studio` command continue to work.

## 0.12.4

- Refine the Signature Band splash and its accessible open-source license explanation.

## 0.12.3

- Refresh the Studio splash with KaraStudio branding, the selected Signature Band design, and a licensing tooltip.

## 0.12.2

- Start Studio with a Day or Night splash that follows the app’s appearance and links to The Proper Volume.
- Show the Studio name and version separately in Windows Installed apps and preserve existing shortcuts when upgrading in place.

## 0.12.1

- Export CD+G with clearer, bolder lyrics, safer margins for wide lines, and a magenta highlight sweep that keeps the letters intact.
- Draw incoming rows more evenly while the current lyric is being highlighted.

## 0.12.0

- Shift word and line timings for one cue, a selection, or the whole song.
- Save lyric appearance and title screen defaults, and transfer named presets between computers.
- Add a logo, title screens, and opening or closing MP4 or WebM animations. Preview the full sequence before exporting.
- Save separated stems beside the project and keep working on lyrics while separation runs.
- Check the app version in **Help → About**.

## 0.11.8

- Qwen3 bounds timestamp predictions to the selected audio.
- WhisperX can sync lyrics when its optional sentence tokenizer is missing or blocked.
- AI Sync errors show the failure without model-loading progress.

## 0.11.7

- Help includes bundled documentation, keyboard shortcuts, and a manual update check.
- Studio announces available updates when it opens.
- Desktop packages carry additional app search terms.
