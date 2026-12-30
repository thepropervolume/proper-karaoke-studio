/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { songMetadata } from '../domain/song-metadata.ts';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { toLrc } from '../domain/lyrics-formats.ts';
import { normalizeVideoPresentation } from '../domain/video-presentation.ts';
import { offsetExportLyrics } from '../domain/video-export-options.ts';
import operations from '../main/studio-operations.cjs';
import { renderProjectVideo } from './song-create.mjs';
import { exportProgress } from './export-progress.mjs';
import { exportSongThumbnail } from './song-thumbnail.mjs';

export function requirePackageTitle(project) {
  if (!normalizeVideoPresentation(project.videoPresentation).titleCard.enabled) {
    throw new Error('Enable a title card in Video Presentation to include its thumbnail in the package.');
  }
}

export async function exportSongPackage({ project, directory, ffmpegPath, videoOptions, progress, acquisition }) {
  requirePackageTitle(project);
  const lyrics = offsetExportLyrics(project.lyrics, videoOptions.lyricOffsetMs);
  if (!lyrics.some(line => line.text.trim() && line.endSeconds > line.startSeconds && line.startSeconds < project.durationSeconds)
      || !project.stems.some(stem => stem.role === 'instrumental' && stem.volume > 0)) {
    throw new Error('The review package needs timed lyrics and an audible instrumental stem.');
  }
  await mkdir(path.dirname(directory), { recursive: true });
  await mkdir(directory).catch(error => {
    if (error.code === 'EEXIST') throw new Error('Choose a new package directory. This one already exists: ' + directory, { cause: error });
    throw error;
  });
  const files = { video: 'karaoke.mp4', cdgPackage: 'karaoke.cdg.zip', lyrics: 'karaoke.enhanced.lrc', thumbnail: 'thumbnail.jpg' };
  const outputs = Object.fromEntries(Object.entries(files).map(([key, file]) => [key, path.join(directory, file)]));
  const manifestFile = path.join(directory, 'review.json');
  try {
    progress?.('Rendering karaoke video…');
    await renderProjectVideo(project, videoOptions, ffmpegPath, outputs.video, false, progress);
    progress?.('Packaging CD+G and MP3…');
    await operations.exportCdgPackage({ ...songMetadata(project), videoPresentation: project.videoPresentation, duration: project.durationSeconds, title: project.title, artist: project.artist,
      lyrics, lyricStyle: project.lyricStyle, singers: project.singers, stems: project.stems, ffmpegPath,
      baseName: [project.artist, project.title].filter(Boolean).join(' - '),
      customFontPath: project.lyricStyle?.font === 'custom' ? project.lyricStyle.customFont?.path : undefined,
    }, outputs.cdgPackage, false, exportProgress(progress));
    await operations.writeOutput(outputs.lyrics, false, target => writeFile(target, toLrc(project.title, project.artist, lyrics, project), 'utf8'));
    progress?.('Saving the title card thumbnail…');
    const thumbnail = await exportSongThumbnail(project, outputs.video, outputs.thumbnail, videoOptions, ffmpegPath);
    const flaggedIds = new Set(project.flaggedCueIds ?? []);
    const reviewCues = project.lyrics.flatMap((line, index) => flaggedIds.has(line.id)
      ? [{ number: index + 1, id: line.id, text: line.text, startSeconds: line.startSeconds }] : []);
    const cdgDelay = operations.cdgCountIn({ ...project, lyrics, duration: project.durationSeconds })?.delay ?? 0;
    const review = { ...songMetadata(project), status: 'needs-review', title: project.title, artist: project.artist, outputs: files, reviewCues,
      ...(acquisition ? { lyricSource: { mode: acquisition.mode, provider: acquisition.provider, warnings: acquisition.warnings } } : {}),
      timing: { lyricOffsetMs: videoOptions.lyricOffsetMs, videoAudioStartsAtSeconds: thumbnail.videoAudioStartsAtSeconds,
        companionClock: 'song', ...(cdgDelay && { cdgAudioStartsAtSeconds: cdgDelay }), thumbnailTimeSeconds: thumbnail.timeSeconds },
      backingStemsInMix: project.stems.filter(stem => stem.role === 'backing' && stem.volume > 0).length,
      wordTimedCues: lyrics.filter(line => line.words.length).length };
    // The manifest only appears after every deliverable is present and still asks for human review.
    await operations.writeOutput(manifestFile, false, target => writeFile(target, JSON.stringify(review, null, 2) + '\n', 'utf8'));
    return { ...outputs, manifest: manifestFile, status: review.status, reviewCues };
  } catch (error) {
    throw new Error(error.message + ' Check the completed files in ' + directory + ' or retry into a fresh package directory.', { cause: error });
  }
}
