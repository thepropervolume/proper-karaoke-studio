export const singerSlots = [1, 2, 3, 4] as const;
export type LyricSinger = typeof singerSlots[number];
export type StudioSinger = { name: string; color: string };

const defaultSingerColors = ['#0eb7ff', '#ff9d32', '#9b72ff', '#5ed182'];

export function normalizeSinger(value: unknown): LyricSinger | undefined {
  return singerSlots.find(slot => slot === value);
}

export function getLyricSinger(line: { singer?: LyricSinger }): LyricSinger {
  return normalizeSinger(line.singer) ?? 1;
}

function singerSettings(value: unknown): Partial<StudioSinger> | undefined {
  return value != null && typeof value === 'object' ? value as Partial<StudioSinger> : undefined;
}

function singerColor(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
}

export function getStudioSinger(slot: LyricSinger, singers: readonly unknown[] | undefined, highlightColor: string): StudioSinger {
  const singer = singerSettings(singers?.[slot - 1]);
  const name = typeof singer?.name === 'string' ? singer.name.trim() : '';
  const primary = singerColor(singerSettings(singers?.[0])?.color) ?? highlightColor.slice(0, 7).toLowerCase();
  const color = singerColor(singer?.color) ?? (slot === 1 ? primary : defaultSingerColors.filter(color => color !== primary)[slot - 2]);
  return { name: name || `Singer ${slot}`, color };
}

// Unconfigured slots inherit defaults at render time, including the current lyric highlight for Singer 1.
export function normalizeSingers(value: unknown, highlightColor: string): StudioSinger[] {
  return Array.isArray(value) ? singerSlots.slice(0, value.length).map(slot => getStudioSinger(slot, value, highlightColor)) : [];
}

export function activeSingerCount(lines: readonly { singer?: LyricSinger }[], singers?: readonly StudioSinger[]): LyricSinger {
  for (const slot of [4, 3, 2] as const) {
    if ((singers?.length ?? 0) >= slot || lines.some(line => line.singer === slot)) return slot;
  }
  return 1;
}
