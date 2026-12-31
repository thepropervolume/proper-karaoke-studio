# KaraStudio

KaraStudio is a desktop karaoke authoring app from The Proper Volume. Bring a recording and lyrics, time the words, style the performance, and export a video, CD+G, or reusable TPV kit.

[Download KaraStudio](https://release.thepropervolume.com/studio/)

![KaraStudio Appearance workspace with a brand palette and per-singer controls](docs/screenshots/screenshot-studio-editor.png)

<details>
<summary>Timing, search, title cards, batch export and shortcuts</summary>

![Timing Review docked below the cue sheet beside the waveform mixer](docs/screenshots/screenshot-studio-timing.png)

![Find a phrase, jump to a timed word and replace lyrics](docs/screenshots/screenshot-studio-search.png)

![Title screen with tempo and key](docs/screenshots/screenshot-studio-title.png)

![Export MP4, CD+G and TPV Kit together](docs/screenshots/screenshot-studio-export.png)

![Assigning a singer to a range of lyric cues](docs/screenshots/screenshot-studio-assignment.png)

![KaraStudio keyboard shortcut preferences](docs/screenshots/screenshot-studio-preferences.png)

[Screenshot version, dimensions, and checksums](docs/screenshots/screenshots.json)

</details>

## Authoring workflow

- **Prepare the song.** Import audio or a recording URL, record a take, or separate stems locally or through an integration. Adjust the mix beside the waveform.
- **Time and edit lyrics.** Sync supplied lyrics to the recording, work through flagged cues, and edit words or syllables on the waveform. Select lines and words on the waveform to move or copy them together. [Search and replace lyrics](docs/lyric-editing.md) with optional regex, jump to a word, or shift the whole song by milliseconds.
- **Style the performance.** Give singers separate lyric colors and apply a brand palette. Save fonts, titles, backdrops, logos, and animations as a reusable appearance preset. Color cues identify the next singer in advance. Add opening audio, a four-click count-in, and tempo and key on the title card.
- **Fit the intro and outro.** Choose Auto for title duration and animation speed. KaraStudio adjusts each end independently, keeps the backdrop playing through the instrumental and finishes the closing sequence with the music whenever it fits.
- **Export your work.** Queue MP4, CD+G, MP3+G, a TPV kit and timed lyrics in one pass. Follow each file’s progress, receive desktop notifications, and review recent jobs in the Activity Log.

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
