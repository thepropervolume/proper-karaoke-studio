/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricLine } from '@thepropervolume/karaoke-core';
import { countInBeat, openingAudioExtensions, type CountIn, type OpeningAudio } from './opening-audio';
import { normalizeHexColor } from './brand-palette';
import { layoutLyrics, lyricFonts, lyricFrames, normalizeLyricStyle, timedBar, type CustomLyricFont, type LyricStyle } from './lyric-style';

export const videoTransitions = ['cut', 'fade', 'cross-dissolve', 'slide-left', 'slide-right'] as const;
export type VideoTransition = typeof videoTransitions[number];
type VideoTransitions = { enter: VideoTransition; exit: VideoTransition; transitionDuration: number };

export const logoCorners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type VideoLogo = {
  path: string | null; corner: typeof logoCorners[number];
  width: number; marginX: number; marginY: number; opacity: number;
  showOnAnimations: boolean;
};
export const logoMarginLimit = 30;
export type TitleCardStyle = VideoTransitions & {
  enabled: boolean; placement: 'opening' | 'closing' | 'both'; duration: number;
  autoDuration: boolean; minDuration: number; maxDuration: number;
  title: string; subtitle: string; showTempoKey: boolean; font: 'lyrics' | keyof typeof lyricFonts;
  titleSize: number; subtitleSize: number; textColor: string; subtitleColor: string;
  footer: string; footerFont: 'lyrics' | keyof typeof lyricFonts | 'custom';
  footerCustomFont?: CustomLyricFont; footerSize: number; footerColor: string;
  backgroundSource: 'song' | 'custom' | 'solid'; backgroundPath: string | null;
  backgroundLoop: boolean; backgroundColor: string; backgroundOpacity: number;
  allCaps: boolean; align: 'left' | 'center' | 'right'; vertical: number;
};
export type VideoAnimation = VideoTransitions & {
  path: string | null; duration: number; speed: number; muted: boolean;
  autoSpeed: boolean; minSpeed: number; maxSpeed: number;
};
export type VideoPresentation = {
  openingAudio: OpeningAudio;
  logo: VideoLogo; titleCard: TitleCardStyle; openingAnimation: VideoAnimation; closingAnimation: VideoAnimation;
};

export const defaultTitleCard: TitleCardStyle = {
  enabled: false, placement: 'both', duration: 5, enter: 'fade', exit: 'fade', transitionDuration: .35,
  autoDuration: false, minDuration: 2, maxDuration: 4,
  title: '', subtitle: '', showTempoKey: false, font: 'lyrics', titleSize: 116, subtitleSize: 58,
  textColor: '#ffffff', subtitleColor: '#d6bbff',
  footer: '', footerFont: 'serif', footerSize: 36, footerColor: '#ffffff',
  backgroundSource: 'song', backgroundPath: null, backgroundLoop: true, backgroundColor: '#000000', backgroundOpacity: .4,
  allCaps: false,
  align: 'center', vertical: 50,
};
export const defaultVideoPresentation: VideoPresentation = {
  logo: { path: null, corner: 'bottom-right', width: 16, marginX: 3, marginY: 4, opacity: 1, showOnAnimations: false },
  titleCard: defaultTitleCard,
  openingAudio: { path: null, overlapSong: true, fourClicks: false },
  openingAnimation: { path: null, duration: 0, speed: 1, autoSpeed: false, minSpeed: 1, maxSpeed: 2, muted: true, enter: 'cut', exit: 'fade', transitionDuration: .35 },
  closingAnimation: { path: null, duration: 0, speed: 1, autoSpeed: false, minSpeed: 1, maxSpeed: 2, muted: true, enter: 'fade', exit: 'fade', transitionDuration: .35 },
};

export const VIDEO_ANIMATION_EXTENSIONS = ['.mp4', '.webm'] as const;
const videoImageExtensions = ['.png', '.jpg', '.jpeg', '.webp'] as const;
export const VIDEO_LOGO_EXTENSIONS = [...videoImageExtensions, '.svg'] as const;
export const TITLE_BACKGROUND_EXTENSIONS = [...videoImageExtensions, ...VIDEO_ANIMATION_EXTENSIONS, '.gif'] as const;
const choice = <T extends string>(value: unknown, values: readonly T[], fallback: T): T =>
  values.includes(value as T) ? value as T : fallback;
const numeric = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const color = (value: unknown, fallback: string) =>
  normalizeHexColor(value, true) ?? fallback;
const titleText = (value: unknown) => typeof value === 'string' ? value.slice(0, 200) : '';

function assetPath(value: unknown, extensions: readonly string[]) {
  if (typeof value !== 'string' || value.length > 8192 || /[\x00-\x1f]/.test(value)) return null;
  return extensions.includes(/\.[^.\\/]+$/.exec(value)?.[0].toLowerCase() ?? '') ? value : null;
}

function normalizeTransitions(value: Partial<VideoTransitions> | undefined, defaults: VideoTransitions): VideoTransitions {
  return {
    enter: choice(value?.enter, videoTransitions, defaults.enter),
    exit: choice(value?.exit, videoTransitions, defaults.exit),
    transitionDuration: numeric(value?.transitionDuration, defaults.transitionDuration, 0, 5),
  };
}

export function normalizeTitleCard(value?: Partial<TitleCardStyle> | null): TitleCardStyle {
  const defaults = defaultTitleCard;
  const minDuration = numeric(value?.minDuration, defaults.minDuration, 1, 60);
  const customFont = value?.footerFont === 'custom'
    ? normalizeLyricStyle({ font: 'custom', customFont: value.footerCustomFont }).customFont : undefined;
  const tint = value?.backgroundColor;
  const rgbaTint = typeof tint === 'string' && /^#[0-9a-f]{8}$/i.test(tint);
  // Older title colors were always opaque. A new card starts with an inherited backdrop and a tint.
  const opacity = rgbaTint ? 1
    : value?.backgroundSource === undefined && tint !== undefined ? 1 : defaults.backgroundOpacity;
  return {
    enabled: value?.enabled === true, placement: choice(value?.placement, ['opening', 'closing', 'both'], defaults.placement),
    duration: numeric(value?.duration, defaults.duration, 1, 60), ...normalizeTransitions(value ?? undefined, defaults),
    autoDuration: value?.autoDuration === true, minDuration,
    maxDuration: Math.max(minDuration, numeric(value?.maxDuration, defaults.maxDuration, 1, 60)),
    title: titleText(value?.title), subtitle: titleText(value?.subtitle), showTempoKey: value?.showTempoKey === true,
    font: choice(value?.font, ['lyrics', 'sans', 'serif', 'mono'], defaults.font),
    titleSize: numeric(value?.titleSize, defaults.titleSize, 24, 250),
    subtitleSize: numeric(value?.subtitleSize, defaults.subtitleSize, 14, 150),
    textColor: color(value?.textColor, defaults.textColor), subtitleColor: color(value?.subtitleColor, defaults.subtitleColor),
    footer: titleText(value?.footer),
    footerFont: customFont ? 'custom' : choice(value?.footerFont, ['lyrics', 'sans', 'serif', 'mono'], 'serif'),
    ...(customFont ? { footerCustomFont: customFont } : {}),
    footerSize: numeric(value?.footerSize, defaults.footerSize, 14, 100), footerColor: color(value?.footerColor, defaults.footerColor),
    backgroundSource: choice(value?.backgroundSource, ['song', 'custom', 'solid'], defaults.backgroundSource),
    backgroundPath: assetPath(value?.backgroundPath, TITLE_BACKGROUND_EXTENSIONS), backgroundLoop: value?.backgroundLoop !== false,
    backgroundColor: color(tint, defaults.backgroundColor),
    backgroundOpacity: numeric(value?.backgroundOpacity, opacity, 0, 1),
    allCaps: value?.allCaps === true, align: choice(value?.align, ['left', 'center', 'right'], defaults.align),
    vertical: numeric(value?.vertical, defaults.vertical, 15, 85),
  };
}

type PresentationInput = {
  titleCard?: Partial<TitleCardStyle>; logo?: Partial<VideoLogo> & { offsetX?: number; offsetY?: number };
  openingAudio?: Partial<OpeningAudio>;
  openingAnimation?: Partial<VideoAnimation>; closingAnimation?: Partial<VideoAnimation>;
};

export function normalizeVideoPresentation(input?: PresentationInput | null): VideoPresentation {
  const normalizeAnimation = (value: Partial<VideoAnimation> | undefined, defaults: VideoAnimation): VideoAnimation => {
    const minSpeed = numeric(value?.minSpeed, defaults.minSpeed, .25, 4);
    return {
      path: assetPath(value?.path, VIDEO_ANIMATION_EXTENSIONS), duration: numeric(value?.duration, 0, 0, 300),
      speed: numeric(value?.speed, 1, .25, 4), muted: value?.muted !== false, ...normalizeTransitions(value, defaults),
      autoSpeed: value?.autoSpeed === true, minSpeed,
      maxSpeed: Math.max(minSpeed, numeric(value?.maxSpeed, defaults.maxSpeed, .25, 4)),
    };
  };
  const audio = input?.openingAudio;
  const logo = input?.logo, defaults = defaultVideoPresentation;
  return {
    titleCard: normalizeTitleCard(input?.titleCard),
    openingAudio: {
      path: assetPath(audio?.path, openingAudioExtensions),
      overlapSong: audio?.overlapSong !== false, fourClicks: audio?.fourClicks === true,
    },
    logo: {
      path: assetPath(logo?.path, VIDEO_LOGO_EXTENSIONS), corner: choice(logo?.corner, logoCorners, defaults.logo.corner),
      width: numeric(logo?.width, defaults.logo.width, 2, 70),
      marginX: numeric(logo?.marginX ?? logo?.offsetX, defaults.logo.marginX, -logoMarginLimit, logoMarginLimit),
      marginY: numeric(logo?.marginY ?? logo?.offsetY, defaults.logo.marginY, -logoMarginLimit, logoMarginLimit),
      opacity: numeric(logo?.opacity, 1, 0, 1), showOnAnimations: logo?.showOnAnimations === true,
    },
    openingAnimation: normalizeAnimation(input?.openingAnimation, defaults.openingAnimation),
    closingAnimation: normalizeAnimation(input?.closingAnimation, defaults.closingAnimation),
  };
}

export const videoPresentationAssets = (value?: VideoPresentation) =>
  [value?.openingAudio?.path, value?.logo.path, value?.openingAnimation.path, value?.closingAnimation.path, value?.titleCard.backgroundPath,
    value?.titleCard.footerCustomFont?.path].filter((file): file is string => Boolean(file));

export function portableVideoPath(kind: 'logo' | 'openingAudio' | 'openingAnimation' | 'closingAnimation' | 'titleBackground' | 'titleFooterFont', source: string) {
  const names = { logo: 'logo', openingAudio: 'opening-audio', openingAnimation: 'opening', closingAnimation: 'closing', titleBackground: 'title-background', titleFooterFont: 'title-footer-font' };
  return 'presentation/' + names[kind] + (/\.[^.\\/]+$/.exec(source)?.[0].toLowerCase() ?? '');
}

export type VideoClip = { start: number; end: number };
export type VideoTimeline = {
  audioStart: number; audioEnd: number; duration: number; lyricStart: number; lyricEnd: number;
  speeds: Record<'openingAnimation' | 'closingAnimation', number>;
  firstVocal: number | null; clicks: CountIn | null; countdownStart: number; openingAnimation: VideoClip | null; openingTitle: VideoClip | null;
  closingTitle: VideoClip | null; closingAnimation: VideoClip | null;
};

/** Share the usable interval between the two adjustable lengths. A fixed
 * component has no slack. Never truncate a movie or change the song tempo. */
function fitSequence(available: number, card: TitleCardStyle | null, animation: VideoAnimation) {
  const source = animation.path ? animation.duration : 0;
  const shortestClip = source / (animation.autoSpeed ? animation.maxSpeed : animation.speed);
  const longestClip = source / (animation.autoSpeed ? animation.minSpeed : animation.speed);
  const shortestCard = card?.autoDuration ? card.minDuration : card?.duration ?? 0;
  const longestCard = card?.autoDuration ? card.maxDuration : card?.duration ?? 0;
  const minimum = shortestCard + shortestClip;
  const maximum = longestCard + longestClip;
  const fraction = maximum > minimum ? Math.min(1, Math.max(0, (available - minimum) / (maximum - minimum))) : 0;
  const clip = shortestClip + fraction * (longestClip - shortestClip);
  const title = shortestCard + fraction * (longestCard - shortestCard);
  const speed = animation.autoSpeed && clip > 0
    ? Math.min(animation.maxSpeed, Math.max(animation.minSpeed, source / clip)) : animation.speed;
  return { clip, title, speed };
}

/** One output clock. Assets fit into real lead-in, then extend it only when required. */
export function videoTimeline(lines: readonly LyricLine[], duration: number, input?: VideoPresentation, lyricStyle?: LyricStyle, bpm?: number): VideoTimeline {
  const songDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const presentation = normalizeVideoPresentation(input);
  const style = normalizeLyricStyle(lyricStyle);
  const { entries } = layoutLyrics(lines, songDuration, style);
  const firstCue = entries[0]?.showAt ?? songDuration;
  const lastCue = entries.length ? entries.reduce((end, entry) => Math.max(end, entry.hideAt), 0) : songDuration;
  const title = presentation.titleCard;
  const clip = (start: number, length: number): VideoClip | null => length > 0 ? { start, end: start + length } : null;
  // Fit the approach cue after the opening. Read-ahead and countdowns can
  // use existing space but never extend the recording. An optional count-in
  // can start over a title or animation and needs four complete beats.
  const onset = entries[0]?.words[0]?.startSeconds;
  const cueStart = entries[0]?.leadInCue?.startSeconds ?? firstCue;
  const beat = countInBeat(bpm);
  const clickDelay = presentation.openingAudio.fourClicks && onset !== undefined ? 4 * beat - onset : 0;
  const opening = fitSequence(firstCue + Math.max(0, clickDelay),
    title.enabled && title.placement !== 'closing' ? title : null, presentation.openingAnimation);
  const openingAnimation = clip(0, opening.clip);
  const openingTitle = clip(opening.clip, opening.title);
  const introEnd = opening.clip + opening.title;
  const audioStart = Math.max(0, introEnd - cueStart, clickDelay);
  const audioEnd = audioStart + songDuration;
  const lyricStart = Math.max(introEnd, audioStart + firstCue), lyricEnd = Math.max(introEnd, audioStart + lastCue);
  const firstVocal = onset === undefined ? null : audioStart + onset;
  const clicks = presentation.openingAudio.fourClicks && firstVocal !== null
    ? { start: Math.max(0, firstVocal - 4 * beat), beat } : null;
  // Count backwards from the music, keeping the backdrop live until the
  // closing sequence. Only a shortage at the minimum lengths adds video time.
  const closing = fitSequence(audioEnd - lyricEnd,
    title.enabled && title.placement !== 'opening' ? title : null, presentation.closingAnimation);
  const end = Math.max(audioEnd, lyricEnd + closing.title + closing.clip);
  const boundary = end - closing.clip;
  const closingTitle = closing.title ? { start: boundary - closing.title, end: boundary } : null;
  const closingAnimation = closing.clip ? { start: boundary, end } : null;
  return {
    audioStart, audioEnd, duration: end,
    speeds: { openingAnimation: opening.speed, closingAnimation: closing.speed },
    lyricStart, lyricEnd, firstVocal, clicks, countdownStart: introEnd, openingAnimation, openingTitle, closingTitle, closingAnimation,
  };
}

export function videoCountdownBar(timeline: VideoTimeline, lyricStyle?: LyricStyle) {
  const { countdownBar } = normalizeLyricStyle(lyricStyle);
  const { countdownStart, firstVocal, audioStart, audioEnd } = timeline;
  if (!countdownBar.enabled || firstVocal === null || firstVocal >= audioEnd ||
      firstVocal - Math.max(countdownStart, audioStart) < countdownBar.minimumBreak) return null;
  return timedBar(countdownBar, lyricFrames.video.width, lyricFrames.video.height, countdownStart, firstVocal);
}

export function titleCardLayout(style: TitleCardStyle, title: string, artist: string, metadata?: import('./song-metadata').SongMetadata) {
  const { width, height } = lyricFrames.video;
  const applyCase = (value: string) => style.allCaps ? value.toUpperCase() : value;
  const subtitle = applyCase(style.subtitle.trim() || artist.trim());
  const footer = style.footer.trim();
  const anchor = style.align === 'left' ? 7 : style.align === 'right' ? 93 : 50;
  const footerY = Math.round(height * .88);
  const requestedMiddle = height * style.vertical / 100;
  const spaceBelowMiddle = subtitle ? style.titleSize * .65 + style.subtitleSize * .5 : style.titleSize * .5;
  const details = style.showTempoKey ? [metadata?.bpm && metadata.bpm + ' BPM', metadata?.key].filter(Boolean).join('   ·   ') : '';
  const detailsSize = Math.max(26, Math.min(56, Math.round(style.subtitleSize * .7)));
  const below = spaceBelowMiddle + (details ? detailsSize * 1.5 : 0);
  const lowerBound = footer ? footerY - style.footerSize * .5 : height;
  const middle = footer || details ? Math.min(requestedMiddle, lowerBound - below - height * .02) : requestedMiddle;
  return {
    title: applyCase(style.title.trim() || title.trim() || 'Untitled Song'), subtitle, footer,
    details, detailsSize, detailsY: Math.round(middle + spaceBelowMiddle + detailsSize),
    x: Math.round(width * anchor / 100),
    titleY: Math.round(subtitle ? middle - style.subtitleSize * .75 : middle),
    subtitleY: Math.round(middle + style.titleSize * .65), footerX: Math.round(width / 2), footerY, width, height,
  };
}
