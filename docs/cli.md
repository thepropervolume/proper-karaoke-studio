# KaraStudio CLI

The KaraStudio CLI creates and edits projects, downloads source audio and lyrics, aligns supplied lyrics, separates stems, and renders karaoke videos. You can configure title screens, lyric appearance, and cue bars in the CLI.

### Run the CLI

After running the Windows setup EXE, open a new terminal and run `tpv-karastudio --help`. The installer adds the command to the matching user or system PATH. The Debian package installs the command under `/usr/bin`. Both launchers use the runtime included with KaraStudio. For the Windows portable ZIP, run `cli\tpv-karastudio.exe` from the extracted folder.

Existing scripts can continue using `tpv-karaoke-studio`. Both commands use the same CLI settings and project files.

From a source checkout with Node.js 24 or newer, run `npm run build` once, then use `npm run cli --` or `node dist-electron/cli.cjs`. Use `npm link` after building to register the command through npm. Desktop packages also include `studio-cli.cjs` in their application resources folder for use with Node.js 24 or newer. Add `--help` to any command to view its arguments.

## Create a karaoke video in one command

Give `song create` a song URL or local audio file, a lyrics file, and the song details. Use a new output directory. This example uses Demucs for stem separation and the configured AI Sync engine for lyric timing.

    tpv-karastudio song create --url "https://www.youtube.com/watch?v=VIDEO_ID" --lyrics "Song.txt" --artist "Artist Name" --title "Song Title" --output-dir "./Song-karaoke" --adapter demucs --model htdemucs --model-options "two-stems=vocals"

- The result includes `song.json.psj`, `karaoke.mp4`, and the separated audio under `stems/`. URL jobs also save the downloaded audio as `source.wav`. If rendering fails after the project saves, open the project or retry with `export video`.
- AI Sync uses the separated lead vocal when available and uses the original recording when there is no lead stem. Use `--align-source original` to align the original audio deliberately. Select an engine and language with `--engine` and `--language`.
- Use `--timing keep` with LRC, Enhanced LRC, SRT, or KaraStudio lyrics JSON to use the file's existing timestamps. Supply the lyrics for the same recording and version.
- The mix plays the instrumental and any backing vocals. The project retains the other stems with their gains set to zero. Set backing gain from 0 to 1 with `--backing-volume`. Use `stems edit` to adjust the saved mix for another export.
- Add reusable `--style "style.json"` and `--presentation "presentation.json"` files, or choose a local `--backdrop "Stage Loop.mp4"`. Use `--resolution`, `--quality`, and `--lyric-offset-ms` for the video export.

The workflow uses FFmpeg and the selected separation tool. Set `--ffmpeg <executable>`, `--executable <separator>`, or `--yt-dlp <executable>` for tools outside PATH. Local AI Sync sets up its managed runtime as needed. For cloud separation or alignment, supply the corresponding environment credentials and `--approve-cloud`. That flag approves each selected provider's upload and potential charges for the run.

### Download a source recording

Use a current yt-dlp release for supported HTTP(S) song links. A URL pointing to a video within a playlist uses that video. A playlist-only URL uses the first item. Quote a URL containing shell characters such as `&`.

    tpv-karastudio audio download --url "https://example.com/song.mp4" --output "Song.wav"
    tpv-karastudio audio process --url "https://example.com/song.mp4" --output "./stems" --adapter demucs --model htdemucs

`audio download` saves a WAV. `audio process --url` uses a temporary download and saves the separated stems. Use `--audio <file>` with `audio process` or `song create` to start from a local recording.

For YouTube, install yt-dlp's JavaScript challenge solver and a supported JS runtime. The official yt-dlp binaries bundle the solver. A pip installation can include it with `pip install -U "yt-dlp[default]"`. KaraStudio enables Node.js 22 or later on PATH, and yt-dlp enables Deno by default when installed. [yt-dlp's YouTube setup guide](https://github.com/yt-dlp/yt-dlp/wiki/EJS)

## Work without a project

    tpv-karastudio lyrics format --lyrics "Perfect.raw.txt" --output "Perfect.txt"
    tpv-karastudio audio models --adapter demucs
    tpv-karastudio audio process --adapter demucs --model htdemucs --model-options "two-stems=vocals,shifts=0" --audio "Perfect.wav" --output "./stems"
    tpv-karastudio lyrics align --audio "Perfect.wav" --lyrics "Perfect.txt" --project "Perfect.json.psj"

Formatting preserves lyric words and stanza breaks while wrapping lines. The defaults are 10 minimum, 19 target, and 26 maximum characters per line. Change them with `--min-length`, `--target-length`, and `--max-length`. The formatter keeps an indivisible word intact even when it exceeds the maximum. It reads TXT, LRC, Enhanced LRC, SRT, KaraStudio lyric JSON, and JSON lyric search results. Use `--candidate 2` to pick the second usable version from a search result with multiple versions. Timed inputs produce a separate plain-text file so the original timing stays available. Plain-text files support using the same input and output filename.

Audio processing creates a unique output subfolder. Use `audio models` to see available models and supported options for the chosen separator.

With `--lyrics`, alignment can create the named project after it succeeds. For a timed lyric file, use `--output timed.lrc`, `timed.srt`, or `timed.json`. Omit both destinations and add `--json` for timed JSON on stdout. With an existing project, alignment updates the cue timings and checks for concurrent edits.

## Projects

Project commands use `studio.json.psj` in the current directory unless you supply `--project <file>`. If the directory has only the older `studio.tpv.json`, KaraStudio uses that file. The file contains track metadata, cue and word timings, media paths, per-stem gain and roles, and visual settings. Select **Open Project** in KaraStudio to edit it visually. You can also run `tpv-karastudio project open --project <file>` to launch the editor. If KaraStudio is installed separately, pass `--app <desktop-executable>`.

Projects store nearby and same-Dropbox media as relative references. KaraStudio saves custom fonts from other locations in a sibling project assets folder. Use a TPV kit to package the stems, lyrics, and referenced assets for transfer. Desktop saves and CLI edits check whether someone else changed the project since it was read. If a save reports a newer revision, reopen the project or use **Save As** to keep a separate copy.

KaraStudio lyric JSON carries the singer roster and assignments through `lyrics import`, `export lyrics json`, and `song create`. MP4 and authored CD+G exports use the singers' saved colors.

    tpv-karastudio project init --title "Song Title" --artist "Artist Name"
    tpv-karastudio stems add "Original Song.mp3" --role lead
    tpv-karastudio project backdrop "Cover.png"
    tpv-karastudio project backdrop "Stage Loop.mp4" --no-loop
    tpv-karastudio lyrics import "Lyrics.txt"
    tpv-karastudio lyrics align
    tpv-karastudio lyrics line 1 --start 00:05.250 --end 9
    tpv-karastudio lyrics word 1 2 --start 6.1 --end 6.6
    tpv-karastudio lyrics shift 2 3 --offset-ms=-250
    tpv-karastudio export lyrics lrc --output "Song.enhanced.lrc"
    tpv-karastudio export lyrics cdg --output "Song.cdg"
    tpv-karastudio export video --output "Song.mp4"
    tpv-karastudio export video --output "Song UHD.mp4" --resolution 4k --quality high --lyric-offset-ms=-250
    tpv-karastudio export kit --output "Song.tpvkit"

Reopen a portable kit into a new editable project. KaraStudio extracts its media into a sibling folder and references those copies in the new project.

    tpv-karastudio project import-kit "Song.tpvkit" --project "Restored Song.json.psj"

Video export uses the project's saved presentation settings. Resolution defaults to `1080p` and quality defaults to `standard`. Use `--lyric-offset-ms` with `export video` or `export lyrics` for a one-off timing adjustment. A TPV kit includes the logo, animations, custom title backdrop, and title footer font alongside the stems and other project media.

Stem and line selectors accept IDs or one-based indexes. Word selectors use one-based indexes within a line. Numeric times are in seconds and manual cue inputs also accept `mm:ss.mmm`. FFmpeg measures imported audio unless you give `--duration`. Stem separation can optionally add its results to the project with `--add`. See the [lyric alignment guide](lyric-synchronization.md) and [stem separation guide](audio-separation.md) for their local runtime requirements.

`lyrics shift` saves an offset to the selected lines and their word timings. Pass line IDs or indexes, or omit the selectors to shift the whole song. Negative milliseconds move the lyrics earlier. The result reports the actual applied offset, which may be limited by the song boundaries.

In CLI plain-text lyrics and `lyrics line --text`, use `per/fect` to create two independently timed parts of `perfect`. Use `\/` for a visible slash. `lyrics word` addresses each timed part by its one-based index. The desktop editor uses its **Syllable Split Marker** preference, which defaults to `|`.

Import a CD+G source with `lyrics import <file.cdg>`. Add its matching audio with `stems add` and use `export video` to render the graphics with audio. With editable lyric cues, `export lyrics cdg` draws a new graphics track. Add `--original` to copy the attached source byte for byte. The [CD+G guide](cdg.md) describes supported exports and playback.

To import a timed lyric JSON file from another application, supply a [field mapping](json-lyric-import.md) with `lyrics import <file.json> --mapping <mapping.json>`. KaraStudio lyrics JSON exports can be imported directly.

## Edit titles, appearance, and cue bars

Run `project style` or `project presentation` by itself to see the effective settings and their field names. Add one or more `--set "field=value"` arguments to save edits. The renderer uses those values when exporting from the CLI or from the editor.

    tpv-karastudio project presentation --set "titleCard.enabled=true" --set "titleCard.placement=opening" --set "titleCard.duration=4" --set "titleCard.exit=cross-dissolve"
    tpv-karastudio project style --set "countdownBar.enabled=true" --set "countdownBar.minimumBreak=6" --set "progressBar.enabled=true" --set "leadInCue.minimumGap=4"

`project presentation` groups the title card, logo, and opening and closing animations. Use fields such as `titleCard.backgroundPath`, `titleCard.footer`, and `logo.path` to add media or text. The title tint accepts `#RRGGBB` or `#RRGGBBAA`. `--ffmpeg <executable>` selects the tool used to measure added animation media.

`project style` controls the lyric font, colors, rows, and cues. Both bars have `x`, `y`, `width`, and `height` as percentages of the video frame, plus fill, track, and border colors. The progress bar tracks the song and the countdown bar fills during longer breaks. `leadInCue.minimumGap` sets the minimum break for the moving cursor. Use `leadInCue.enabled=false` to turn off repeats while keeping the opening count-in.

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

    tpv-karastudio project presentation --file "presentation.json"
    tpv-karastudio project style --file "lyrics-appearance.json" --set "linesPerScreen=4"

Relative asset paths in a partial JSON file are relative to that file. Paths supplied with `--set` are relative to the current directory. Direct assignments take precedence over file values. Export a desktop preset with **Include Font** to carry its custom font into a new CLI profile.

## Set up lyric sync

The desktop app and CLI share the managed local runtimes. `lyrics align` uses the saved `alignmentEngine` setting by default. Pass `--engine` to override it for one run. Local setup starts on demand, or set it up in advance:

    tpv-karastudio lyrics setup
    tpv-karastudio lyrics setup --status
    tpv-karastudio lyrics setup --engine qwen
    tpv-karastudio lyrics languages
    tpv-karastudio lyrics languages --engine qwen

For cloud synchronization, set `VULTR_INFERENCE_API_KEY` or `AUDIOSHAKE_API_KEY` in the environment. `--approve-cloud` authorizes the CLI to upload the selected audio and lyrics and incur processing charges.

    tpv-karastudio lyrics align --engine vultr --approve-cloud --project "Perfect.json.psj"
    tpv-karastudio lyrics align --engine audioshake --approve-cloud --audio "Perfect.wav" --lyrics "Perfect.txt" --output "Perfect.enhanced.lrc"

Use `--language en` to select a language for one run. AudioShake detects it automatically. WhisperX downloads its acoustic model the first time you use a language. Qwen downloads one model for its supported languages. Pass `--python <executable>` to use a compatible external environment with either local engine. The `lyricAlignerExecutable` setting selects the external interpreter for WhisperX. Managed CPU runtimes support Windows x64, Linux x64, and Apple silicon Mac.

For an existing project, KaraStudio prefers an available isolated lead-vocal stem. It also checks the project's stems folder for a matching lead before using the original recording. Use `--audio` to choose the recording explicitly. With a local engine, whole-song alignment also checks for drift and tries to repair suspicious timing after lyric gaps. Review any cue numbers it reports.

Repair a contiguous cue range using one-based cue numbers. KaraStudio locates the section from the existing lyric timings and preserves cues outside the selection. Use `--from-cue` or omit `--last-cue` to begin at a cue and continue through the end.

    tpv-karastudio lyrics align --project "Song.json.psj" --first-cue 12 --last-cue 17
    tpv-karastudio lyrics align --project "Song.json.psj" --from-cue 12

If you know the exact audio bounds, give both times in seconds along with the first and last cue. A cloud engine makes one request for a selected range and asks for audio bounds if it cannot infer a section.

    tpv-karastudio lyrics align --project "Song.json.psj" --first-cue 12 --last-cue 17 --audio-start 48.5 --audio-end 65

## List separation models and use cloud separation

    tpv-karastudio models list
    tpv-karastudio models download "UVR-MDX-NET-Inst_HQ_3.onnx"
    tpv-karastudio stems models --adapter audio-separator
    tpv-karastudio stems models --adapter dango
    tpv-karastudio stems separate "Original Song.wav" --adapter dango --output-dir "./stems" --approve-cloud
    tpv-karastudio audio models --adapter mvsep
    tpv-karastudio audio process --adapter mvsep --model 49 --audio "Original Song.wav" --output "./stems" --approve-cloud
    tpv-karastudio audio models --adapter gaudio
    tpv-karastudio audio process --adapter gaudio --audio "Original Song.wav" --output "./stems" --approve-cloud

`models list` shows downloadable models, cache status, and detected Ultimate Vocal Remover weights. `models download` takes a catalog ID and verifies the model files before saving them. `audio models --adapter <name>` and `stems models --adapter <name>` show the selected backend's available models and options.

Supply `DANGO_APP_KEY` and `DANGO_APP_SECRET` for Dango, `MVSEP_API_KEY` for MVSEP, or `GAUDIO_API_KEY` for Gaudio through the environment. `--approve-cloud` authorizes uploading the named file and any provider charges for that job. The desktop editor manages its credentials separately.

## Download lyrics with ktools

By default KaraStudio checks `~/Dropbox/Audio/Karaoke/Tools/ktools` and, on macOS, `~/Library/CloudStorage/Dropbox/Audio/Karaoke/Tools/ktools`. Set `TPV_KTOOLS_HOME` or pass `--ktools-home <directory>` for another location. Set `TPV_KTOOLS_PYTHON` or `--python <executable>` if the tool uses a separate Python environment. Source credentials used by ktools are configured through ktools.

Download using explicit song details or the current project's artist, title and duration.

    tpv-karastudio lyrics download --artist "Artist Name" --title "Song Title" --source lrclib --output-dir "./lyrics"
    tpv-karastudio lyrics download --project "./studio.json.psj" --source lrclib --import --use plain

Supply `--album` or `--duration` to help distinguish versions. ktools chooses the best candidate and returns the generated file paths, its manifest, and any version warnings. Downloads use your selected ktools provider and send song lookup metadata. Review warnings before using provider timestamps. Automatic import prefers verified synchronized lyrics when available and otherwise uses plain text. Choose `--use synced` to use provider timing explicitly. Choose `--use plain` to align the supplied text to your own recording. An import replaces the project's current cues.

## Output and automation

Run `tpv-karastudio --help` for command groups, `tpv-karastudio lyrics --help` for the group, and `tpv-karastudio lyrics align --help` for usage and examples.

Results go to stdout as readable text by default. Existing scripts that parse JSON should add `--json` (equivalent to `--format json` or `-F json`). Commands without an output-file option also accept `--output json`. On file-producing commands, `--output` still names the destination.

    tpv-karastudio --version --json
    tpv-karastudio project info --project "Song.json.psj" -F json
    tpv-karastudio export video --output "Karaoke.mp4" --json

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

## Settings

CLI settings resolve in this order from highest to lowest priority.

1. Command flags, such as `--engine qwen`.
2. Environment variables, such as `KARASTUDIO_ALIGNMENT_ENGINE=whisperx`.
3. `.karastudiorc.json` beside the selected project or in the working directory. Use `--project-config` for another location.
4. The CLI user profile in Windows AppData, macOS Application Support, or the Linux XDG config directory. Use `--settings` or `KARASTUDIO_SETTINGS` to choose a different profile.
5. KaraStudio defaults.

Project configuration supports `separatorAdapter`, `alignmentEngine`, `alignmentLanguage`, and `lyricFormat`. Tool paths and secrets belong in their existing user or environment configuration. The CLI profile is independent of desktop preferences.

    tpv-karastudio settings show
    tpv-karastudio settings get alignmentLanguage
    tpv-karastudio settings set alignmentLanguage en
    tpv-karastudio settings explain syllableMarker
    tpv-karastudio settings explain alignmentEngine
    tpv-karastudio settings toggle updateMode

Set and toggle update only the CLI profile. `explain` reports the effective value, its source, and available override names. The manual `update status` command reads the signed release feed for this platform and prints the latest compatible release without installing it.

## Shell completion

Generate completions for your shell and load the result through that shell's startup configuration.

    tpv-karastudio completion generate bash > tpv-karastudio.bash
    tpv-karastudio completion generate zsh > tpv-karastudio.zsh
    tpv-karastudio completion generate fish > ~/.config/fish/completions/tpv-karastudio.fish
    tpv-karastudio completion generate powershell > tpv-karastudio.ps1

Source the Bash or Zsh script from your shell profile (run `autoload -Uz compinit && compinit` first in Zsh). Dot-source the PowerShell script from `$PROFILE`. Completions include command groups, actions, option values, and local paths. The legacy CLI names continue to work.
