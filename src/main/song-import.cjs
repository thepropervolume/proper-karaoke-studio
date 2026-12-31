/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { songMetadata } = require('../domain/song-metadata.ts');
const { randomUUID } = require('node:crypto');
const { mkdir, realpath, rmdir } = require('node:fs/promises');
const path = require('node:path');
const { projectSchema, saveProject } = require('../domain/project-file.mjs');
const { projectSuffix } = require('../domain/project-filename.mjs');
const { probeAudio } = require('./studio-operations.cjs');
const { downloadSongRecording, validateSongUrl, songBaseName } = require('./song-source.cjs');

function originalSongStem(audio, durationSeconds) {
  return { id: randomUUID(), name: 'Original Recording', role: 'other', voice: '', path: audio, durationSeconds, volume: 1 };
}

async function createImportFolder({ directory, parentDirectory, artist, title }) {
  if (directory) {
    const chosen = path.resolve(directory);
    await mkdir(path.dirname(chosen), { recursive: true });
    await mkdir(chosen).catch(error => {
      if (error.code === 'EEXIST') throw new Error('Choose a new song folder. This folder already exists.', { cause: error });
      throw error;
    });
    return chosen;
  }
  const parent = await realpath(parentDirectory);
  const name = songBaseName({ artist, title }, 90);
  for (let attempt = 1; attempt <= 1000; attempt++) {
    const chosen = path.join(parent, attempt === 1 ? name : `${name} (${attempt})`);
    try { await mkdir(chosen); return chosen; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  throw new Error('Choose a different folder for the imported song.');
}

async function importSong(input, { download = downloadSongRecording, probe = probeAudio } = {}) {
  const { signal, onProgress, ffmpegPath, ytDlpPath, lyricStyle, videoPresentation, backgroundPath, backgroundLoop, brandPalette } = input;
  const url = validateSongUrl(input.url);
  if (Boolean(input.directory) === Boolean(input.parentDirectory)) throw new Error('Choose a destination for the imported song.');
  if (signal?.aborted) throw Object.assign(new Error('Song import canceled.'), { code: 'ABORT_ERR' });
  onProgress?.('Checking link…');
  const directory = await createImportFolder(input);
  let recording;
  try {
    recording = await download({ url, directory, artist: input.artist, title: input.title, ffmpegPath, ytDlpPath, signal, onProgress, singleOnly: true });
    const durationSeconds = await probe(recording.audio, ffmpegPath);
    if (!(durationSeconds > 0 && durationSeconds <= 3600)) throw new Error('Choose a song up to 60 minutes long.');
    const { title, artist, suggestedDetails } = recording.details;
    const project = path.join(directory, 'song' + projectSuffix);
    // After the WAV has committed, finish saving its editable project even if Cancel was clicked late.
    onProgress?.('Saving project…');
    await saveProject(project, { schema: projectSchema, version: 1, title, artist, ...songMetadata(input), durationSeconds, lyricStyle, videoPresentation,
      backgroundPath, backgroundLoop, brandPalette, videoExportOptions: input.videoExportOptions, audioSettings: input.audioSettings,
      stems: [originalSongStem(recording.audio, durationSeconds)], lyrics: [] }, { createOnly: true });
    return { directory, project, audio: recording.audio, title, artist, durationSeconds, suggestedDetails };
  } catch (error) {
    // Remove only the empty directory created for this attempt. Retain a completed WAV for recovery.
    if (!recording) await rmdir(directory).catch(() => {});
    if (recording) throw new Error(error.message + ' The original recording is saved at ' + recording.audio + '.', { cause: error });
    throw error;
  }
}

module.exports = { importSong, originalSongStem };
