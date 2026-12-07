/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { randomUUID } = require('node:crypto');
const { mkdir, realpath, rmdir } = require('node:fs/promises');
const path = require('node:path');
const { projectSchema, saveProject } = require('../domain/project-file.mjs');
const { projectSuffix } = require('../domain/project-filename.mjs');
const { probeAudio } = require('./studio-operations.cjs');
const { downloadSongRecording, validateSongUrl } = require('./song-source.cjs');

function importedText(value) {
  if (typeof value !== 'string') return '';
  // A provider page title can be the original link. Keep signed URLs out of project metadata.
  return value.replace(/https?:\/\/[^\s<>"']+/gi, '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 300);
}

function songImportDetails(metadata = {}, input = {}) {
  const track = importedText(metadata.track);
  const pageTitle = importedText(metadata.title);
  const artist = importedText(metadata.artist) || (Array.isArray(metadata.artists)
    ? importedText(metadata.artists.slice(0, 12).map(importedText).filter(Boolean).join(', ')) : '');
  const overrideTitle = importedText(input.title);
  const overrideArtist = importedText(input.artist);
  return { title: overrideTitle || track || pageTitle || 'Imported Song', artist: overrideArtist || artist,
    suggestedDetails: !(overrideTitle || track) || !(overrideArtist || artist) };
}

function originalSongStem(audio, durationSeconds) {
  return { id: randomUUID(), name: 'Original Recording', role: 'other', voice: '', path: audio, durationSeconds, volume: 1 };
}

function newFolderName(artist, title) {
  const proposed = [importedText(artist), importedText(title)].filter(Boolean).join(' - ');
  const safe = proposed.replace(/[\\/:*?"<>|]/g, '-').replace(/^\.*|[. ]+$/g, '');
  const chars = [];
  let bytes = 0;
  for (const char of safe) {
    bytes += Buffer.byteLength(char);
    if (bytes > 90) break;
    chars.push(char);
  }
  const name = chars.join('').replace(/[. ]+$/, '') || 'Imported Song';
  return /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu.test(name) ? '_' + name : name;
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
  const name = newFolderName(artist, title);
  for (let attempt = 1; attempt <= 1000; attempt++) {
    const chosen = path.join(parent, attempt === 1 ? name : `${name} (${attempt})`);
    try { await mkdir(chosen); return chosen; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  throw new Error('Choose a different folder for the imported song.');
}

async function importSong(input, { download = downloadSongRecording, probe = probeAudio } = {}) {
  const { signal, onProgress, ffmpegPath, ytDlpPath, lyricStyle, videoPresentation } = input;
  const url = validateSongUrl(input.url);
  if (Boolean(input.directory) === Boolean(input.parentDirectory)) throw new Error('Choose a destination for the imported song.');
  if (signal?.aborted) throw Object.assign(new Error('Song import canceled.'), { code: 'ABORT_ERR' });
  onProgress?.('Checking link…');
  const directory = await createImportFolder(input);
  let recording;
  try {
    recording = await download({ url, directory, ffmpegPath, ytDlpPath, signal, onProgress, singleOnly: true });
    const durationSeconds = await probe(recording.audio, ffmpegPath);
    if (!(durationSeconds > 0 && durationSeconds <= 3600)) throw new Error('Choose a song up to 60 minutes long.');
    const { title, artist, suggestedDetails } = songImportDetails(recording.metadata, input);
    const project = path.join(directory, 'song' + projectSuffix);
    // After the WAV has committed, finish saving its editable project even if Cancel was clicked late.
    onProgress?.('Saving project…');
    await saveProject(project, { schema: projectSchema, version: 1, title, artist, durationSeconds, lyricStyle, videoPresentation,
      stems: [originalSongStem(recording.audio, durationSeconds)], lyrics: [] }, { createOnly: true });
    return { directory, project, audio: recording.audio, title, artist, durationSeconds, suggestedDetails };
  } catch (error) {
    // Remove only the empty directory created for this attempt. Retain a completed WAV for recovery.
    if (!recording) await rmdir(directory).catch(() => {});
    if (recording) throw new Error(error.message + ' The original recording is saved at ' + recording.audio + '.', { cause: error });
    throw error;
  }
}

module.exports = { importSong, originalSongStem, songImportDetails };
