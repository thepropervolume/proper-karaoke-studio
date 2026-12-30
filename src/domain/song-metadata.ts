/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
export type SongMetadata = {
  bpm?: number;
  key?: string;
  djCode?: string;
  trackNumber?: string;
  studio?: string;
};

const fields = [
  ['key', 'key', 'Key', 24],
  ['djCode', 'dj-code', 'DJ code', 64],
  ['trackNumber', 'track', 'Track number', 32],
  ['studio', 'studio', 'Studio', 160],
] as const;

// Pick only public fields. Never spread project/media paths into exported tags.
export function songMetadata(value: SongMetadata = {}): SongMetadata {
  const tags: SongMetadata = {};
  if (value.bpm != null) {
    if (!Number.isFinite(value.bpm) || value.bpm <= 0 || value.bpm > 999) {
      throw new Error('Tempo must be above 0 and at most 999 BPM.');
    }
    tags.bpm = value.bpm;
  }
  for (const [field, , label, limit] of fields) {
    const text = value[field];
    if (text == null || text === '') continue;
    if (typeof text !== 'string' || text.length > limit || /[\x00-\x1f\x7f]/.test(text)) {
      throw new Error(label + ' must be a single line of up to ' + limit + ' characters.');
    }
    if (text.trim()) tags[field] = text.trim();
  }
  return tags;
}

export function metadataFromOptions(options: Record<string, string>, current: SongMetadata = {}): SongMetadata {
  const next = songMetadata(current);
  const mapping = { bpm: 'bpm', key: 'key', djCode: 'dj-code', trackNumber: 'track-number', studio: 'studio' } as const;
  for (const field of Object.keys(mapping) as (keyof SongMetadata)[]) {
    const value = options[mapping[field]];
    if (value == null) continue;
    if (!value.trim()) delete next[field];
    else if (field === 'bpm') next.bpm = Number(value);
    else next[field] = value;
  }
  try { return songMetadata(next); }
  catch (error) { throw Object.assign(error as Error, { exitCode: 2 }); }
}

export function lrcMetadata(value: SongMetadata) {
  const tags = songMetadata(value);
  const line = (name: string, text?: string | number) => text == null ? ''
    : '[' + name + ':' + String(text).replaceAll('\\', '\\\\').replaceAll(']', '\\]') + ']\n';
  return line('bpm', tags.bpm) + fields.map(([field, name]) => line(name, tags[field])).join('');
}

export function readLrcMetadata(text: string): SongMetadata {
  const values: SongMetadata = {};
  for (const [, name, raw] of text.matchAll(/^\[(bpm|key|dj-code|track|studio):([^\r\n]*)\]\s*$/gim)) {
    const value = raw.replace(/\\([\\\]])/g, '$1');
    const field = fields.find(([, tag]) => tag === name.toLowerCase())?.[0];
    try {
      Object.assign(values, songMetadata(field ? { [field]: value } : { bpm: Number(value) }));
    } catch { /* Ignore malformed optional third-party tags without losing timed lyrics. */ }
  }
  return values;
}

export function mediaMetadata(value: SongMetadata, kind: 'mp3' | 'mp4'): string[] {
  const tags = songMetadata(value);
  const args: string[] = [];
  const tag = (name: string, text?: string | number) => {
    if (text != null) args.push('-metadata', name + '=' + text);
  };
  tag(kind === 'mp3' ? 'TBPM' : 'bpm', tags.bpm);
  tag(kind === 'mp3' ? 'TKEY' : 'key', tags.key);
  tag('dj_code', tags.djCode);
  tag('track', tags.trackNumber);
  tag('studio', tags.studio);
  return args;
}
