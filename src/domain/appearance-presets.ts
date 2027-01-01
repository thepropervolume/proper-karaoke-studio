import { productionSections, type ProductionSettings } from './production-settings';
import type { OpeningAudio } from './opening-audio';
import { normalizeLyricStyle, type LyricStyle } from './lyric-style';
import { normalizeBrandPalette, type BrandPalette } from './brand-palette';
import { normalizeTitleCard, normalizeVideoPresentation, type TitleCardStyle, type VideoAnimation, type VideoLogo } from './video-presentation';

export const appearanceFontSections = ['lyrics', 'title'] as const;
export const appearanceSections = [...appearanceFontSections, 'backdrop', 'logo', 'openingAnimation', 'closingAnimation', 'openingAudio', 'palette', ...productionSections] as const;
export type AppearanceSection = typeof appearanceSections[number];
export type AppearanceFontSection = typeof appearanceFontSections[number];
export type AppearanceBackdrop = { backgroundPath: string | null; backgroundLoop: boolean };
export type AppearanceBundle = ProductionSettings & {
  lyrics?: LyricStyle;
  title?: Omit<TitleCardStyle, 'title' | 'subtitle'>;
  backdrop?: AppearanceBackdrop;
  logo?: VideoLogo;
  openingAnimation?: VideoAnimation;
  openingAudio?: OpeningAudio;
  closingAnimation?: VideoAnimation;
  palette?: BrandPalette;
};
export type AppearanceTransferSelection = { sections?: AppearanceSection[]; fonts?: AppearanceFontSection[]; includeMedia?: boolean };
export type AppearanceImportReview = {
  name: string;
  sections: AppearanceSection[];
  fonts: AppearanceFontSection[];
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

function normalizedSections(value: AppearanceBundle): AppearanceBundle {
  const { presetName: _name, ...lyrics } = normalizeLyricStyle(value.lyrics);
  const { title: _song, subtitle: _artist, ...title } = normalizeTitleCard(value.title);
  const { logo, openingAnimation, closingAnimation, openingAudio } = normalizeVideoPresentation(value);
  const backdrop = { backgroundPath: value.backdrop?.backgroundPath ?? null, backgroundLoop: value.backdrop?.backgroundLoop !== false };
  return { ...value, lyrics, title, backdrop, logo, openingAnimation, closingAnimation, openingAudio, palette: normalizeBrandPalette(value.palette) };
}

/** Compare saved sections while keeping song metadata and the preset association out of the comparison. */
export function appearanceChanged(saved: AppearanceBundle, current: AppearanceBundle): boolean {
  const before = normalizedSections(saved);
  const after = normalizedSections(current);
  if (saved.lyrics?.singerColors === undefined) delete after.lyrics!.singerColors;
  return appearanceSections.some(section => saved[section] !== undefined
    && JSON.stringify(before[section]) !== JSON.stringify(after[section]));
}
