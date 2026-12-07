import type { LyricStyle } from './lyric-style';
import type { BrandPalette } from './brand-palette';
import type { TitleCardStyle } from './video-presentation';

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
