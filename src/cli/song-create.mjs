/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { projectSuffix } from '../domain/project-filename.mjs';
import { alignmentLinesToReview, applyForcedAlignment } from '../domain/forced-alignment.ts';
import { projectRevision, projectSchema, saveProject } from '../domain/project-file.mjs';
import { separatedStemRole } from '../domain/separated-stem-role.ts';
import operations from '../main/studio-operations.cjs';
import { addProjectStems } from './project-commands.mjs';
import { acquireSongLyrics } from './song-lyrics.mjs';

export async function renderProjectVideo(project, videoOptions, ffmpegPath, destination, overwrite) {
  return operations.exportVideo({
    ...videoOptions,
    title: project.title, artist: project.artist, duration: project.durationSeconds, stems: project.stems,
    backgroundPath: project.backgroundPath, backgroundLoop: project.backgroundLoop, backgroundColor: project.lyricStyle?.backgroundColor,
    cdgPath: project.lyrics.length ? null : project.importedCdg,
    ffmpegPath, lyrics: project.lyrics, lyricStyle: project.lyricStyle, singers: project.singers, videoPresentation: project.videoPresentation,
  }, destination, overwrite);
}

function validateLyrics({ lines }, timing) {
  if (!lines.length || lines.some(line => !line.text.trim())) throw new Error('Provide a lyric file with nonempty lyric lines.');
  if (timing === 'keep' && !lines.some(line => line.endSeconds > line.startSeconds))
    throw new Error('The lyric file does not contain usable timings. Choose --timing align.');
  if (timing === 'align' && (lines.length > 500 || lines.some(line => line.text.length > 2000)
      || Buffer.byteLength(JSON.stringify(lines.map(line => line.text))) > 256 * 1024))
    throw new Error('Provide up to 500 nonempty lyric lines (maximum 256 KB total).');
}

export async function createSong(request, { acquire, separate, align, styleProject, progress,
  render = renderProjectVideo, renderPackage, getLyrics = acquireSongLyrics }) {
  const { directory, title, artist, audio, lyricFile, timing, videoOptions, ffmpegPath, alignSource, backingVolume } = request;
  let lyricInput;
  if (lyricFile || timing === 'keep') {
    lyricInput = await getLyrics({ lyricFile, timing });
    validateLyrics(lyricInput, timing);
  }
  const project = await styleProject({ schema: projectSchema, version: 1, durationSeconds: 0, title, artist,
    lyrics: [], stems: [], backgroundPath: request.backgroundPath, backgroundLoop: request.backgroundLoop });
  const input = audio && await operations.localFile(audio, operations.AUDIO_EXTENSIONS);
  await mkdir(path.dirname(directory), { recursive: true });
  // Reserve a fresh directory before expensive jobs. Never replace an earlier production.
  await mkdir(directory).catch(error => {
    if (error.code === 'EEXIST') throw new Error('Choose a new output directory. This one already exists: ' + directory);
    throw error;
  });
  const projectPath = path.join(directory, 'song' + projectSuffix);
  const output = path.join(directory, 'karaoke.mp4');
  let projectSaved = false, readyToRender = false;
  try {
    if (!input) progress?.('Downloading song audio…');
    const source = input || await acquire(directory);
    const duration = await operations.probeAudio(source, ffmpegPath);
    if (duration > 3600) throw new Error('Choose song audio up to 60 minutes long.');
    if (!lyricInput) {
      progress?.('Finding and formatting lyrics…');
      lyricInput = await getLyrics({ ...request.lyricLookup, directory, artist, title, timing });
      validateLyrics(lyricInput, timing);
    }
    const { lines, singers, acquisition } = lyricInput;
    project.lyrics = lines;
    if (singers) project.singers = singers;
    if (timing === 'keep' && lines.every(line => line.startSeconds >= duration))
      throw new Error('The saved lyrics start after the song ends. Confirm that the files use the same recording.');

    progress?.('Separating stems…');
    const stemRoot = path.join(directory, 'stems');
    await mkdir(stemRoot);
    const result = await separate.run(source, stemRoot);
    const roles = Object.fromEntries(result.files.map(file => [file, result.roles?.[file] ?? separatedStemRole(file, separate.adapter)]));
    if (!Object.values(roles).includes('instrumental')) {
      throw new Error('The separator returned no instrumental or accompaniment. Choose a model that separates vocals from instruments.');
    }
    const withStems = await addProjectStems({ ...project, durationSeconds: duration }, result.files, {
      roles, probeAudio: operations.probeAudio, ffmpegPath,
    });
    project.durationSeconds = duration;
    project.stems = withStems.stems.map(stem => ({ ...stem,
      volume: stem.role === 'instrumental' ? 1 : stem.role === 'backing' ? backingVolume : 0,
    }));

    const saved = await saveProject(projectPath, project, { createOnly: true });
    projectSaved = true;
    let alignment;
    if (timing === 'align') {
      progress?.('Aligning the supplied lyrics…');
      const vocal = alignSource === 'original' ? null : project.stems.find(stem => stem.role === 'lead');
      const audioPath = vocal?.path ?? source;
      const input = { audioPath, language: align.language, lyrics: lines.map(line => line.text) };
      const result = align.smart ? await align.smart(input, lines, Boolean(vocal)) : await align.run(input);
      project.lyrics = applyForcedAlignment(lines, result.words, duration);
      const review = alignmentLinesToReview(project.lyrics, result.reviewLineIndexes);
      project.flaggedCueIds = review.map(index => project.lyrics[index].id);
      alignment = { audio: audioPath, alignedWords: result.words.length,
        ...(review.length ? { reviewLines: review.map(index => index + 1) } : {}),
        ...(result.repairedLineCount === undefined ? {} : { repairedLineCount: result.repairedLineCount }) };
      await saveProject(projectPath, project, { expectedRevision: projectRevision(saved) });
    }
    readyToRender = true;
    let delivery;
    if (renderPackage) {
      delivery = await renderPackage({ project, directory: path.join(directory, 'review'), ffmpegPath, videoOptions, progress, acquisition });
    } else {
      progress?.('Rendering karaoke video…');
      await render(project, videoOptions, ffmpegPath, output, false);
      delivery = { video: output };
    }
    return { project: projectPath, ...delivery, audio: source, stemsDirectory: result.outputDirectory, stems: project.stems,
      timing, ...(acquisition ? { lyricSource: acquisition } : {}), ...(alignment ? { alignment } : {}) };
  } catch (error) {
    const retry = !readyToRender ? 'lyrics align' : renderPackage ? 'export package' : 'export video';
    throw new Error(error.message + (projectSaved ? ' The project is saved at ' + projectPath + '. Retry with ' + retry + '.'
      : ' Files completed so far are in ' + directory + '.'), { cause: error });
  }
}
