# AI lyric synchronization

KaraStudio aligns the lyrics you provide to your audio. Choose an **AI Sync Engine** under **Preferences → Audio & Lyrics → Lyric Synchronization** and save it for the session or as the default.

## Local engines

- **WhisperX** is the default. It downloads the acoustic model for the selected language on first use. If its optional sentence tokenizer is missing or inaccessible, KaraStudio uses the supplied transcript as a single span for alignment and retains your lyric lines. Shared NLTK data directories require no permission changes.
- **Qwen3 ForcedAligner** is an alternative with downloadable weights and support for 11 languages. It accepts recordings up to five minutes. Choose **Install Qwen** or start **AI Sync** to set up its private environment. The first sync downloads the public model, which is approximately 1.8 GB and requires no Hugging Face token. KaraStudio restricts timing predictions to the recording. If too many word durations collapse to near zero, try an isolated lead vocal or choose another engine.
- **Singing Aligner (Local Preview)** uses a singing-trained W2V-BERT model to align supplied English lyrics in overlapping audio windows. It accepts recordings or sections up to ten minutes. The first sync downloads and verifies a 587 MB ONNX model. Processing runs on your CPU and may take several minutes. You can use **Sync Section** or **AI Sync Flagged Cues** for a specific passage. [Model details and license](https://huggingface.co/redbaty/ytm-lyrics-aligner)

Local engines process your files on your computer. KaraStudio installs managed CPU environments on Windows x64, Linux x64, and Apple silicon. The CLI supports `--python` for a compatible external environment. The local runtimes and model downloads live in app data, separate from your system Python.

## Cloud engines

1. **Vultr Aligner 1.** Open **Compute → Serverless Inference** in the [Vultr console](https://console.vultr.com/inference/). Create an inference subscription if you need one. Open the subscription, go to **Overview**, and copy its **API Key**. See [Vultr’s key instructions](https://docs.vultr.com/products/compute/serverless-inference/management/connection).
2. **AudioShake.** Open **Settings → API Keys** in the [AudioShake dashboard](https://dashboard.audioshake.ai/) and create a key. AudioShake detects the language automatically. See the [AudioShake quickstart](https://developer.audioshake.ai/quickstart).
3. In KaraStudio, open **Preferences → Integrations**. The priority is a key saved in the app, a valid credential file, then an environment variable inherited when KaraStudio starts. The info icon shows paths and variable names, and the file icon opens the credential file. Use **Verify Credentials** to test the selected source without uploading a song or submitting an alignment. A green check marks the verified credential. For Vultr, the check uses [the Serverless Inference health endpoint](https://api.vultrinference.com/docs/reference/get-cluster-status).

The same providers can use environment or profile credentials. See [the CLI credential reference](cli.md#provider-credentials) for exact variable and file names.

KaraStudio asks before sending the selected audio and supplied lyrics. Alignment can incur a charge. If a WAV file exceeds Vultr’s upload limit, or the source is neither WAV nor MP3, KaraStudio uses FFmpeg to prepare a temporary MP3. Your source file stays intact.

## Sync a song

1. Import the song audio and supply the lyric text. **Audio for Sync** defaults to **Automatic**, which prefers the linked isolated lead vocal. For a saved project, KaraStudio can also reuse a compatible lead take from that project's stem output folder.
2. Choose **AI Sync**. The local engines make an initial pass, look for irregular word timing and quiet passages on an isolated lead, and recheck the strongest candidates against nearby cues. A repair needs better timing evidence and must fit the surrounding cues.
3. Choose a highlighted cue in the review list to jump to it. Use **Listen** to hear it with surrounding audio or **Re-sync Cue** to retry that line. Review flags are available while you work on that project in KaraStudio. A repeated phrase can sound plausible at more than one point in the recording.

KaraStudio uses your supplied words, line breaks, and syllable splits. When the provider cannot return a complete set of timings that matches your lyrics, KaraStudio keeps the previous timings. When a syllable split already has valid timing, AI Sync preserves the relative syllable lengths inside the new word interval. Automatic repair runs locally. Cloud engines use one confirmed request.

## Sync part of a song

Select one cue or a contiguous range in the lyric editor, then choose **Sync Section** → **Sync Selected**. Use the same menu to sync from a selected cue or the playhead through the end of the song. You can also right-click a cue to sync it directly or start there and continue to the end.

KaraStudio derives audio boundaries from neighboring timed cues. If those timings look unreliable or the cues are new, the local engines can locate the selection with a full recording pass and apply the result only to that selection. If a scoped cloud sync has no reliable bounds, use the local engine or choose a manual audio range before uploading.

**Manual audio range** is available when you want to specify the audio bounds yourself. See the [CLI guide](cli.md) for the equivalent command options.

## Sync flagged cues

Right-click a cue and choose **Mark for AI Sync** while you review the song. You can also mark the selected cue from its row. The flags save with the project. Use **Timing Review** to jump to a marked cue or listen to it in context.

Choose **AI Sync Flagged Cues** to process the marked sections. KaraStudio groups nearby flagged cues and sends only their lyrics and audio clips to the selected engine. Cloud engines ask for approval once and may charge per clip. Failed or uncertain cues stay flagged. If the audio boundaries are too ambiguous, adjust the neighboring timings or use **Manual audio range** for that section.

The managed runtime uses a checksum-verified [uv release](https://github.com/astral-sh/uv/releases/tag/0.13.7) and pinned [WhisperX](https://github.com/m-bain/whisperX/releases/tag/v3.7.9) and [Qwen](https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B-hf) versions.
