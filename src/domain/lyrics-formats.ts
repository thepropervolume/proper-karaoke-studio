import { lrcMetadata, readLrcMetadata, songMetadata, type SongMetadata } from './song-metadata';
import { parseLrc, parseSrt, toLrc as writeLrc, toSrt as writeSrt } from '@thepropervolume/karaoke-core';
import type { LyricLine, TimedWord } from './project';
import { cdgSingerRasterColors } from './cdg-encode';
import { hexColorOverBlack } from './brand-palette';
import { layoutLyrics, lyricFontFamily, lyricFonts, normalizeLyricStyle, singerLyricColors, type LyricBar, type LyricStyle } from './lyric-style';
import { savedLyricTimingText } from './lyric-timing-text';
import { activeSingerCount, getStudioSinger, normalizeSinger, normalizeSingers, singerSlots, type StudioSinger } from './singers';
import { titleCardLayout, type TitleCardStyle } from './video-presentation';

export { parseLrc, parseSrt, parseStamp } from '@thepropervolume/karaoke-core';
export type LyricsFormat = 'json' | 'lrc' | 'srt';

const asLine = (text: string, startSeconds: number, endSeconds: number, words: TimedWord[] = []): LyricLine => ({
  id: crypto.randomUUID(), text, startSeconds, endSeconds, words,
});

export function parseLyricsFile(name: string, content: string): SongMetadata & { title?: string; artist?: string; lines: LyricLine[]; singers?: StudioSinger[] } {
  const extension = name.toLowerCase().split('.').at(-1);
  if (extension === 'lrc' || extension === 'elrc') return { ...parseLrc(content), ...readLrcMetadata(content) };
  if (extension === 'srt') return { lines: parseSrt(content) };
  if (extension === 'json') {
    const value = JSON.parse(content);
    if (!value || value.schema !== 'com.thepropervolume.karaoke-studio' || value.version !== 1 || !Array.isArray(value.lyrics))
      throw new Error('This is not a supported KaraStudio lyrics JSON file.');
    const lines = value.lyrics.map((line: any) => {
      if (typeof line?.text !== 'string' || !Number.isFinite(line.startSeconds) || !Number.isFinite(line.endSeconds))
        throw new Error('The JSON file contains an invalid lyric line.');
      const cue = asLine(line.text, line.startSeconds, line.endSeconds, Array.isArray(line.words) ? line.words : []);
      const timingText = savedLyricTimingText(cue.text, line.timingText);
      const singer = normalizeSinger(line.singer);
      return { ...cue, ...(timingText === undefined ? {} : { timingText }), ...(singer === undefined ? {} : { singer }) };
    });
    const singers = normalizeSingers(value.singers, normalizeLyricStyle(value.lyricStyle).highlightColor);
    return {
      ...songMetadata(value),
      title: typeof value.title === 'string' ? value.title : undefined,
      artist: typeof value.artist === 'string' ? value.artist : undefined,
      lines,
      ...(singers.length ? { singers } : {}),
    };
  }
  throw new Error('Choose a TPV lyrics JSON, Enhanced LRC, or SRT file.');
}

export function toLrc(title: string, artist: string, lines: readonly LyricLine[], metadata: SongMetadata = {}): string {
  // Studio edits line bounds and words independently. Export a valid sequence without rewriting the project.
  return lrcMetadata(metadata) + writeLrc(title, artist, lines.map(line => {
    const startSeconds = Math.max(0, Math.min(line.startSeconds, line.words[0]?.startSeconds ?? line.startSeconds));
    let cursor = startSeconds;
    const words = line.words.map(word => {
      cursor = Math.max(cursor, word.startSeconds);
      return { ...word, startSeconds: cursor };
    });
    return { ...line, words, startSeconds, endSeconds: Math.max(cursor, line.endSeconds) };
  }));
}
export function toSrt(lines: readonly LyricLine[]): string {
  return writeSrt(lines.map(line => {
    const startSeconds = Math.max(0, line.startSeconds);
    return { ...line, startSeconds, endSeconds: Math.max(startSeconds, line.endSeconds) };
  }));
}
export function toLyricsJson(title: string, artist: string, durationSeconds: number, lines: readonly LyricLine[], singers?: readonly StudioSinger[], metadata: SongMetadata = {}): string {
  return JSON.stringify({
    schema: 'com.thepropervolume.karaoke-studio', version: 1, title, artist, ...songMetadata(metadata), durationSeconds, lyrics: lines,
    ...(singers?.length ? { singers } : {}),
  }, null, 2) + '\n';
}

const escapeAss = (value: string) => value.replace(/\\/g, '\\\\').replace(/{/g, '\\{').replace(/}/g, '\\}').replace(/\r\n?|\n/g, '\\N');
const bgr = (color: string) => color.slice(5, 7) + color.slice(3, 5) + color.slice(1, 3);
const assAlpha = (color: string, opacity = 1) => (255 - Math.round(Number.parseInt(color.slice(7, 9) || 'ff', 16) * opacity)).toString(16).padStart(2, '0');
const assColor = (color: string) => '&H' + assAlpha(color) + bgr(color);
const assTracking = (spacing: number) => spacing ? `\\fsp${Number(spacing.toFixed(3))}` : '';
const assStyles = '[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n';
const assEvents = '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
const assCentiseconds = (seconds: number) => Math.max(0, Math.round(seconds * 100));
const assStamp = (seconds: number) => {
  const cs = assCentiseconds(seconds);
  return Math.floor(cs / 360000) + ':' + String(Math.floor(cs / 6000) % 60).padStart(2, '0') + ':' + String(Math.floor(cs / 100) % 60).padStart(2, '0') + '.' + String(cs % 100).padStart(2, '0');
};
const assDialogue = (layer: number, start: number, end: number, text: string) =>
  'Dialogue: ' + layer + ',' + assStamp(start) + ',' + assStamp(end) + ',Default,,0,0,0,,' + text;
const assFontSize = (pixels: number, scale = 1) => Number((pixels * scale).toFixed(3));
const titleAssHeader = (width: number, height: number, font: string, bold: number) =>
  '[Script Info]\nScriptType: v4.00+\nPlayResX: ' + width + '\nPlayResY: ' + height +
  '\nScaledBorderAndShadow: yes\nWrapStyle: 0\n\n' + assStyles + 'Style: Default,' + font +
  ',64,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,' + bold + ',0,1,0,0,5,134,134,0,1\n\n' + assEvents;
const titlePosition = (align: number, x: number, y: number, size: number, color: string, value: string) =>
  `{\\an${align}\\pos(${x},${y})\\fs${size}\\1c&H${bgr(color)}&\\1a&H${assAlpha(color)}&}` + escapeAss(value);

export function toTitleAss(title: string, artist: string, card: TitleCardStyle, appearance?: LyricStyle, fontSizeScale?: number, metadata?: SongMetadata) {
  const layout = titleCardLayout(card, title, artist, metadata);
  const style = normalizeLyricStyle(appearance);
  const font = card.font === 'lyrics' ? lyricFontFamily(style) : lyricFonts[card.font].family;
  const bold = card.font === 'lyrics' && style.font === 'custom' ? 0 : -1;
  const align = card.align === 'left' ? 4 : card.align === 'right' ? 6 : 5;
  const cue = (text: string, y: number, size: number, color: string) => assDialogue(0, 0, card.duration,
    titlePosition(align, layout.x, y, assFontSize(size, fontSizeScale), color, text));
  return titleAssHeader(layout.width, layout.height, font, bold) + cue(layout.title, layout.titleY, card.titleSize, card.textColor) + '\n'
    + (layout.subtitle ? cue(layout.subtitle, layout.subtitleY, card.subtitleSize, card.subtitleColor) + '\n' : '')
    + (layout.details ? cue(layout.details, layout.detailsY, layout.detailsSize, card.subtitleColor) + '\n' : '');
}

export function toTitleFooterAss(card: TitleCardStyle, appearance: LyricStyle, fontSizeScale?: number) {
  const layout = titleCardLayout(card, '', '');
  const selected = card.footerFont;
  const font = selected === 'custom' ? card.footerCustomFont?.exportName ?? card.footerCustomFont?.family ?? lyricFonts.serif.family
    : selected === 'lyrics' ? lyricFontFamily(appearance) : lyricFonts[selected].family;
  const bold = selected === 'custom' || selected === 'lyrics' && appearance.font === 'custom' ? 0 : -1;
  return titleAssHeader(layout.width, layout.height, font, bold) + assDialogue(0, 0, card.duration,
    titlePosition(5, layout.footerX, layout.footerY, assFontSize(card.footerSize, fontSizeScale), card.footerColor, layout.footer)) + '\n';
}

type AssVideoTiming = { offset: number; openingCountdown: LyricBar | null; fontSizeScale?: number };

function exportSingers(lines: readonly LyricLine[], style: LyricStyle, configured?: readonly StudioSinger[]) {
  const count = activeSingerCount(lines, configured);
  if (!configured?.length && count === 1 && !style.singerColors?.[0]) return;
  return singerSlots.slice(0, count)
    .map(singer => getStudioSinger(singer, configured, style.highlightColor, style.singerColors));
}

export function cdgLyricColors(lines: readonly LyricLine[], appearance?: LyricStyle, configured?: readonly StudioSinger[]) {
  const style = normalizeLyricStyle(appearance);
  const singers = exportSingers(lines, style, configured);
  return singers?.map((_, index) => {
    const { activeColor, inactiveColor } = singerLyricColors(style, singerSlots[index], singers);
    return { activeColor: hexColorOverBlack(activeColor), inactiveColor: hexColorOverBlack(inactiveColor) };
  });
}

function capsule(width: number, height: number) {
  const radius = width / 2, control = Math.round(radius * .5523 * 10) / 10;
  const near = radius - control, far = radius + control, bottom = height - radius;
  return `m 0 ${radius} b 0 ${near} ${near} 0 ${radius} 0 ${far} 0 ${width} ${near} ${width} ${radius}`
    + ` l ${width} ${bottom} b ${width} ${bottom + control} ${far} ${height} ${radius} ${height} ${near} ${height} 0 ${bottom + control} 0 ${bottom} l 0 ${radius}`;
}

function singerIndicatorEvents(entries: ReturnType<typeof layoutLyrics>['entries'], style: LyricStyle, offset: number,
  singers: readonly StudioSinger[] | undefined, multiple: boolean) {
  const events: string[] = [];
  for (const { showAt, hideAt, fadeIn, fadeOut, singer, singerIndicator } of entries) {
    if (!singerIndicator) continue;
    const { x, y, width, height, strokeWidth, strokeColor, ranges } = singerIndicator;
    const { activeColor: color } = singerLyricColors(style, singer, singers, multiple);
    const fadedAlphaAt = (time: number) => 255 - Math.round(255 * Math.max(0,
      Math.min(1, fadeIn > 0 ? (time - showAt) / fadeIn : 1, fadeOut > 0 ? (hideAt - time) / fadeOut : 1)));
    for (const { startSeconds, endSeconds } of ranges) {
      const points = [startSeconds, ...new Set([showAt + fadeIn, hideAt - fadeOut]
        .filter(time => time > startSeconds && time < endSeconds))].sort((a, b) => a - b);
      points.push(endSeconds);
      for (let i = 0; i + 1 < points.length; i++) {
        const start = points[i], end = points[i + 1];
        const span = 10 * (assCentiseconds(end + offset) - assCentiseconds(start + offset));
        if (span <= 0) continue;
        const startAlpha = fadedAlphaAt(start), endAlpha = fadedAlphaAt(end);
        const fade = startAlpha || endAlpha ? `\\fade(${startAlpha},${endAlpha},${endAlpha},0,${span},${span},${span})` : '';
        const tags = `\\an7\\pos(${x},${y})\\bord${strokeWidth / 2}\\shad0${fade}\\1c&H${bgr(color)}&\\1a&H${assAlpha(color)}&`
          + `\\3c&H${bgr(strokeColor)}&\\3a&H${assAlpha(strokeColor)}&\\p1`;
        events.push(assDialogue(style.countdownBar.enabled ? 5 : 1, start + offset, end + offset, `{${tags}}${capsule(width, height)}{\\p0}`));
      }
    }
  }
  return events;
}

export function toAss(title: string, artist: string, duration: number, lines: readonly LyricLine[], target: 'video' | 'cdg' = 'video',
  appearance?: LyricStyle, presentation?: AssVideoTiming, configuredSingers?: readonly StudioSinger[]): string {
  const { width, height, style, entries, bars, multiple } = layoutLyrics(lines, duration, appearance, target, configuredSingers);
  const singers = exportSingers(lines, style, configuredSingers);
  const cdg = target === 'cdg';
  const resolution = 'PlayResX: ' + width + '\nPlayResY: ' + height + '\nScaledBorderAndShadow: yes\nWrapStyle: 2';
  // libass uses the secondary color before a karaoke syllable's time.
  // These CD+G raster colors identify the two lyric states for the packet encoder.
  const palette = (cdg ? ['#ff00ff', '#ffffff', '#000000', '#000000']
    : [style.highlightColor, style.textColor, style.outlineColor, style.backgroundColor]).map(assColor).join(',');
  const styleLine = 'Style: Default,' + lyricFontFamily(style) + ',64,' + palette
    + ',' + (style.font === 'custom' && !cdg ? 0 : -1) + ',0,1,3,0,5,0,0,0,1\n\n';
  const header = '[Script Info]\nTitle: ' + escapeAss(title) + ' - ' + escapeAss(artist) + '\nScriptType: v4.00+\n' + resolution + '\n\n' +
    assStyles + styleLine + assEvents;
  const offset = presentation?.offset ?? Math.max(0, -(entries[0]?.showAt ?? 0));
  // Countdowns now overlap the words. Leave the lyric ink, marker and
  // approach in front even when the bar is centered over a lyric row.
  const lyricLayer = !cdg && style.countdownBar.enabled ? 4 : 0;
  const events = entries.map(({ showAt, hideAt, fadeIn, fadeOut, words, centerY, fontSize, letterSpacing, singer }) => {
    const border = cdg ? 0 : Math.max(.5, fontSize * .0425).toFixed(2);
    const size = assFontSize(fontSize, cdg ? undefined : presentation?.fontSizeScale);
    const colors = singers ? cdg ? cdgSingerRasterColors(singer) : singerLyricColors(style, singer, singers, multiple) : null;
    const ink = colors ? `\\1c&H${bgr(colors.activeColor)}&\\2c&H${bgr(colors.inactiveColor)}&`
      + `\\1a&H${assAlpha(colors.activeColor)}&\\2a&H${assAlpha(colors.inactiveColor)}&` : '';
    const position = '{\\an5\\pos(' + width / 2 + ',' + centerY + ')\\fs' + size + assTracking(letterSpacing) + '\\bord' + border + ink + '}';
    const cueStart = assCentiseconds(showAt + offset);
    const lyrics = words.map(word => {
      // Round on the output clock so the cursor ends on the same tick as the first sweep.
      const delay = Math.max(0, assCentiseconds(word.startSeconds + offset) - cueStart);
      const span = Math.max(1, Math.round((word.endSeconds - word.startSeconds) * 100));
      return '{\\kt' + delay + '\\kf' + span + '}' + escapeAss(word.text);
    }).join('');
    const fade = cdg ? '' : '{\\fad(' + Math.round(fadeIn * 1000) + ',' + Math.round(fadeOut * 1000) + ')}';
    return assDialogue(lyricLayer, showAt + offset, hideAt + offset, position + fade + lyrics);
  });
  if (!cdg) events.push(...singerIndicatorEvents(entries, style, offset, singers, multiple));
  for (const { leadInCue, centerY, words, fontSize, letterSpacing, singer } of entries) {
    if (cdg || !leadInCue) continue;
    const { width: pill, height, gap, travel, startSeconds, endSeconds } = leadInCue;
    const advance = pill + gap;
    // A transparent copy of the line anchors the drawing to the actual shaped text width.
    // Move the whole event so the cursor's destination stays attached to that same edge.
    const x = width / 2 - advance / 2, size = assFontSize(fontSize, presentation?.fontSizeScale);
    const y = centerY + Math.round(fontSize * .1);
    const path = capsule(pill, height) + ` m ${advance} 1 l ${advance} 2 ${advance} 1`;
    const border = Math.max(.5, pill * .1).toFixed(2);
    const { activeColor } = singerLyricColors(style, singer, singers, multiple);
    const marker = `{\\an5\\move(${x - travel},${y},${x},${y})\\fs${size}\\bord${border}\\shad0`
      + `\\1c&H${bgr(activeColor)}&\\1a&H${assAlpha(activeColor)}&\\3c&H${bgr(style.outlineColor)}&\\p1}${path}`
      + `{\\p0\\alpha&HFF&${assTracking(letterSpacing)}}` + escapeAss(words.map(word => word.text).join(''));
    events.push(assDialogue(lyricLayer + 1, startSeconds + offset, endSeconds + offset, marker));
  }
  const rectangle = (left: number, top: number, right: number, bottom: number, color: string, opacity: number, motion = '') =>
    `{\\an7\\pos(0,0)\\bord0\\shad0\\1c&H${bgr(color)}&\\1a&H${assAlpha(color, opacity)}&${motion}\\p1}m `
      + left + ' ' + top + ' l ' + right + ' ' + top + ' ' + right + ' ' + bottom + ' ' + left + ' ' + bottom + '{\\p0}';
  const outputBars = bars.filter(bar => !presentation || bar.style !== style.countdownBar || bar.start !== 0)
    .map(bar => ({ ...bar, start: bar.start + offset, end: bar.end + offset }));
  if (presentation?.openingCountdown) outputBars.push(presentation.openingCountdown);
  for (const bar of outputBars) {
    const { x, y, start, end, border, style: colors } = bar;
    const { opacity } = colors;
    if (!opacity) continue;
    const right = x + bar.width, bottom = y + bar.height;
    const leftInside = x + border, rightInside = right - border, topInside = y + border, bottomInside = bottom - border;
    const milliseconds = Math.max(1, Math.round((end - start) * 1000));
    // Animated complementary clips keep translucent fill and track from stacking.
    const clip = (left: number, right: number) => `\\clip(${left},${topInside},${right},${bottomInside})`;
    const fill = clip(leftInside, leftInside) + `\\t(0,${milliseconds},${clip(leftInside, rightInside)})`;
    const track = clip(leftInside, rightInside) + `\\t(0,${milliseconds},${clip(rightInside, rightInside)})`;
    if (border) {
      const edges = [[x, y, right, topInside], [x, bottomInside, right, bottom],
        [x, topInside, leftInside, bottomInside], [rightInside, topInside, right, bottomInside]];
      for (const [left, top, rightEdge, bottomEdge] of edges) {
        events.push(assDialogue(1, start, end, rectangle(left, top, rightEdge, bottomEdge, colors.borderColor, opacity)));
      }
    }
    events.push(assDialogue(2, start, end, rectangle(leftInside, topInside, rightInside, bottomInside, colors.trackColor, opacity, track)));
    events.push(assDialogue(3, start, end, rectangle(leftInside, topInside, rightInside, bottomInside, colors.fillColor, opacity, fill)));
  }
  return header + events.join('\n') + '\n';
}
