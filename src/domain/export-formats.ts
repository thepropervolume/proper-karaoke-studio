/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
export const exportFormats = {
  mp4: { title: 'Karaoke Video', suffix: 'mp4', label: 'MP4', hint: 'Mixed audio and lyrics with your video presentation' },
  cdg: { title: 'CD+G Graphics', suffix: 'cdg', label: 'CD+G', hint: 'Graphics from editable lyric cues' },
  mp3g: { title: 'MP3+G', suffix: 'cdg.zip', label: 'MP3+G', hint: 'ZIP with a matched CD+G and MP3 pair' },
  tpvkit: { title: 'TPV Kit', suffix: 'tpvkit', label: 'TPV Kit', hint: 'Portable project with stems, media and lyric cues' },
  lrc: { title: 'Enhanced LRC', suffix: 'lrc', label: 'LRC', hint: 'Lyrics with word timing and song information' },
  srt: { title: 'SRT', suffix: 'srt', label: 'SRT', hint: 'Subtitles with line timing' },
  json: { title: 'JSON', suffix: 'json', label: 'JSON', hint: 'Structured lyric data' },
  'original-cdg': { title: 'Original CD+G', suffix: 'original.cdg', label: 'Original CD+G', hint: 'Unchanged copy of the imported graphics' },
} as const;

export type ExportFormat = keyof typeof exportFormats;
export type ExportProgress = {
  format: ExportFormat;
  index: number;
  total: number;
  fraction?: number;
  phase: string;
  state: 'running' | 'complete' | 'failed';
};

export function checkFormats(formats: unknown): asserts formats is ExportFormat[] {
  if (!Array.isArray(formats) || !formats.length || formats.some(item => typeof item !== 'string' || !Object.hasOwn(exportFormats, item))) {
    throw new Error('Choose one or more formats from ' + Object.keys(exportFormats).join(', ') + '.');
  }
  if (new Set(formats).size !== formats.length) throw new Error('Select each format only once.');
}
