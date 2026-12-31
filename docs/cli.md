# KaraStudio CLI

The KaraStudio CLI creates and edits projects, downloads source audio and lyrics, aligns supplied lyrics, separates stems, and renders karaoke videos. You can configure title screens, lyric appearance, and cue bars in the CLI.

### Projects, editing and desktop controls

    karastudio-cli project metadata --project "Song.json.psj" --bpm 112 --key "F# minor" --dj-code TPV --track-number 007 --studio "The Proper Volume"
    karastudio-cli project presentation --project "Song.json.psj" --set titleCard.showTempoKey=true
    karastudio-cli app open --project "Song.json.psj"
    karastudio-cli app logs --limit 20
    karastudio-cli app logs --window
    karastudio-cli app quit

The same five metadata flags work with `project init`, `song import` and `song create`. MP4, MP3 in MP3+G, project kits, lyrics JSON and Enhanced LRC carry these details. The LRC headers are `[bpm:]`, `[key:]`, `[dj-code:]`, `[track:]` and `[studio:]`. SRT and standalone CD+G lack equivalent tag fields. Only tempo and key can appear on the title card. For timing, see [find, regex replace, group moves, copies and signed shifts](lyric-editing.md).

Omit `--project` to launch the editor alone. Use `--profile` to target a specific desktop profile. The log window and quit command require a responding desktop instance. Quit returns 75 while busy or unsaved, 69 if unavailable, or an accepted shutdown request. It never forces a close.

Add `--notify` to an export or `song create` to request a desktop notification. Use `karastudio-cli settings set notifications errors` for CLI jobs and `karastudio-cli settings desktop notifications errors` for the desktop. Supported modes are `all` (default), `errors`, and `off`. The operating system may suppress alerts. The activity log keeps operation labels, times and outcomes without project contents.

On Windows, use the packaged app to test desktop notifications. Running from source still logs exports but skips native alerts to keep Electron from registering a second Start menu shortcut under KaraStudio’s name.

### Run the CLI

After running the Windows setup EXE, open a new terminal and run `karastudio-cli --help`. The installer adds the command to the matching user or system PATH. The Debian package installs the command under `/usr/bin`. Both launchers use the runtime included with KaraStudio. For the Windows portable ZIP, run `cli\karastudio-cli.exe` from the extracted folder.

On macOS, use the runtime in the installed app for access to the system keychain and updater.

    ELECTRON_RUN_AS_NODE=1 /Applications/KaraStudio.app/Contents/MacOS/KaraStudio /Applications/KaraStudio.app/Contents/Resources/studio-cli.cjs --help

Existing scripts can continue using `tpv-karastudio` and `tpv-karaoke-studio`. All launchers use the same CLI settings and project files. Source installs also recognize `tpv-studio`.

From a source checkout with Node.js 24 or newer, run `npm run build` once, then use `npm run cli --` or `node dist-electron/cli.cjs`. Use `npm link` after building to register the command through npm. Desktop packages also include `studio-cli.cjs` in their application resources folder for use with Node.js 24 or newer. Add `--help` to any command to view its arguments.

## Create a karaoke video in one command

Give `song create` a song URL or local audio file and the exact artist and title. Use a new output directory. With `--lyrics`, KaraStudio uses your file. Without it, the CLI uses the installed ktools to fetch and format plain lyrics and saves the source files and lookup report in `lyric-sources/`.

    karastudio-cli song create --url "https://www.youtube.com/watch?v=VIDEO_ID" --lyrics "Song.txt" --artist "Artist Name" --title "Song Title" --output-dir "./Song-karaoke" --adapter demucs --model htdemucs --model-options "two-stems=vocals"

- The result includes `song.json.psj`, `Artist - Song Title.mp4`, and the separated audio under `stems/`. URL jobs also keep the original audio as `Artist - Song Title.wav`. KaraStudio saves the editable project as soon as the audio is ready, then saves again after separation and alignment. You can open the latest checkpoint and continue after a failed step.
- AI Sync uses the separated lead vocal when available and uses the original recording when there is no lead stem. Use `--align-source original` to align the original audio deliberately. Select an engine and language with `--engine` and `--language`.
- Use `--timing keep` with LRC, Enhanced LRC, SRT, or KaraStudio lyrics JSON to use the file's existing timestamps. Supply the lyrics for the same recording and version.
- The mix plays the instrumental and any backing vocals. The project retains the other stems with their gains set to zero. Set backing gain from 0 to 1 with `--backing-volume`. Use `stems edit` to adjust the saved mix for another export.
- Add a shared preset with `--appearance "Stage.json"`, separate settings with `--style "style.json"` or `--presentation "presentation.json"`, or a local `--backdrop "Stage Loop.mp4"`. Use `--resolution`, `--quality`, and `--lyric-offset-ms` for the video export.
- Use `--lyrics-source`, `--album`, or `--lyrics-duration` to help ktools choose the recording. After local AI Sync checks for drift, remaining uncertain cues stay flagged in the project. Use `lyrics flags` to list them and `lyrics align --flagged` to retry them. Review the complete song before sharing it.

The workflow uses FFmpeg and the selected separation tool. Set `--ffmpeg <executable>`, `--executable <separator>`, or `--yt-dlp <executable>` for tools outside PATH. Local AI Sync sets up its managed runtime as needed. For cloud separation or alignment, configure [provider credentials](#provider-credentials) and pass `--approve-cloud`. That flag approves each selected provider's upload and potential charges for the run.

### Prepare a project for review

Use `--project-only` to save `Artist - Song Title.json.psj` with the selected appearance, stems, and cues. `--require-lead` stops the alignment if no isolated lead stem is available. The JSON result reports the project path, the aligned audio, and any cue numbers that need review.

    karastudio-cli song create --url "https://www.youtube.com/watch?v=VIDEO_ID" --artist "Artist" --title "Song Title" --lyrics "Formatted Lyrics.txt" --appearance "Blue Stage.tpv-preset.json" --adapter dango --model 31 --engine vultr --require-lead --approve-cloud --project-only --output-dir "Song Review" --json

For a workflow that already downloaded and separated the original, supply those files. This command uses the supplied instrumental and lead directly. Add `--backing-vocal` when the separator produced a separate backing track.

    karastudio-cli song create --audio "Artist - Song Title.wav" --instrumental "Accompaniment.flac" --lead-vocal "Lead Vocals.flac" --artist "Artist" --title "Song Title" --lyrics "Formatted Lyrics.txt" --appearance "Blue Stage.tpv-preset.json" --engine vultr --require-lead --approve-cloud --project-only --output-dir "Song Review" --json

Open the saved project to listen and correct timing. Use the desktop Export step or `export video --project "Song Review/Artist - Song Title.json.psj" --output "Artist - Song Title.mp4"` when it is ready.

Video, lyric, CD+G, and kit exports use `Artist - Track Name` beside the project when `--output` is omitted. An existing file requires a different path or explicit `--force`.

### Produce a branded review package

Use `--appearance` by itself when the exported preset has the layout, fonts, cues, backdrop, title screen, logo, and animations you want. The preset points to its media relative to your home folder or the preset file. Include custom fonts when exporting it. For a set of recurring overrides, create a branding JSON file with paths relative to the branding file. Its optional presentation and style files override settings from the shared preset, and its optional backdrop overrides the preset's backdrop. Explicit `--appearance`, `--style`, `--presentation`, and `--backdrop` flags override the corresponding branding paths for one run. `--no-loop` turns off looping for the chosen backdrop.

```json
{
  "appearance": "tpv-stage.json",
  "presentation": "tpv-presentation.json",
  "backdrop": "assets/Stage Loop.mp4",
  "backgroundLoop": true
}
```

    karastudio-cli song create --url "https://www.youtube.com/watch?v=VIDEO_ID" --artist "Artist Name" --title "Song Title" --branding "TPV.json" --package --output-dir "Song-karaoke"

The `review/` directory contains `karaoke.mp4`, `karaoke.cdg.zip` with a matching `.cdg` and `.mp3`, `karaoke.enhanced.lrc`, a 1280×720 `thumbnail.jpg` from the settled title scene, and `review.json`. The video and MP3 use the project mix, including any audible backing-vocal stems. The paired audio and LRC follow the song clock. Title or animation offsets apply to the MP4 presentation, and the manifest reports when its song audio starts. Enhanced LRC includes word timestamps when the project has them.

Open `song.json.psj` to review or adjust the mix and timing. Listen for missed or doubled backing vocals and check the flagged cues in context. Export the revised project into a fresh folder without rerunning acquisition, stem separation, or AI Sync.

    karastudio-cli export package --project "Song-karaoke/song.json.psj" --output-dir "Song-karaoke/review-v2"

The manifest marks each successful export as `needs-review`. Review and upload are separate actions.

### Import a song from a URL

Use a link to one HTTP(S) recording supported by yt-dlp. Quote links that contain shell characters such as `&`.

    karastudio-cli song import --url "https://example.com/recording.mp4" --output "Music Library"

Use `--output` with an existing directory such as an artist's folder. KaraStudio creates a separate song folder inside it. To name the new folder yourself, use `--output-dir "Song Project"`. KaraStudio writes `Artist - Song Title.wav` and `song.json.psj` together. The project holds the original recording as a playable audio stem. Use `--artist` and `--title` to override the recording metadata. If only the title is available, KaraStudio uses `Song Title.wav`. The command prints the saved paths as text by default. Use `karastudio-cli project open --project` with the reported project path to open it.

Installed builds include yt-dlp and use the app's Node runtime for website challenges. For a different build, use `--yt-dlp <executable>` or set `KARASTUDIO_YT_DLP`. Source checkouts can also use `yt-dlp` on PATH. FFmpeg is used to prepare the WAV. Put it on PATH or select it with `--ffmpeg <executable>` or the `ffmpegPath` setting. [yt-dlp's JavaScript runtime guide](https://github.com/yt-dlp/yt-dlp/wiki/EJS)

### Download audio without creating a project

`audio download`, `audio process`, and `song create` use a direct recording when given one. A playlist-only URL uses its first item. `song import` asks for a single recording URL.

    karastudio-cli audio download --url "https://example.com/song.mp4" --output "Song.wav"
    karastudio-cli audio process --url "https://example.com/song.mp4" --output "./stems" --adapter demucs --model htdemucs

`audio download` saves a WAV at the filename you provide. `audio process --url` uses a temporary download named from the song details and saves the separated stems. Use `--artist` or `--title` to supply those details for a URL. Use `--audio <file>` with `audio process` or `song create` to start from a local recording.

## Work without a project

    karastudio-cli lyrics format --lyrics "Perfect.raw.txt" --output "Perfect.txt"
    karastudio-cli audio models --adapter demucs
    karastudio-cli audio process --adapter demucs --model htdemucs --model-options "two-stems=vocals,shifts=0" --audio "Perfect.wav" --output "./stems"
    karastudio-cli lyrics align --audio "Perfect.wav" --lyrics "Perfect.txt" --project "Perfect.json.psj"

Formatting preserves lyric words and stanza breaks while wrapping lines. The defaults are 10 minimum, 19 target, and 26 maximum characters per line. Change them with `--min-length`, `--target-length`, and `--max-length`. The formatter keeps an indivisible word intact even when it exceeds the maximum. It reads TXT, LRC, Enhanced LRC, SRT, KaraStudio lyric JSON, and JSON lyric search results. Use `--candidate 2` to pick the second usable version from a search result with multiple versions. Timed inputs produce a separate plain-text file so the original timing stays available. Plain-text files support using the same input and output filename.

Audio processing creates a unique output subfolder. Use `audio models` to see available models and supported options for the chosen separator.

With `--lyrics`, alignment can create the named project after it succeeds. For a timed lyric file, use `--output timed.lrc`, `timed.srt`, or `timed.json`. Omit both destinations and add `--json` for timed JSON on stdout. With an existing project, alignment updates the cue timings and checks for concurrent edits.

## Projects

Project commands use `studio.json.psj` in the current directory unless you supply `--project <file>`. If the directory has only the older `studio.tpv.json`, KaraStudio uses that file. The file contains track metadata, cue and word timings, media paths, per-stem gain and roles, and visual settings. Select **Open Project** in KaraStudio to edit it visually. You can also run `karastudio-cli project open --project <file>` to launch the editor. If KaraStudio is installed separately, pass `--app <desktop-executable>`.

Projects store nearby and same-Dropbox media as relative references. KaraStudio saves custom fonts from other locations in a sibling project assets folder. Use a TPV kit to package the stems, lyrics, and referenced assets for transfer. Desktop saves and CLI edits check whether someone else changed the project since it was read. If a save reports a newer revision, reopen the project or use **Save As** to keep a separate copy.

KaraStudio lyric JSON carries the singer roster and assignments through `lyrics import`, `export lyrics json`, and `song create`. MP4 and authored CD+G exports use the singers' saved colors.

    karastudio-cli project init --title "Song Title" --artist "Artist Name"
    karastudio-cli stems add "Original Song.mp3" --role lead
    karastudio-cli project backdrop "Cover.png"
    karastudio-cli project backdrop "Stage Loop.mp4" --no-loop
    karastudio-cli lyrics import "Lyrics.txt"
    karastudio-cli lyrics align
    karastudio-cli lyrics line 1 --start 00:05.250 --end 9
    karastudio-cli lyrics word 1 2 --start 6.1 --end 6.6
    karastudio-cli lyrics shift 2 3 --offset-ms=-250
    karastudio-cli lyrics resize 4 --end 18.5
    karastudio-cli export lyrics lrc --output "Song.enhanced.lrc"
    karastudio-cli export lyrics cdg --output "Song.cdg"
    karastudio-cli export video --output "Song.mp4"
    karastudio-cli export video --output "Song UHD.mp4" --resolution 4k --quality high --lyric-offset-ms=-250
    karastudio-cli export kit --output "Song.tpvkit"
    karastudio-cli export batch --project "Song.json.psj" --formats cdg,mp4,tpvkit --output-dir "Finished"

For `export batch`, choose any combination of `mp4`, `cdg`, `mp3g` (a ZIP pairing MP3 and CD+G), `original-cdg`, `tpvkit`, `lrc`, `json`, and `srt`. KaraStudio renders one at a time in the requested order using the same project snapshot. Use `--lyric-offset-ms` for rendered or timed lyric outputs. Kits and original graphics keep the project timestamps. Video resolution and quality apply to MP4.

KaraStudio checks all output names before starting. Existing exports require `--force`. If a render fails, the remaining formats still run, the command reports the failed formats and exits with an error, and completed files stay in the output folder. You can retry just the failed formats. Interactive text mode reports progress on stderr. Use `--quiet` to suppress progress or `--json` for machine-readable output paths.

Reopen a portable kit into a new editable project. KaraStudio extracts its media into a sibling folder and references those copies in the new project.

    karastudio-cli project import-kit "Song.tpvkit" --project "Restored Song.json.psj"

Use `project files` to check the project's audio and presentation references. `project relink` takes an asset label from that listing and a replacement file. `project copy` saves a separate editable project that refers to the same media.

    karastudio-cli project files
    karastudio-cli project relink stem:1 "Lead Vocal.wav"
    karastudio-cli project copy --output "Alternate.json.psj"

Video export uses the project's saved presentation settings. Resolution defaults to `1080p` and quality defaults to `standard`. Use `--lyric-offset-ms` with `export video` or `export lyrics` for a one-off timing adjustment. A TPV kit includes the logo, animations, custom title backdrop, and title footer font alongside the stems and other project media.

Stem and line selectors accept IDs or one-based indexes. Word selectors use one-based indexes within a line. Numeric times are in seconds and manual cue inputs also accept `mm:ss.mmm`. FFmpeg measures imported audio unless you give `--duration`. Stem separation can optionally add its results to the project with `--add`. See the [lyric alignment guide](lyric-synchronization.md) and [stem separation guide](audio-separation.md) for their local runtime requirements.

`lyrics shift` saves an offset to the selected lines and their word timings. Pass line IDs or indexes, or omit the selectors to shift the whole song. Negative milliseconds move the lyrics earlier. The result reports the actual applied offset, which may be limited by the song boundaries.

`lyrics resize <line> --start <time>` or `--end <time>` scales the cue's words, syllables, and unfinished word timings along with the cue, just like resizing a block on the waveform. Use both flags to set both edges. The resize respects the song duration when it is known.

In CLI plain-text lyrics and `lyrics line --text`, use `per/fect` to create two independently timed parts of `perfect`. Use `\/` for a visible slash. `lyrics word` addresses each timed part by its one-based index. The desktop editor uses its **Syllable Split Marker** preference, which defaults to `|`.

    karastudio-cli lyrics split 4 --at 00:15.250
    karastudio-cli lyrics merge 4 next
    karastudio-cli lyrics delete 8
    karastudio-cli lyrics split-words 5
    karastudio-cli lyrics suggest-syllables all --language en
    karastudio-cli lyrics boundary 5 2 --at 17.5
    karastudio-cli lyrics time line --marks "Starts.json" --end 00:30
    karastudio-cli singers count 2
    karastudio-cli singers edit 2 --name Harmony --color "#fe9090" --upcoming-color "#ffd1d180"
    karastudio-cli singers assign 2 6 8

Use `lyrics merge <line> previous` or `lyrics merge <line> next` to combine adjacent cues. The earlier cue keeps its singer, and authored word timings carry over. `lyrics delete` removes the selected cue and its timing or review data.

`lyrics time` applies recorded starts from a JSON array such as `[4.2, 6.7, 9.1]`. Choose `line` or `word` and use `--from` to start from an existing position. `lyrics boundary` adjusts the boundary after the given syllable fragment. Use `lyrics remove-cdg` to detach graphics while keeping audio and editable lyrics.

Import a CD+G source with `lyrics import <file.cdg>`. Add its matching audio with `stems add` and use `export video` to render the graphics with audio. With editable lyric cues, `export lyrics cdg` draws a new graphics track. Add `--original` to copy the attached source byte for byte. The [CD+G guide](cdg.md) describes supported exports and playback.

To import a timed lyric JSON file from another application, supply a [field mapping](json-lyric-import.md) with `lyrics import <file.json> --mapping <mapping.json>`. KaraStudio lyrics JSON exports can be imported directly.

## Edit titles, appearance, and cue bars

Run `project style` or `project presentation` by itself to see the effective settings and their field names. Add one or more `--set "field=value"` arguments to save edits. The renderer uses those values when exporting from the CLI or from the editor.

    karastudio-cli project presentation --set "openingAudio.path=Intro.wav" --set openingAudio.overlapSong=false --set openingAudio.fourClicks=true
    karastudio-cli project presentation --set "titleCard.enabled=true" --set "titleCard.placement=opening" --set "titleCard.duration=4" --set "titleCard.exit=cross-dissolve"
    karastudio-cli project presentation --project "Song.json.psj" --set titleCard.autoDuration=true --set openingAnimation.autoSpeed=true --set closingAnimation.autoSpeed=true
    karastudio-cli project style --set "countdownBar.enabled=true" --set "countdownBar.minimumBreak=6" --set "progressBar.enabled=true" --set "leadInCue.minimumGap=4"

Auto fits the opening before the first visible lyric and the closing after the last visible lyric. Set `titleCard.minDuration` and `titleCard.maxDuration` in seconds (defaults 2 and 4). On each animation set `minSpeed` and `maxSpeed` (defaults 1 and 2). For example, `--set closingAnimation.maxSpeed=1.75` caps the closing clip at 1.75×. The song tempo stays unchanged. Set each Auto flag to `false` to restore its fixed value. These options also work in a presentation JSON file and in an appearance preset.

Opening audio plays once from the first frame of the MP4. Set `openingAudio.overlapSong=false` to stop it when the song starts or `openingAudio.path=null` to remove it. Use `project relink opening-audio "Intro.wav"` to replace a missing file. With editable lyrics, `openingAudio.fourClicks=true` adds four beats at the project tempo (120 BPM if unset) before the first word in MP4 and MP3+G. This is off by default. Both outputs add room for the count-in when necessary. Standalone lyrics and graphics keep their original song clock.

`project presentation` groups the title card, logo, opening audio, and opening and closing animations. Use fields such as `titleCard.backgroundPath`, `titleCard.footer`, and `logo.path` to add media or text. Lyric, singer, and title colors accept `#RRGGBB` or `#RRGGBBAA`. Use `auto` to reset a singer’s highlight or upcoming color to its computed default. `--ffmpeg <executable>` selects the tool used to measure added animation media.

`project style` controls the lyric font, colors, rows, and cues. Both bars have `x`, `y`, `width`, and `height` as percentages of the video frame, plus fill, track, and border colors. The progress bar tracks the song. The countdown fills behind the lyrics and lead-in until the first sung word. An opening shorter than `countdownBar.minimumBreak` after the title and animation skips the countdown. `leadInCue.minimumGap` sets the minimum break for the moving cursor. Use `leadInCue.enabled=false` to turn off repeats while keeping the opening count-in.

Use `--file` with either command to apply a partial JSON object, or use a lyric or title preset exported from the corresponding KaraStudio appearance panel. For example, save the following as `presentation.json`.

```json
{
  "titleCard": {
    "enabled": true,
    "placement": "opening",
    "duration": 4,
    "backgroundColor": "#00000066",
    "footer": "Live karaoke"
  },
  "logo": { "path": "./logo.png", "corner": "bottom-right" }
}
```

    karastudio-cli project presentation --file "presentation.json"
    karastudio-cli project style --file "lyrics-appearance.json" --set "linesPerScreen=4"

Relative asset paths in a partial JSON file are relative to that file. Paths supplied with `--set` are relative to the current directory. Direct assignments take precedence over file values. Export a desktop preset with **Include Font** to carry its custom font into a new CLI profile.

## Set up lyric sync

The desktop app and CLI share the managed local runtimes. `lyrics align` uses the saved `alignmentEngine` setting by default. Pass `--engine` to override it for one run. Local setup starts on demand, or set it up in advance:

    karastudio-cli lyrics setup
    karastudio-cli lyrics setup --status
    karastudio-cli lyrics setup --engine qwen
    karastudio-cli lyrics setup --engine singing-ctc
    karastudio-cli lyrics languages
    karastudio-cli lyrics languages --engine qwen

Use `--engine singing-ctc --language en` to try the singing-trained local aligner. The first sync downloads the verified 587 MB model. The engine aligns supplied English lyrics offline after that download.

For cloud synchronization, configure [Vultr or AudioShake credentials](#provider-credentials). `--approve-cloud` authorizes the CLI to upload the selected audio and lyrics and incur processing charges.

    karastudio-cli lyrics align --engine vultr --approve-cloud --project "Perfect.json.psj"
    karastudio-cli lyrics align --engine audioshake --approve-cloud --audio "Perfect.wav" --lyrics "Perfect.txt" --output "Perfect.enhanced.lrc"

Use `--language en` to select a language for one run. AudioShake detects it automatically. WhisperX downloads its acoustic model the first time you use a language. Qwen downloads one model for its supported languages. Pass `--python <executable>` to use a compatible external environment for a local engine. Managed CPU runtimes support Windows x64, Linux x64, and Apple silicon Mac.

For an existing project, KaraStudio prefers an available isolated lead-vocal stem. It also checks the project's stems folder for a matching lead before using the original recording. Use `--audio` to choose the recording explicitly. With a local engine, whole-song alignment also checks for drift and tries to repair suspicious timing after lyric gaps. Review any cue numbers it reports.

Repair a contiguous cue range using one-based cue numbers. KaraStudio locates the section from the existing lyric timings and preserves cues outside the selection. Use `--from-cue` or omit `--last-cue` to begin at a cue and continue through the end.

    karastudio-cli lyrics align --project "Song.json.psj" --first-cue 12 --last-cue 17
    karastudio-cli lyrics align --project "Song.json.psj" --from-cue 12

If you know the exact audio bounds, give both times in seconds along with the first and last cue. A cloud engine makes one request for a selected range and asks for audio bounds if it cannot infer a section.

    karastudio-cli lyrics align --project "Song.json.psj" --first-cue 12 --last-cue 17 --audio-start 48.5 --audio-end 65

Flag individual cues and align them in batches. This uses the same bounded clips as the editor. Unmarked timings stay intact, and a failed or uncertain cue remains flagged. Use `lyrics flags` to list saved flags, `lyrics flag 12 --clear` to dismiss one, or `lyrics flag all --clear` to dismiss them all.

    karastudio-cli lyrics flag 12 17
    karastudio-cli lyrics flags
    karastudio-cli lyrics align --flagged

## List separation models and use cloud separation

    karastudio-cli models list
    karastudio-cli models download "UVR-MDX-NET-Inst_HQ_3.onnx"
    karastudio-cli stems models --adapter audio-separator
    karastudio-cli stems models --adapter dango
    karastudio-cli stems separate "Original Song.wav" --adapter dango --output-dir "./stems" --approve-cloud
    karastudio-cli audio models --adapter mvsep
    karastudio-cli audio process --adapter mvsep --model 49 --audio "Original Song.wav" --output "./stems" --approve-cloud
    karastudio-cli audio models --adapter gaudio
    karastudio-cli audio process --adapter gaudio --audio "Original Song.wav" --output "./stems" --approve-cloud

`models list` shows downloadable models, cache status, and detected Ultimate Vocal Remover weights. `models download` takes a catalog ID and verifies the model files before saving them. `audio models --adapter <name>` and `stems models --adapter <name>` show the selected backend's available models and options.

Configure the selected [provider credentials](#provider-credentials). `--approve-cloud` authorizes uploading the named file and any provider charges for that job.

## Download lyrics with ktools

By default KaraStudio checks `~/Dropbox/Audio/Karaoke/Tools/ktools` and, on macOS, `~/Library/CloudStorage/Dropbox/Audio/Karaoke/Tools/ktools`. Set `TPV_KTOOLS_HOME` or pass `--ktools-home <directory>` for another location. Set `TPV_KTOOLS_PYTHON` or `--python <executable>` if the tool uses a separate Python environment. LRCLIB can run without a key. The optional Genius source uses the [provider credentials](#provider-credentials) below.

Download using explicit song details or the current project's artist, title and duration.

    karastudio-cli lyrics download --artist "Artist Name" --title "Song Title" --source lrclib --output-dir "./lyrics"
    karastudio-cli lyrics download --project "./studio.json.psj" --source lrclib --import --use plain

Supply `--album` or `--duration` to help distinguish versions. ktools chooses the best candidate and returns the generated file paths, its manifest, and any version warnings. Downloads use your selected ktools provider and send song lookup metadata. Review warnings before using provider timestamps. Automatic import prefers verified synchronized lyrics when available and otherwise uses plain text. Choose `--use synced` to use provider timing explicitly. Choose `--use plain` to align the supplied text to your own recording. An import replaces the project's current cues.

## Output and automation

Run `karastudio-cli --help` for command groups, `karastudio-cli lyrics --help` for the group, and `karastudio-cli lyrics align --help` for usage and examples.

Results go to stdout as readable text by default. Existing scripts that parse JSON should add `--json` (equivalent to `--format json` or `-F json`). When a command documents `--output` as a destination, pass a path. Commands that use `--output` as a format alias describe it in their help.

    karastudio-cli --version --json
    karastudio-cli project info --project "Song.json.psj" -F json
    karastudio-cli export video --output "Karaoke.mp4" --json

Errors and progress go to stderr. JSON mode emits a compact error object on stderr, and automation can use `-q`/`--quiet` to suppress progress or `--verbose`/`--debug` to trace command execution. Output is plain text or JSON and works with `--no-color` and `NO_COLOR`. Redirected runs do not prompt or emit interactive progress. Use `--force` where documented to allow replacing an existing file.

| Exit | Meaning |
| --- | --- |
| 0 | Success |
| 1 | The operation failed |
| 2 | Invalid command or options |
| 66 | An input file is missing |
| 69 | A required service is unavailable |
| 73 | An output file could not be created |
| 75 | A temporary connection failure occurred |
| 77 | Permission was denied |
| 78 | Configuration or update verification failed |
| 130 | Song import canceled with Ctrl+C |

## Settings

CLI settings resolve in this order from highest to lowest priority.

1. Command flags, such as `--engine qwen`.
2. Environment variables, such as `KARASTUDIO_ALIGNMENT_ENGINE=whisperx`.
3. `.karastudiorc.json` beside the selected project or in the working directory. Use `--project-config` for another location.
4. The CLI user profile in Windows AppData, macOS Application Support, or the Linux XDG config directory. Use `--settings` or `KARASTUDIO_SETTINGS` to choose a different profile.
5. KaraStudio defaults.

Project configuration supports `separatorAdapter`, `alignmentEngine`, `alignmentLanguage`, and `lyricFormat`. Tool paths and secrets belong in their existing user or environment configuration. The CLI profile is independent of desktop preferences.

    karastudio-cli settings show
    karastudio-cli settings get alignmentLanguage
    karastudio-cli settings set alignmentLanguage en
    karastudio-cli settings explain syllableMarker
    karastudio-cli settings explain alignmentEngine
    karastudio-cli settings toggle updateMode

Set and toggle update only the CLI profile. `explain` reports the effective value, its source, and available override names. Use `settings desktop` to view or change the desktop profile. Restart an open editor to load those changes.

## Upgrade KaraStudio

Save your project, let exports and other bundled commands finish, and quit KaraStudio. Run the CLI bundled with the application.

    karastudio-cli update status
    karastudio-cli update install
    karastudio-cli upgrade

### Upgrade the installed desktop

Close the editor first. Run `karastudio-cli upgrade` or `karastudio-cli update install` with the bundled CLI. It checks the signed feed first. If an update is available on Windows, type **y** or **n** at each question, or press **Enter** to keep the displayed value. The folder prompt also accepts a new absolute path. Changing scope suggests the corresponding default folder. With no interactive terminal or in JSON mode, omitted choices keep their current values.

Choose at most one preset to skip questions. Individual switches override the preset.

- `--no-changes` keeps scope, folder and settings.
- `--use-defaults` uses the all-users Program Files location and initial Setup choices.
- `--yes-to-all` checks every box, including launch after setup.
- `--no-to-all` clears every box. Both all-checkbox presets keep the current scope and folder.

Use `--global` for all users or `--local` for this user. Use `--location` (alias `--destination`) for an empty folder or the existing installation. Setup choices include `--add-cli` / `--no-add-cli` for PATH, and `--launch` / `--no-launch` to control startup.

```powershell
karastudio-cli upgrade --no-changes
karastudio-cli upgrade --use-defaults --local --location "D:\Apps\KaraStudio" --no-launch
```

Approve Windows elevation when requested. The CLI reports the Setup process ID once Windows starts it. Setup completes after the CLI exits. A successful install removes its verified installer from `%TEMP%\karastudio-upgrade-*`. A failed install may retain the file for diagnosis. Check `karastudio-cli --version` after Setup finishes. If an older CLI reports a handoff and nothing opens, run the current Windows installer manually once.

On macOS, drag KaraStudio from the opened disk image to Applications. An eligible AppImage updates in place. Debian can prompt for package manager approval.

Portable Windows and other manually managed copies can use `update download --output <file>` to get a verified installer. Use the original package manager to update a separately installed CLI.

If an older Windows CLI reports “Could not confirm that KaraStudio is closed” even after you quit, download the verified Setup file from a writable folder in PowerShell.

    karastudio-cli update download --output KaraStudio-Setup.exe

Wait for the download to finish. Save your work, quit KaraStudio and let any other Studio commands finish before opening `KaraStudio-Setup.exe`. After Setup finishes, run `karastudio-cli --version` to confirm the installed version.

## Desktop profile commands

These commands use the desktop profile unless you specify `--profile <folder>` or set `KARASTUDIO_PROFILE`. See [provider credentials](#provider-credentials) for the locations used by cloud commands. Live microphone recording and interactive playback take place in the editor. Import an existing recording with `stems add`, or use a video export to review a project outside the editor.

    karastudio-cli settings desktop alignmentEngine qwen
    karastudio-cli fonts import "Vocal.ttf"
    karastudio-cli presets save palette Brand --file "Palette.json"
    karastudio-cli shortcuts set split-line Control+Enter
    karastudio-cli recent list
    karastudio-cli recovery list
    karastudio-cli integrations list
    karastudio-cli integrations verify vultr

Use `recovery restore <id> --output <project-file>` to make an editable copy. A pending lyric draft is saved beside the recovered project as a separate text file. Use **Reload Shortcuts** in an open editor to pick up CLI shortcut edits.

### Share lyric and title-screen appearance

    karastudio-cli presets save appearance "Blue Stage" --project "Song.json.psj"
    karastudio-cli presets apply appearance "Blue Stage" --project "Another Song.json.psj"
    karastudio-cli presets default appearance --preset "Blue Stage"
    karastudio-cli presets export appearance "Blue Stage" --output "Blue Stage.json"
    karastudio-cli presets inspect "Blue Stage.json"
    karastudio-cli presets import appearance "Blue Stage.json" --sections title

The shared appearance preset can include lyric styling (song progress, lead-in and countdown included), backdrop and loop setting, title-screen styling with footer text, overlay logo, opening and closing animations, and brand colors. A song's custom title and subtitle stay with its project. Import and export include every available section and custom font by default. Use `--sections` with a comma-separated list of `lyrics`, `title`, `backdrop`, `logo`, `openingAnimation`, `closingAnimation`, `openingAudio`, and `palette`. Use `--fonts` with `lyrics`, `title`, or `lyrics,title` to choose which custom fonts to include. On export, an omitted font is saved as a reference without its file. On import, an omitted font uses a fallback. `--no-font` omits all custom font files.

By default, presets use home-relative paths for files in your home folder, such as `~/Dropbox/Audio/Karaoke/Assets/Stage.mp4`. For other media, paths are relative to the preset. To copy the chosen media files, including videos, export with `presets export appearance "Blue Stage" --output "Blue Stage.json" --include-media`. Move the JSON and its companion media folder together. If a referenced file is unavailable, restore it or select only the sections you need.

You can apply selected sections with `presets apply appearance ... --sections lyrics`. A project keeps its settings for sections outside the selection. `presets inspect` lists the available sections and font references in an appearance file. Older lyric-only and title-only preset files are accepted. The `lyrics` and `title` kinds remain available for scripts that use just one section.

## Provider credentials

The desktop and CLI use the credential saved in KaraStudio first, then a valid profile credential file, then the environment. Each integration's info icon lists its file, format, and environment variables. The file icon opens that file in a text editor and creates an empty one if needed. Empty, whitespace-only, and unreadable or malformed files do not count as configured. KaraStudio uses both Dango values from the same source.

Save a manual key to the shared encrypted store with `karastudio-cli integrations set-key vultr --from-file path/to/private-key` or pipe a key into `karastudio-cli integrations set-key vultr --from-stdin`. Use `app-key:app-secret` for Dango. The bundled CLI accesses the OS keyring without opening the KaraStudio editor. If the selected profile has a saved key, the keyring must be accessible to the account running the CLI. `--profile` or `KARASTUDIO_PROFILE` selects another desktop profile.

For a single command, pass `--credential-file vultr=path/to/private-key` or pipe a key with `--credential-stdin vultr`. A per-command credential overrides the selected profile's saved key for that provider. Repeat `--credential-file` for different providers in the same workflow. Each file contains the same one-line format as the corresponding profile file. Keep secret values out of command arguments and keep explicit files private to your account, such as mode `0600` on Linux and macOS.

The default profile credential directory is `~/.config/tpv-ktools/`. When `$XDG_CONFIG_HOME` is absolute, KaraStudio looks in `$XDG_CONFIG_HOME/tpv-ktools/` first. Set `KARASTUDIO_CREDENTIALS_DIR` to an absolute path to use that directory exclusively.

| Provider | Environment variables | Profile credential file | File contents |
| --- | --- | --- | --- |
| Dango AI | `DANGO_APP_KEY` and `DANGO_APP_SECRET` | `dango.credentials` | `app-key:app-secret` |
| MVSEP | `MVSEP_API_KEY` | `mvsep.credentials` | API key |
| Gaudio | `GAUDIO_API_KEY` | `gaudio.credentials` | API key |
| Vultr | `VULTR_INFERENCE_API_KEY` | `vultr.inference.credentials` | API key or `id:api-key` |
| AudioShake | `AUDIOSHAKE_API_KEY` | `audioshake.credentials` | API key |
| Genius via ktools | `GENIUS_ACCESS_TOKEN` or legacy `APIKEY_GENIUSLYRICS_ACCESSTOKEN` | `genius.credentials` | Access token |

`karastudio-cli integrations list` reports the source the CLI will use without showing the key. Run `karastudio-cli integrations credential-file vultr` to see the path and expected format. Add `--create` to create the file if needed. `karastudio-cli integrations verify vultr` checks the selected key against Vultr's health endpoint. Cloud stem separation and alignment require `--approve-cloud` before uploading. See `--help` or the [man page](karastudio-cli.1) for provider names and file formats.

## Shell completion

Run `karastudio-cli completion install` and restart the shell. The command detects the running shell where possible. Pass `bash`, `zsh`, `fish`, or `powershell` when you want to choose it explicitly. Installation edits a marked block in your user profile and is safe to run again.

    karastudio-cli completion install
    karastudio-cli completion install powershell
    karastudio-cli completion bash > karastudio-cli.bash

`completion [shell]` prints a script for manual setup. Existing `completion generate [shell]` commands still print the same script. The shell adapters and installer come from Karaoke Core, and each app offers suggestions from its own command grammar.
