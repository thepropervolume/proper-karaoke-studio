import { normalizeLyricStyle, type LyricStyle } from './lyric-style';
import type { BrandPalette } from './brand-palette';
import { normalizeTitleCard, type TitleCardStyle } from './video-presentation';

export type AppearanceBundle = { lyrics?: LyricStyle; title?: Omit<TitleCardStyle, 'title' | 'subtitle'> };
export type AppearanceSection = keyof AppearanceBundle;
export type AppearanceTransferSelection = { sections?: AppearanceSection[]; fonts?: AppearanceSection[] };
export type AppearanceImportReview = {
  name: string;
  sections: AppearanceSection[];
  fonts: AppearanceSection[];
  revision: string;
};
export type AppearanceStyles = {
  appearance: AppearanceBundle;
  lyrics: LyricStyle;
  title: NonNullable<AppearanceBundle['title']>;
  palette: BrandPalette;
};
export type AppearanceKind = keyof AppearanceStyles;
export type AppearancePreset<K extends AppearanceKind> = {
  id: string;
  name: string;
  style: AppearanceStyles[K];
};
export type AppearanceLibrary<K extends AppearanceKind> = {
  defaultStyle: AppearanceStyles[K];
  presets: AppearancePreset<K>[];
};

/** Ignore the project association when comparing a named preset with editor settings. */
export function appearanceChanged(saved: AppearanceBundle, current: AppearanceBundle): boolean {
  const lyrics = (style: AppearanceBundle['lyrics']) => {
    const { presetName: _name, ...visuals } = normalizeLyricStyle(style);
    return visuals;
  };
  return Boolean(
    saved.lyrics && JSON.stringify(lyrics(saved.lyrics)) !== JSON.stringify(lyrics(current.lyrics)) ||
    saved.title && JSON.stringify(normalizeTitleCard(saved.title)) !== JSON.stringify(normalizeTitleCard(current.title))
  );
}
