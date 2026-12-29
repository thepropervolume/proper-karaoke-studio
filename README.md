# KaraStudio

KaraStudio is a desktop karaoke authoring app from The Proper Volume. Bring a recording and lyrics, time the words, style the performance, and export a video, CD+G, or reusable TPV kit.

[Download KaraStudio](https://release.thepropervolume.com/studio/)

![KaraStudio Appearance workspace with a brand palette and per-singer controls](docs/screenshots/screenshot-studio-editor.png)

<details>
<summary>Cue review, singer assignment, and shortcuts</summary>

![Timing Review docked below the cue sheet beside the waveform mixer](docs/screenshots/screenshot-studio-timing.png)

![Assigning a singer to a range of lyric cues](docs/screenshots/screenshot-studio-assignment.png)

![KaraStudio keyboard shortcut preferences](docs/screenshots/screenshot-studio-preferences.png)

[Screenshot version, dimensions, and checksums](docs/screenshots/screenshots.json)

</details>

## Authoring workflow

- **Prepare the song.** Import audio or a recording URL, record a take, or separate stems locally or through an integration. Adjust the mix beside the waveform.
- **Time and edit lyrics.** Sync supplied lyrics to the recording, work through flagged cues, and edit words or syllables on the waveform. Insert and reorder lines in the Cue Sheet, switch to Compact View to read the lyrics, and undo edits as you work.
- **Style the performance.** Give singers separate lyric colors and apply a brand palette. Save fonts, titles, backdrops, logos, and animations as a reusable appearance preset. The preview and MP4 show where the singer changes.
- **Export your work.** Render MP4 or CD+G, share timed lyrics or a TPV kit, and reopen the same project in the desktop editor or `karastudio-cli`.

[Read the workspace guide](docs/workspace.md) · [Explore the CLI](docs/cli.md) · [Set up lyric synchronization](docs/lyric-synchronization.md)

## Run from source

Requires Node.js 24 or newer. FFmpeg is needed for CLI audio probing and MP4 export. KaraStudio installs its own compatible environment for AI Sync. Local stem separation uses your Audio Separator or Demucs installation.

    npm install
    npm run build
    npm run dev
    npm run cli -- --help

See the [CLI guide](docs/cli.md), [product specification](docs/product-specification.md), and [lyric synchronization setup](docs/lyric-synchronization.md).

## License

The Proper Volume’s original KaraStudio software is licensed under [MPL 2.0](LICENSE). See [licensing scope](LICENSING.md) and the separate [branding terms](TRADEMARKS.md).
