/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { songMetadata } from '../domain/song-metadata.ts';
import { exportProgress } from './export-progress.mjs';
import { mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { projectSuffix } from '../domain/project-filename.mjs';
import { alignmentLinesToReview, applyForcedAlignment } from '../domain/forced-alignment.ts';
import { projectRevision, projectSchema, saveProject } from '../domain/project-file.mjs';
import { separatedStemRole } from '../domain/separated-stem-role.ts';
import operations from '../main/studio-operations.cjs';
import songImport from '../main/song-import.cjs';
import mediaNames from '../main/media-filename.cjs';
import { addProjectStems } from './project-commands.mjs';
import { acquireSongLyrics } from './song-lyrics.mjs';

export async function renderProjectVideo(project, videoOptions, ffmpegPath, destination, overwrite, progress) {
  return operations.exportVideo({
    ...videoOptions, ...songMetadata(project),
    title: project.title, artist: project.artist, duration: project.durationSeconds, stems: project.stems,
    backgroundPath: project.backgroundPath, backgroundLoop: project.backgroundLoop, backgroundColor: project.lyricStyle?.backgroundColor,
    cdgPath: project.lyrics.length ? null : project.importedCdg,
    ffmpegPath, lyrics: project.lyrics, lyricStyle: project.lyricStyle, singers: project.singers, videoPresentation: project.videoPresentation,
  }, destination, overwrite, exportProgress(progress));
}

function validateLyrics({ lines }, timing) {
  if (!lines.length || lines.some(line => !line.text.trim())) throw new Error('Provide a lyric file with nonempty lyric lines.');
  if (timing === 'keep' && !lines.some(line => line.endSeconds > line.startSeconds))
    throw new Error('The lyric file does not contain usable timings. Choose --timing align.');
  if (timing === 'align' && (lines.length > 500 || lines.some(line => line.text.length > 2000)
      || Buffer.byteLength(JSON.stringify(lines.map(line => line.text))) > 256 * 1024))
    throw new Error('Provide up to 500 nonempty lyric lines (maximum 256 KB total).');
}

async function verifiedInputStems(inputStems, original) {
  const files = [];
  const roles = {};
  const identity = file => process.platform === 'win32' ? file.toLowerCase() : file;
  const used = new Set([identity(await realpath(original))]);
  for (const [role, input] of Object.entries(inputStems)) {
    const file = await realpath(await operations.localFile(input, operations.AUDIO_EXTENSIONS));
    const key = identity(file);
    if (used.has(key)) throw new Error('Choose a distinct original recording and file for each supplied stem.');
    used.add(key);
    roles[file] = role;
    files.push(file);
  }
  return { files, roles };
}

export async function createSong(request, { acquire, separate, align, styleProject, progress,
  render = renderProjectVideo, renderPackage, getLyrics = acquireSongLyrics }) {
  const { directory, title, artist, audio, lyricFile, timing, videoOptions, ffmpegPath, alignSource, backingVolume,
    inputStems, projectOnly, requireLead } = request;
  let lyricInput;
  if (lyricFile || timing === 'keep') {
    lyricInput = await getLyrics({ lyricFile, timing });
    validateLyrics(lyricInput, timing);
  }
  const project = await styleProject({ schema: projectSchema, version: 1, durationSeconds: 0, title, artist, ...songMetadata(lyricInput), ...songMetadata(request),
    lyrics: [], stems: [], backgroundPath: request.backgroundPath, backgroundLoop: request.backgroundLoop });
  const input = audio && await operations.localFile(audio, operations.AUDIO_EXTENSIONS);
  const supplied = inputStems && await verifiedInputStems(inputStems, input);
  await mkdir(path.dirname(directory), { recursive: true });
  // Reserve a fresh directory before expensive jobs. Never replace an earlier production.
  await mkdir(directory).catch(error => {
    if (error.code === 'EEXIST') throw new Error('Choose a new output directory. This one already exists: ' + directory);
    throw error;
  });
  const songName = mediaNames.projectOutputBase({ artist, title });
  const projectPath = path.join(directory, (projectOnly ? songName : 'song') + projectSuffix);
  const output = path.join(directory, songName + '.mp4');
  let checkpoint, next = 'open the project to continue';
  try {
    if (!input) progress?.('Downloading song audio…');
    const source = input || await acquire(directory);
    const duration = await operations.probeAudio(source, ffmpegPath);
    if (duration > 3600) throw new Error('Choose song audio up to 60 minutes long.');
    project.durationSeconds = duration;
    project.stems = [songImport.originalSongStem(source, duration)];
    const timingMismatch = timing === 'keep' && lyricInput.lines.every(line => line.startSeconds >= duration);
    if (lyricInput && !timingMismatch) {
      project.lyrics = lyricInput.lines;
      if (lyricInput.singers) project.singers = lyricInput.singers;
    }
    // Save the source before lookup or separation so a later error leaves a usable project.
    checkpoint = await saveProject(projectPath, project, { createOnly: true });
    if (timingMismatch) throw new Error('The saved lyrics start after the song ends. Confirm that the files use the same recording.');
    if (!lyricInput) {
      progress?.('Finding and formatting lyrics…');
      lyricInput = await getLyrics({ ...request.lyricLookup, directory, artist, title, timing });
      validateLyrics(lyricInput, timing);
    }
    const { lines, singers, acquisition } = lyricInput;
    project.lyrics = lines;
    if (singers) project.singers = singers;
    if (!lyricFile) checkpoint = await saveProject(projectPath, project, { expectedRevision: projectRevision(checkpoint) });

    progress?.(supplied ? 'Using the supplied stems…' : 'Separating stems…');
    let result = supplied;
    if (!result) {
      const stemRoot = path.join(directory, 'stems');
      await mkdir(stemRoot);
      result = await separate.run(source, stemRoot);
    }
    const roles = Object.fromEntries(result.files.map(file => [file, result.roles?.[file] ?? separatedStemRole(file, separate?.adapter)]));
    if (!Object.values(roles).includes('instrumental')) {
      throw new Error('The separator returned no instrumental or accompaniment. Choose a model that separates vocals from instruments.');
    }
    const withStems = await addProjectStems({ ...project, stems: [] }, result.files, {
      roles, probeAudio: operations.probeAudio, ffmpegPath,
    });
    project.stems = withStems.stems.map(stem => ({ ...stem,
      volume: stem.role === 'instrumental' ? 1 : stem.role === 'backing' ? backingVolume : 0,
    }));

    checkpoint = await saveProject(projectPath, project, { expectedRevision: projectRevision(checkpoint) });
    let alignment;
    if (timing === 'align') {
      next = 'retry with lyrics align';
      const vocal = alignSource === 'original' ? null : project.stems.find(stem => stem.role === 'lead');
      if (requireLead && !vocal) throw new Error('The project needs an isolated lead-vocal stem before alignment.');
      const audioPath = vocal?.path ?? source;
      progress?.(vocal ? 'Aligning the supplied lyrics to the lead vocal…' : 'Aligning the supplied lyrics…');
      const input = { audioPath, language: align.language, duration, lyrics: lines.map(line => line.text) };
      const result = align.smart ? await align.smart(input, lines, Boolean(vocal)) : await align.run(input);
      project.lyrics = applyForcedAlignment(lines, result.words, duration);
      const review = alignmentLinesToReview(project.lyrics, result.reviewLineIndexes);
      project.flaggedCueIds = review.map(index => project.lyrics[index].id);
      alignment = { audio: audioPath, alignedWords: result.words.length,
        ...(review.length ? { reviewLines: review.map(index => index + 1) } : {}),
        ...(result.repairedLineCount === undefined ? {} : { repairedLineCount: result.repairedLineCount }) };
      await saveProject(projectPath, project, { expectedRevision: projectRevision(checkpoint) });
    }
    let delivery = {};
    if (projectOnly) {
      progress?.('KaraStudio project saved for lyric review.');
      delivery = { status: 'ready-for-review' };
    } else if (renderPackage) {
      next = 'retry with export package';
      delivery = await renderPackage({ project, directory: path.join(directory, 'review'), ffmpegPath, videoOptions, progress, acquisition });
    } else {
      next = 'retry with export video';
      progress?.('Rendering karaoke video…');
      await render(project, videoOptions, ffmpegPath, output, false, progress);
      delivery = { video: output };
    }
    return { project: projectPath, ...delivery, audio: source, stemsDirectory: result.outputDirectory, stems: project.stems,
      timing, ...(acquisition ? { lyricSource: acquisition } : {}), ...(alignment ? { alignment } : {}) };
  } catch (error) {
    throw new Error(error.message + (checkpoint ? ' The project is saved at ' + projectPath + '. You can ' + next + '.'
      : ' Files completed so far are in ' + directory + '.'), { cause: error });
  }
}
