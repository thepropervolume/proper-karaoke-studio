# KaraStudio

KaraStudio is a desktop authoring app from The Proper Volume for turning audio stems and timed lyrics into karaoke videos and reusable TPV kits.

[Download KaraStudio](https://release.thepropervolume.com/studio/)

![KaraStudio editor with the singer preview, stem mixer, and waveform in Night theme](docs/screenshots/screenshot-studio-editor.png)

<details>
<summary>Lyric timing and Preferences</summary>

![Lyric cue and word timing controls beside the waveform in Day theme](docs/screenshots/screenshot-studio-timing.png)

![KaraStudio Preferences with lyric synchronization settings](docs/screenshots/screenshot-studio-preferences.png)

[Screenshot version, dimensions, and checksums](docs/screenshots/screenshots.json)

</details>

## Authoring workflow

KaraStudio imports and mixes local stems, previews and styles lyrics, synchronizes supplied lyrics to audio, and exports MP4 videos, lyric files, and TPV kits. The desktop editor and CLI share editable project files. The `karastudio-cli` CLI can also format lyrics, separate stems, and align lyrics without an existing project.

Open a project or TPV kit, time lyrics on a resizable waveform, and style the preview with custom fonts, a backdrop, and progress bars. Use WhisperX, Qwen, Vultr, or AudioShake to time supplied lyrics. Separate stems locally with UVR-compatible models or Demucs, or use Dango AI, MVSEP, or GAUDIO. KaraStudio also records vocal takes and authors CD+G graphics.

The [KaraStudio workspace](docs/workspace.md) follows Booth’s visual style, with a dedicated preview, a resizable editor, and an always visible playback bar.

## Run from source

Requires Node.js 24 or newer. FFmpeg is needed for CLI audio probing and MP4 export. KaraStudio installs its own compatible environment for AI Sync. Local stem separation uses your Audio Separator or Demucs installation.

    npm install
    npm run build
    npm run dev
    npm run cli -- --help

See the [CLI guide](docs/cli.md), [product specification](docs/product-specification.md), and [lyric synchronization setup](docs/lyric-synchronization.md).

## License

The Proper Volume’s original KaraStudio software is licensed under [MPL 2.0](LICENSE). See [licensing scope](LICENSING.md) and the separate [branding terms](TRADEMARKS.md).
