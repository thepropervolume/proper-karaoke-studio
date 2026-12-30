import type { LyricLine, TimedWord } from './project';
import { normalizeHexColor } from './brand-palette';
import { activeSingerCount, getLyricSinger, getStudioSinger, normalizeSingerColors, type LyricSinger, type SingerAppearance, type StudioSinger } from './singers';
import { planSingerIndicators } from './singer-change-indicators';

// (Windows ascent + descent) / units per em in the three bundled bold faces.
export const lyricFonts = {
  sans: { family: 'Liberation Sans', label: 'Sans Serif', videoSizeScale: 2288 / 2048 },
  serif: { family: 'Liberation Serif', label: 'Serif', videoSizeScale: 2268 / 2048 },
  mono: { family: 'Liberation Mono', label: 'Monospace', videoSizeScale: 2320 / 2048 },
} as const;

export type CustomLyricFont = { path: string; family: string; exportName?: string };
export type LyricBarStyle = {
  enabled: boolean; x: number; y: number; width: number; height: number;
  opacity: number;
  fillColor: string; trackColor: string; borderColor: string;
};

export type LyricStyle = {
  font: keyof typeof lyricFonts | 'custom';
  customFont?: CustomLyricFont;
  fontSize: number;
  leading: number;
  letterSpacing: number;
  presetName?: string;
  allCaps: boolean;
  linesPerScreen: number;
  textColor: string;
  highlightColor: string;
  outlineColor: string;
  backgroundColor: string;
  singerColors?: (SingerAppearance | null)[];
  leadInCue: { enabled: boolean; minimumGap: number };
  progressBar: LyricBarStyle;
  countdownBar: LyricBarStyle & { minimumBreak: number };
};

export const lyricLineCounts: readonly number[] = [2, 3, 4, 5, 6];
export const lyricLetterSpacing = { min: -8, max: 36 };

export const defaultLyricStyle: LyricStyle = {
  font: 'sans', allCaps: false, linesPerScreen: 4,
  fontSize: 87, leading: 160, letterSpacing: 0,
  textColor: '#ffffff', highlightColor: '#d5167a', outlineColor: '#101020', backgroundColor: '#171226',
  leadInCue: { enabled: true, minimumGap: 4 },
  progressBar: { enabled: false, x: 50, y: 0, width: 100, height: .6, opacity: 1, fillColor: '#601ce9', trackColor: '#2b2b2b', borderColor: '#000000' },
  countdownBar: { enabled: false, x: 50, y: 50, width: 56, height: 6, opacity: 1, fillColor: '#0eb7ff', trackColor: '#fffff3', borderColor: '#101020', minimumBreak: 6 },
};

const numeric = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const hexColor = (value: unknown, fallback: string, alpha = true) => normalizeHexColor(value, alpha) ?? fallback;

function barStyle(value: Partial<LyricBarStyle> | undefined, fallback: LyricBarStyle): LyricBarStyle {
  return {
    enabled: value?.enabled === true, x: numeric(value?.x, fallback.x, 0, 100), y: numeric(value?.y, fallback.y, 0, 100),
    width: numeric(value?.width, fallback.width, 1, 100), height: numeric(value?.height, fallback.height, .2, 25),
    opacity: numeric(value?.opacity, fallback.opacity, 0, 1),
    fillColor: hexColor(value?.fillColor, fallback.fillColor), trackColor: hexColor(value?.trackColor, fallback.trackColor),
    borderColor: hexColor(value?.borderColor, fallback.borderColor),
  };
}

export function safeFontFamily(value: unknown): string {
  return typeof value === 'string' && /^[\p{L}\p{M}\p{N} ._()&+’'-]{1,120}$/u.test(value.trim()) ? value.trim() : '';
}

export function normalizeLyricStyle(value?: Partial<LyricStyle> | null): LyricStyle {
  const color = (key: 'textColor' | 'highlightColor' | 'outlineColor' | 'backgroundColor') => hexColor(value?.[key], defaultLyricStyle[key]);
  const rows = value?.linesPerScreen === 1 ? lyricLineCounts[0] : value?.linesPerScreen ?? defaultLyricStyle.linesPerScreen;
  const family = safeFontFamily(value?.customFont?.family);
  const face = safeFontFamily(value?.customFont?.exportName);
  const file = value?.customFont?.path;
  const presetName = typeof value?.presetName === 'string' ? value.presetName.trim().normalize('NFC') : '';
  const singerColors = normalizeSingerColors(value?.singerColors);
  const customFont = family && typeof file === 'string' && file.length <= 8192 && /\.(ttf|otf)$/i.test(file)
    ? { path: file, family, ...(face ? { exportName: face } : {}) } : undefined;
  return {
    font: value?.font === 'custom' && customFont ? 'custom'
      : typeof value?.font === 'string' && Object.hasOwn(lyricFonts, value.font) ? value.font : defaultLyricStyle.font,
    ...(customFont ? { customFont } : {}),
    fontSize: numeric(value?.fontSize, defaultLyricStyle.fontSize, 24, 220),
    leading: numeric(value?.leading, defaultLyricStyle.leading, 105, 260),
    letterSpacing: numeric(value?.letterSpacing, 0, lyricLetterSpacing.min, lyricLetterSpacing.max),
    ...(presetName && presetName.length <= 80 && !/[\u0000-\u001f\u007f]/u.test(presetName) ? { presetName } : {}),
    allCaps: value?.allCaps === true,
    linesPerScreen: lyricLineCounts.includes(rows) ? rows : defaultLyricStyle.linesPerScreen,
    textColor: color('textColor'), highlightColor: color('highlightColor'), outlineColor: color('outlineColor'), backgroundColor: color('backgroundColor'),
    ...(singerColors ? { singerColors } : {}),
    leadInCue: {
      enabled: typeof value?.leadInCue?.enabled === 'boolean' ? value.leadInCue.enabled : defaultLyricStyle.leadInCue.enabled,
      minimumGap: numeric(value?.leadInCue?.minimumGap, defaultLyricStyle.leadInCue.minimumGap, .5, 120),
    },
    progressBar: barStyle(value?.progressBar, defaultLyricStyle.progressBar),
    countdownBar: { ...barStyle(value?.countdownBar, defaultLyricStyle.countdownBar),
      minimumBreak: numeric(value?.countdownBar?.minimumBreak, defaultLyricStyle.countdownBar.minimumBreak, 2, 120) },
  };
}

export function lyricFontFamily(style: LyricStyle) {
  return style.font === 'custom' ? style.customFont?.exportName ?? style.customFont?.family ?? lyricFonts.sans.family : lyricFonts[style.font].family;
}

export function portableLyricFontPath(source: string) {
  return 'fonts/lyric-font' + (/\.otf$/i.test(source) ? '.otf' : '.ttf');
}

export const lyricFrames = { video: { width: 1920, height: 1080 }, cdg: { width: 300, height: 216 } } as const;
export type LyricBar = { start: number; end: number; x: number; y: number; width: number; height: number; border: number; style: LyricBarStyle };
const lyricLeadInSeconds = 1.25;
const firstLeadInSeconds = 1.5;
// Let the singer read the incoming phrase before the moving cue approaches.
// This is a look-ahead only. It must never introduce more silence.
const lyricReadAheadSeconds = 3.5;

// Bundled Liberation Bold ASCII advances rounded up to tenths of an em.
const cdgAsciiWidths = {
  sans: [" ',./\\Iijl|", '!()*-:;[]\x60frt{}', '"z', '#$+0123456789<=>J^_aceksvxy~', '?EFLPSTVXYZbdghnopqu', '&ABCDGHKNOQRUw', '%Mm', '@W'],
  serif: [" ',./\\il|", '!()-:;I[]\x60fjst{}', '#$*0123456789?J_acegorvxyz', '"+<=>S^bdhknpqu~', 'BEFLPTZ', 'ACDGHKNOQRUVXYw', '&m', '%@MW'],
};

function cdgTextWidth(text: string, font: LyricStyle['font']) {
  return [...text.normalize('NFD')].reduce((total, char) => {
    if (/\p{Mark}/u.test(char)) return total;
    if (/\s/u.test(char)) char = ' ';
    if (font === 'custom' || !/^[ -~]$/.test(char)) return total + 1.2;
    if (font === 'mono') return total + .61;
    const group = cdgAsciiWidths[font].findIndex(chars => chars.includes(char));
    return total + (group < 0 ? 1 : (group + 3) / 10);
  }, 0);
}

export function timedBar(style: LyricBarStyle, width: number, height: number, start: number, end: number): LyricBar {
  const w = Math.max(2, Math.round(width * style.width / 100)), h = Math.max(2, Math.round(height * style.height / 100));
  const x = Math.min(width - w, Math.max(0, Math.round(width * style.x / 100 - w / 2)));
  const y = Math.min(height - h, Math.max(0, Math.round(height * style.y / 100 - h / 2)));
  return { start, end, x, y, width: w, height: h, border: Math.min(Math.max(1, Math.round(h * .055)), Math.floor((h - 1) / 2)), style };
}

/** Capture color slots only. Song-specific singer names and assignments are outside appearance. */
export function captureSingerAppearance(style: LyricStyle, singers?: readonly StudioSinger[]): LyricStyle {
  return { ...style, singerColors: style.singerColors ?? normalizeSingerColors(singers) ?? [] };
}

export function updateSingerAppearance(style: LyricStyle, singers: readonly StudioSinger[] | undefined, slot: LyricSinger,
  update: Partial<SingerAppearance>): LyricStyle {
  const captured = captureSingerAppearance(style, singers);
  const singerColors = [...(captured.singerColors ?? [])];
  singerColors[slot - 1] = { ...singerColors[slot - 1], ...update };
  return normalizeLyricStyle({ ...captured, singerColors });
}

/** Legacy files without this section leave the target song's palette in place. */
export function applyLyricAppearance(current: Partial<LyricStyle> | undefined, preset: Partial<LyricStyle>): LyricStyle {
  return normalizeLyricStyle({ ...preset, singerColors: preset.singerColors ?? current?.singerColors });
}

export function singerLyricColors(style: Pick<LyricStyle, 'highlightColor' | 'textColor' | 'singerColors'>, singer: LyricSinger,
  singers?: readonly StudioSinger[], multiple = (singers?.length ?? 0) > 1 || singer > 1) {
  const activeColor = getStudioSinger(singer, singers, style.highlightColor, style.singerColors).color;
  const upcoming = style.singerColors?.[singer - 1]?.upcomingColor;
  if (upcoming) return { activeColor, inactiveColor: upcoming };
  if (!multiple) return { activeColor, inactiveColor: style.textColor };
  // Carry the singer's hue before the sweep starts. The shared text color
  // lightens the upcoming words enough to distinguish them from sung words.
  const inactiveColor = '#' + [1, 3, 5].map(offset => {
    const base = Number.parseInt(style.textColor.slice(offset, offset + 2), 16);
    const voice = Number.parseInt(activeColor.slice(offset, offset + 2), 16);
    return Math.round(base * .45 + voice * .55).toString(16).padStart(2, '0');
  }).join('') + style.textColor.slice(7, 9);
  return { activeColor, inactiveColor };
}

function lyricRowPlan(cues: readonly { start: number; end: number }[], rows: number, multiple: boolean) {
  let count = Math.min(rows, cues.length);
  let active: number[] = [];
  if (multiple) {
    const maximum = Math.min(lyricLineCounts.at(-1)!, cues.length);
    for (const cue of cues) {
      if (count >= maximum) break;
      active = active.filter(end => end > cue.start);
      active.push(cue.end);
      count = Math.max(count, active.length);
    }
  }
  const available = Array<number>(count).fill(0);
  let next = 0;
  const slots = cues.map((cue, index) => {
    if (!multiple) return index % count;
    // Continue cycling through rows, skipping any row that is still being sung.
    const first = next;
    for (let offset = 0; offset < count; offset++) {
      const row = (first + offset) % count;
      if (available[row] > cue.start) continue;
      available[row] = cue.end;
      next = (row + 1) % count;
      return row;
    }
    const row = available.indexOf(Math.min(...available));
    available[row] = cue.end;
    next = (row + 1) % count;
    return row;
  });
  const incoming: (number | undefined)[] = [];
  const swapAt: (number | undefined)[] = [];
  for (let index = cues.length - 1; index >= 0; index--) {
    const slot = slots[index];
    swapAt[index] = incoming[slot];
    incoming[slot] = cues[index].start;
  }
  return { count, slots, swapAt };
}

/** One timing and geometry plan for Chromium preview and FFmpeg export. */
export function layoutLyrics(lines: readonly LyricLine[], duration: number, input?: Partial<LyricStyle>, target: 'video' | 'cdg' = 'video', singers?: readonly StudioSinger[]) {
  const style = normalizeLyricStyle(input);
  const { width, height } = lyricFrames[target];
  const cdg = target === 'cdg';
  const side = cdg ? 14 : Math.round(width * 0.065);
  const rows = style.linesPerScreen;
  const multiple = activeSingerCount(lines, singers) > 1;
  const endOfVideo = Number.isFinite(duration) && duration > 0 ? duration
    : lines.reduce((last, line) => Number.isFinite(line.endSeconds) ? Math.max(last, line.endSeconds) : last, 1);
  const cues = lines
    .filter(line => line.text.trim() && Number.isFinite(line.startSeconds) && Number.isFinite(line.endSeconds) && line.startSeconds < endOfVideo)
    .map(line => {
      const start = Math.max(0, line.startSeconds);
      const end = Math.min(endOfVideo, Math.max(line.startSeconds + 0.1, line.endSeconds));
      const rawWords = line.words.length && line.words.every(word => Number.isFinite(word.startSeconds) && Number.isFinite(word.endSeconds))
        && line.words.map(word => word.text).join('') === line.text
        ? line.words : [{ text: line.text, startSeconds: start, endSeconds: end }];
      let cursor = start;
      const words = rawWords.map(word => {
        const startSeconds = Math.min(end, Math.max(cursor, word.startSeconds));
        cursor = Math.min(end, Math.max(startSeconds, word.endSeconds));
        return { text: style.allCaps ? word.text.toUpperCase() : word.text, startSeconds, endSeconds: cursor };
      });
      return { start, end, words, singer: getLyricSinger(line) };
    })
    .sort((first, second) => first.start - second.start);
  type Phrase = (typeof cues[number] & { showLeadIn: boolean })[];
  const phrases: Phrase[] = [];
  let phrase: Phrase = [], phraseEnd = 0, lastSungEnd = 0;
  for (const cue of cues) {
    if (phrase.length && cue.start - phraseEnd >= style.countdownBar.minimumBreak) {
      phrases.push(phrase);
      phrase = [];
      phraseEnd = 0;
    }
    const showLeadIn = !cdg && (cue === cues[0] ||
      style.leadInCue.enabled && cue.words[0].startSeconds - lastSungEnd >= style.leadInCue.minimumGap);
    lastSungEnd = Math.max(lastSungEnd, cue.words.at(-1)!.endSeconds);
    phrase.push({ ...cue, showLeadIn });
    phraseEnd = Math.max(phraseEnd, cue.end);
  }
  if (phrase.length) phrases.push(phrase);
  const entries = [];
  const bars: LyricBar[] = [];
  if (!cdg && style.progressBar.enabled) bars.push(timedBar(style.progressBar, width, height, 0, endOfVideo));
  let lastPhraseEnd = 0;
  let lastVisibleEnd = 0;
  // A CD+G packet stream has far fewer updates available than an MP4 frame.
  // Give the text the full contrast and packet budget as soon as its row appears.
  const transition = cdg ? 0 : .18;
  const fontHeight = style.fontSize * height / (cdg ? 760 : 1080);
  for (const group of phrases) {
    const firstPhrase = !cdg && group === phrases[0];
    const firstOnset = group[0].words[0].startSeconds;
    // The output clock makes room for negative lyric time when the recording starts on a vocal.
    const normalStart = Math.max(lastVisibleEnd, lastPhraseEnd, group[0].start - (cdg ? lyricLeadInSeconds : lyricReadAheadSeconds));
    const phraseStart = firstPhrase ? Math.min(normalStart, firstOnset - firstLeadInSeconds) : normalStart;
    const { count: slotCount, slots, swapAt } = lyricRowPlan(group, rows, multiple);
    const rowHeight = Math.min(Math.round(fontHeight * style.leading / 100), Math.floor((cdg ? height - 36 : height * .90) / slotCount));
    const slotEnds: number[] = [];
    const countdownStart = Math.max(lastPhraseEnd, lastVisibleEnd);
    if (!cdg && style.countdownBar.enabled && firstOnset - lastPhraseEnd >= style.countdownBar.minimumBreak && firstOnset > countdownStart) {
      bars.push(timedBar(style.countdownBar, width, height, countdownStart, firstOnset));
    }
    // Keep each on-screen line in its row. A completed row is reused for the
    // next unsung cue, including when the current lyric wraps to the top.
    for (const [index, { end, words: timedWords, showLeadIn, singer }] of group.entries()) {
      const row = slots[index];
      const openingLine = firstPhrase && index === 0;
      const showAt = slotEnds[row] ?? phraseStart;
      const next = group[index + 1];
      const fadeAt = next ? Math.max(end, next.start + (next.end - next.start) / 2) : end;
      // During closely spaced cues, free the row in time for its next sung lyric.
      const hideAt = Math.min(fadeAt + transition, swapAt[index] ?? endOfVideo);
      if (hideAt <= showAt) continue;
      slotEnds[row] = hideAt;
      lastVisibleEnd = Math.max(lastVisibleEnd, hideAt);
      const shortFade = Math.min(transition, (hideAt - showAt) / 3);
      const fadeOut = hideAt > fadeAt ? Math.min(transition, hideAt - fadeAt) : shortFade;
      // The opening cursor needs its destination to be readable from its first frame.
      const fadeIn = openingLine ? 0 : Math.min(shortFade, hideAt - showAt - fadeOut);
      const highlightEnd = Math.min(end, hideAt);
      const words: TimedWord[] = timedWords.map(word => ({ ...word,
        startSeconds: Math.min(highlightEnd, word.startSeconds), endSeconds: Math.min(highlightEnd, word.endSeconds),
      }));
      const cueEnd = timedWords[0].startSeconds;
      const cueStart = Math.max(showAt, cueEnd - (openingLine ? firstLeadInSeconds : lyricLeadInSeconds));
      const text = words.map(word => word.text).join('');
      const ems = cdg ? cdgTextWidth(text, style.font) : [...text].reduce((total, char) =>
        total + (/\p{Mark}/u.test(char) ? 0 : /[^\u0000-\u024f]/u.test(char) ? 1.08 : /[MW@%]/.test(char) ? .95 : .68), 0);
      const tracking = style.letterSpacing / style.fontSize;
      const gaps = Math.max(0, [...text].filter(char => !/\p{Mark}/u.test(char)).length - 1);
      const spacedEms = Math.max(1, ems + gaps * tracking);
      const fit = Math.min(fontHeight, rowHeight * .94, (width - side * 2) / spacedEms);
      const fontSize = Math.max(1, cdg ? Math.floor(fit) : Math.round(fit));
      const letterSpacing = fontSize * tracking;
      const markerWidth = Math.max(3, Math.round(fontSize * .15));
      const gap = Math.round(fontSize * .045);
      const inset = Math.round(width * .035);
      const travel = Math.max(0, Math.min(Math.round(width * .16),
        Math.floor((width - spacedEms * fontSize) / 2) - inset - markerWidth - gap));
      const leadInCue = showLeadIn && cueEnd < hideAt && cueEnd > cueStart ? {
        startSeconds: cueStart, endSeconds: cueEnd, width: markerWidth, height: Math.round(fontSize * .92), gap, travel, inset,
      } : null;
      entries.push({ showAt, hideAt, fadeIn, fadeOut, words, leadInCue, singer, centerY: height / 2 + (row - (slotCount - 1) / 2) * rowHeight, fontSize, letterSpacing });
    }
    lastPhraseEnd = group.reduce((latest, cue) => Math.max(latest, cue.end), lastPhraseEnd);
  }
  const indicators = cdg ? [] : planSingerIndicators(entries, width);
  return { width, height, side, style, entries: entries.map((entry, index) => ({ ...entry, singerIndicator: indicators[index] })), bars, multiple };
}
