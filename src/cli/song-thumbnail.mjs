/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { offsetExportLyrics } from '../domain/video-export-options.ts';
import { TITLE_BACKGROUND_EXTENSIONS, videoPresentationAssets } from '../domain/video-presentation.ts';
import { videoScenes } from '../domain/video-scene-transitions.ts';
import operations from '../main/studio-operations.cjs';
import videoExport from '../main/video-export.cjs';

const run = promisify(execFile);
const videoTypes = new Set(['.mp4']);
const presentationTypes = new Set([...operations.LOGO_EXTENSIONS, ...TITLE_BACKGROUND_EXTENSIONS]);
const titleScenes = ['openingTitle', 'closingTitle'];
// The compositor uses a 30 fps output clock and this same boundary rounding.
const frameRate = 30;
const frameAt = seconds => Math.ceil(seconds * frameRate - 1e-7);

export function titleThumbnailFrame(timeline, presentation) {
  const scenes = videoScenes(timeline, presentation);
  for (const kind of titleScenes) {
    const index = scenes.findIndex(scene => scene.kind === kind);
    if (index === -1) continue;
    const scene = scenes[index];
    const from = Math.max(scene.start, scene.entrance?.end ?? 0, scenes[index - 1]?.visibleEnd ?? 0);
    const to = Math.min(scene.end, scenes[index + 1]?.visibleStart ?? timeline.duration);
    const first = frameAt(from), last = frameAt(to) - 1;
    if (first <= last) return { scene: kind, timeSeconds: Math.floor((first + last) / 2) / frameRate };
  }
  throw new Error('Enable an opening or closing title screen with time between its transitions to export a thumbnail.');
}

export async function exportSongThumbnail(project, videoPath, destination, videoOptions = {}, ffmpegPath = 'ffmpeg', overwrite = false) {
  const output = path.resolve(destination);
  if (!/\.jpe?g$/i.test(output)) throw new Error('Choose a .jpg or .jpeg thumbnail output.');
  const video = await operations.localFile(path.resolve(videoPath), videoTypes);
  const input = { ...project, lyrics: offsetExportLyrics(project.lyrics, videoOptions.lyricOffsetMs ?? 0) };
  const { presentation, timeline } = await videoExport.readVideoPresentation(input, project.durationSeconds,
    (kind, asset) => operations.localFile(asset, kind === 'openingAudio' ? operations.AUDIO_EXTENSIONS : presentationTypes),
    file => operations.probeVideoAnimation(file, ffmpegPath));
  const { scene, timeSeconds } = titleThumbnailFrame(timeline, presentation);
  const comparable = file => process.platform === 'win32' ? file.toLowerCase() : file;
  const target = comparable(await realpath(output).catch(() => output));
  for (const source of [video, project.backgroundPath, ...videoPresentationAssets(presentation)].filter(Boolean)) {
    if (target === comparable(await realpath(source).catch(() => source))) {
      throw new Error('Choose a thumbnail output different from the video, backdrop, and logo files.');
    }
  }

  await operations.writeOutput(output, overwrite, async temporary => {
    try {
      // Seek just before the exact 30 fps timestamp to allow for encoder time-base rounding.
      await run(ffmpegPath, ['-v', 'error', '-nostdin', '-y', '-ss', videoExport.decimal(Math.max(0, timeSeconds - .00001)),
        '-i', video, '-map', '0:v:0', '-an', '-frames:v', '1', '-vf',
        'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1',
        '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2', '-update', '1', temporary],
      { windowsHide: true, maxBuffer: 32000 });
    } catch (error) {
      throw new Error('FFmpeg could not extract the title thumbnail. ' + (error.stderr?.trim() || error.code || 'Check the rendered video.'));
    }
    if (!await stat(temporary).then(info => info.size > 0, () => false)) {
      throw new Error('The rendered video is too short to contain the selected title frame.');
    }
  });
  return { output, timeSeconds, scene, videoAudioStartsAtSeconds: timeline.audioStart };
}
