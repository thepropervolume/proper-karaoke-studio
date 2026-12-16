import { normalizeHexColor } from './brand-palette';

export const singerSlots = [1, 2, 3, 4] as const;
export type LyricSinger = typeof singerSlots[number];
export type StudioSinger = { name: string; color: string };
export type SingerAppearance = { color?: string; upcomingColor?: string };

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

export function normalizeSingerColors(value: unknown): (SingerAppearance | null)[] | undefined {
  if (!Array.isArray(value)) return;
  const colors = singerSlots.slice(0, value.length).map(slot => {
    const entry = value[slot - 1];
    const color = normalizeHexColor(entry?.color, true);
    const upcomingColor = normalizeHexColor(entry?.upcomingColor, true);
    return color || upcomingColor ? { ...(color ? { color } : {}), ...(upcomingColor ? { upcomingColor } : {}) } : null;
  });
  // A null slot uses the computed colors. Trailing slots don't need a record.
  return colors.slice(0, colors.reduce((last, entry, index) => entry ? index + 1 : last, 0));
}

export function getStudioSinger(slot: LyricSinger, singers: readonly unknown[] | undefined, highlightColor: string,
  colors?: readonly (SingerAppearance | null)[]): StudioSinger {
  const singer = singerSettings(singers?.[slot - 1]);
  const name = typeof singer?.name === 'string' ? singer.name.trim() : '';
  const stored = (index: number) => normalizeHexColor(colors === undefined ? singerSettings(singers?.[index])?.color : colors[index]?.color, true);
  const primary = stored(0) ?? highlightColor.toLowerCase();
  const color = stored(slot - 1) ?? (slot === 1 ? primary : defaultSingerColors.filter(color => color !== primary.slice(0, 7))[slot - 2]);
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
