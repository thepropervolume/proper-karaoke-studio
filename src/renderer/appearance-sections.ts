export type LyricAppearanceSection = 'lyricStyle' | 'singerColors' | 'backdrop' | 'progress' | 'leadIn' | 'countdown' | 'brandPalette';
export type VideoPresentationSection = 'title' | 'titleText' | 'titleBackground' | 'titleFooter' | 'titleTransitions'
  | 'logo' | 'openingAudio' | 'openingAnimation' | 'closingAnimation' | 'preview';
export type AppearanceSectionId = LyricAppearanceSection | VideoPresentationSection;
export type AppearancePreviewMode = 'full' | 'title' | 'openingAnimation' | 'closingAnimation' | 'progress' | 'leadIn' | 'countdown';

const sectionLabels: Record<AppearanceSectionId, string> = {
  lyricStyle: 'Typography & Colors',
  singerColors: 'Singer Colors',
  backdrop: 'Backdrop',
  progress: 'Song Progress Bar',
  leadIn: 'Lead-In Cue',
  countdown: 'Countdown Bar',
  brandPalette: 'Brand Color Palette',
  title: 'Title Screens',
  titleText: 'Title Text Style & Layout',
  titleBackground: 'Title Screen Background',
  titleFooter: 'Title Footer',
  titleTransitions: 'Title Transitions',
  logo: 'Overlay Logo',
  openingAnimation: 'Opening Animation',
  openingAudio: 'Opening Audio & Count-In',
  closingAnimation: 'Closing Animation',
  preview: 'Preview Video',
};

export function appearanceSectionLabel(section: AppearanceSectionId | null): string {
  return section ? sectionLabels[section] : '';
}

export function appearancePreviewMode(section: AppearanceSectionId | null): AppearancePreviewMode | undefined {
  switch (section) {
    case 'title':
    case 'titleText':
    case 'titleBackground':
    case 'titleFooter':
    case 'titleTransitions':
      return 'title';
    case 'openingAnimation':
    case 'closingAnimation':
    case 'progress':
    case 'leadIn':
    case 'countdown':
      return section;
    case 'openingAudio':
    case 'preview':
      return 'full';
  }
}
