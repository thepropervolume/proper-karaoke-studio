/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricLine } from '@thepropervolume/karaoke-core';

export const videoResolutions = {
  '720p': { label: '720p HD', width: 1280, height: 720 },
  '1080p': { label: '1080p Full HD', width: 1920, height: 1080 },
  '4k': { label: '4K UHD', width: 3840, height: 2160 },
} as const;

export const videoQualities = {
  standard: { label: 'Standard', crf: 23, preset: 'medium' },
  high: { label: 'High', crf: 18, preset: 'medium' },
  maximum: { label: 'Maximum', crf: 14, preset: 'slow' },
} as const;

export const maxLyricOffsetMs = 60_000;

export type VideoExportOptions = {
  resolution: keyof typeof videoResolutions;
  quality: keyof typeof videoQualities;
  lyricOffsetMs: number;
};

export const defaultVideoExportOptions: VideoExportOptions = { resolution: '4k', quality: 'high', lyricOffsetMs: 0 };

export function normalizeVideoExportOptions(value?: Partial<VideoExportOptions>): VideoExportOptions {
  const { resolution = defaultVideoExportOptions.resolution, quality = defaultVideoExportOptions.quality, lyricOffsetMs = 0 } = value ?? defaultVideoExportOptions;
  if (typeof resolution !== 'string' || !Object.hasOwn(videoResolutions, resolution)) throw new Error('Choose 720p, 1080p, or 4K video resolution.');
  if (typeof quality !== 'string' || !Object.hasOwn(videoQualities, quality)) throw new Error('Choose Standard, High, or Maximum video quality.');
  if (!Number.isInteger(lyricOffsetMs) || Math.abs(lyricOffsetMs) > maxLyricOffsetMs) {
    throw new Error('Enter a lyric offset between −60,000 and 60,000 milliseconds.');
  }
  return { resolution, quality, lyricOffsetMs };
}

export function offsetExportLyrics(lines: readonly LyricLine[], lyricOffsetMs: number): readonly LyricLine[] {
  if (!lyricOffsetMs) return lines;
  const delay = lyricOffsetMs / 1000;
  const shift = <T extends { startSeconds: number; endSeconds: number }>(cue: T): T => ({
    ...cue,
    startSeconds: Math.max(0, Math.round((cue.startSeconds + delay) * 1e6) / 1e6),
    endSeconds: Math.max(0, Math.round((cue.endSeconds + delay) * 1e6) / 1e6),
  });
  return lines.filter(cue => cue.endSeconds + delay > 0).map(cue => ({ ...shift(cue), words: cue.words.map(shift) }));
}
