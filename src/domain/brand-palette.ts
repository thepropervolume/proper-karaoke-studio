export const maxBrandColors = 15;

export type BrandPalette = { colors: string[] };

export const defaultBrandPalette: BrandPalette = { colors: ['#601ce9', '#d5167a', '#007bff', '#0eb7ff', '#19102d', '#fffff3'] };

export function normalizeHexColor(value: unknown, alpha = false): string | undefined {
  const pattern = alpha ? /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i : /^#[0-9a-f]{6}$/i;
  return typeof value === 'string' && pattern.test(value) ? value.toLowerCase() : undefined;
}

export function hexColorOpacity(color: string): number {
  return color.length === 9 ? Number.parseInt(color.slice(7), 16) / 255 : 1;
}

/** Video and CD+G use an opaque black base even when the authored ink has alpha. */
export function hexColorOverBlack(color: string): string {
  const opacity = hexColorOpacity(color);
  return '#' + [1, 3, 5].map(offset => Math.round(Number.parseInt(color.slice(offset, offset + 2), 16) * opacity)
    .toString(16).padStart(2, '0')).join('');
}

export function normalizeBrandPalette(input?: Partial<BrandPalette> | null): BrandPalette {
  if (!Array.isArray(input?.colors)) return { colors: [...defaultBrandPalette.colors] };
  return { colors: input.colors.flatMap(value => {
    const color = normalizeHexColor(value, true);
    return color ? [color] : [];
  }).slice(0, maxBrandColors) };
}
