/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { projectSuffix } from '../domain/project-filename.mjs';
import { applyForcedAlignment } from '../domain/forced-alignment.ts';
import { projectSchema, saveProject } from '../domain/project-file.mjs';
import { separatedStemRole } from '../domain/separated-stem-role.ts';
import operations from '../main/studio-operations.cjs';
import { addProjectStems } from './project-commands.mjs';
import { suppliedLyrics } from './standalone-lyrics.mjs';

export async function renderProjectVideo(project, videoOptions, ffmpegPath, destination, overwrite) {
  return operations.exportVideo({
    ...videoOptions,
    title: project.title, artist: project.artist, duration: project.durationSeconds, stems: project.stems,
    backgroundPath: project.backgroundPath, backgroundLoop: project.backgroundLoop, backgroundColor: project.lyricStyle?.backgroundColor,
    cdgPath: project.lyrics.length ? null : project.importedCdg,
    ffmpegPath, lyrics: project.lyrics, lyricStyle: project.lyricStyle, singers: project.singers, videoPresentation: project.videoPresentation,
  }, destination, overwrite);
}

export async function createSong(request, { acquire, separate, align, styleProject, progress, render = renderProjectVideo }) {
  const { directory, title, artist, audio, lyricFile, timing, videoOptions, ffmpegPath, alignSource, backingVolume } = request;
  const { lines, singers } = await suppliedLyrics(lyricFile, timing === 'keep');
  if (!lines.length || lines.some(line => !line.text.trim())) throw new Error('Provide a lyric file with nonempty lyric lines.');
  if (timing === 'keep' && !lines.some(line => line.endSeconds > line.startSeconds))
    throw new Error('The lyric file does not contain usable timings. Choose --timing align.');
  if (timing === 'align' && (lines.length > 500 || lines.some(line => line.text.length > 2000)
      || Buffer.byteLength(JSON.stringify(lines.map(line => line.text))) > 256 * 1024))
    throw new Error('Provide up to 500 nonempty lyric lines (maximum 256 KB total).');
  const project = await styleProject({ schema: projectSchema, version: 1, durationSeconds: 0, title, artist,
    lyrics: lines, stems: [], backgroundPath: request.backgroundPath, backgroundLoop: request.backgroundLoop,
    ...(singers ? { singers } : {}) });
  const input = audio && await operations.localFile(audio, operations.AUDIO_EXTENSIONS);
  await mkdir(path.dirname(directory), { recursive: true });
  // Reserve a fresh directory before expensive jobs. Never replace an earlier production.
  await mkdir(directory).catch(error => {
    if (error.code === 'EEXIST') throw new Error('Choose a new output directory. This one already exists: ' + directory);
    throw error;
  });
  const projectPath = path.join(directory, 'song' + projectSuffix);
  const output = path.join(directory, 'karaoke.mp4');
  let projectSaved = false;
  try {
    if (!input) progress?.('Downloading song audio…');
    const source = input || await acquire(directory);
    const duration = await operations.probeAudio(source, ffmpegPath);
    if (duration > 3600) throw new Error('Choose song audio up to 60 minutes long.');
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

    let alignment;
    if (timing === 'align') {
      progress?.('Aligning the supplied lyrics…');
      const vocal = alignSource === 'original' ? null : project.stems.find(stem => stem.role === 'lead');
      const audioPath = vocal?.path ?? source;
      const result = await align.run({ audioPath, language: align.language, lyrics: lines.map(line => line.text) });
      project.lyrics = applyForcedAlignment(lines, result.words, duration);
      alignment = { audio: audioPath, alignedWords: result.words.length,
        ...(result.reviewLineIndexes?.length ? { reviewLines: result.reviewLineIndexes.map(index => index + 1) } : {}) };
    }
    await saveProject(projectPath, project, { createOnly: true });
    projectSaved = true;
    progress?.('Rendering karaoke video…');
    await render(project, videoOptions, ffmpegPath, output, false);
    return { project: projectPath, video: output, audio: source, stemsDirectory: result.outputDirectory, stems: project.stems,
      timing, ...(alignment ? { alignment } : {}) };
  } catch (error) {
    throw new Error(error.message + (projectSaved ? ' The project is saved at ' + projectPath + '. Retry with export video.'
      : ' Files completed so far are in ' + directory + '.'), { cause: error });
  }
}
