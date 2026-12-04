export const maxBrandColors = 15;

export type BrandPalette = { colors: string[] };

export const defaultBrandPalette: BrandPalette = { colors: ['#601ce9', '#d5167a', '#007bff', '#0eb7ff', '#19102d', '#fffff3'] };

export function normalizeHexColor(value: unknown, alpha = false): string | undefined {
  const pattern = alpha ? /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i : /^#[0-9a-f]{6}$/i;
  return typeof value === 'string' && pattern.test(value) ? value.toLowerCase() : undefined;
}

export function normalizeBrandPalette(input?: Partial<BrandPalette> | null): BrandPalette {
  if (!Array.isArray(input?.colors)) return { colors: [...defaultBrandPalette.colors] };
  return { colors: input.colors.flatMap(value => {
    const color = normalizeHexColor(value);
    return color ? [color] : [];
  }).slice(0, maxBrandColors) };
}
