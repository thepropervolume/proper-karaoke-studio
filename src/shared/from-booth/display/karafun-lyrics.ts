import type { KaraFunCountIn, KaraFunLine, KaraFunPage, KaraFunTiming } from '../domain/karafun-kit-timing';

const clamp = (value: number) => Math.max(0, Math.min(1, value));
export type KaraFunLyricFrame = {
  pages: { page: KaraFunPage; opacity: number }[];
  countIns: { cue: KaraFunCountIn; progress: number }[];
};

/** Derive every visual from the shared audio position, including backward seeks. */
export function karaFunLyricFrame(timing: KaraFunTiming, position: number): KaraFunLyricFrame {
  if (!Number.isFinite(position)) return { pages: [], countIns: [] };
  return {
    pages: timing.pages.filter(page => position >= page.startSeconds && position < page.endSeconds).map(page => {
      const fadeIn = page.fadeIn.durationSeconds > 0 ? clamp((position - page.fadeIn.startSeconds) / page.fadeIn.durationSeconds) : 1;
      const fadeOut = page.fadeOut.durationSeconds > 0 ? 1 - clamp((position - page.fadeOut.startSeconds) / page.fadeOut.durationSeconds) : 1;
      return { page, opacity: Math.min(fadeIn, fadeOut) };
    }),
    countIns: timing.countIns.filter(cue => position >= cue.startSeconds && position < cue.endSeconds).map(cue => ({
      cue, progress: clamp((position - cue.startSeconds) / (cue.stepSeconds > 0 && cue.steps > 0 ? cue.stepSeconds * cue.steps : cue.endSeconds - cue.startSeconds)),
    })),
  };
}

export type KaraFunLyricsOptions = {
  width?: number; height?: number; pixelRatio?: number; fontFamily?: string;
  activeColor?: string; inactiveColor?: string; outlineColor?: string; primarySingerColor?: string; respectPageColors?: boolean;
};
export const KARAFUN_PRIMARY_SINGER_COLOR = '#d5167a';

/** Use declared lyric-track order, then page voice identity; keep other singers' palettes. */
function primarySingerPages(timing: KaraFunTiming): Set<KaraFunPage> {
  const ids = new Set(timing.pages.map(page => page.trackId).filter(id => id !== null));
  const primaryId = timing.tracks.find(track => ids.has(track.id))?.id ?? timing.pages.find(page => page.trackId !== null)?.trackId;
  if (primaryId !== undefined) return new Set(timing.pages.filter(page => page.trackId === primaryId));
  const voice = timing.pages.find(page => page.voice)?.voice;
  if (voice) return new Set(timing.pages.filter(page => page.voice === voice));
  // Older timing has no voice IDs. Preserve distinctly colored alternate pages.
  const color = timing.pages.find(page => page.activeColor)?.activeColor?.toLowerCase();
  return new Set(timing.pages.filter(page => !page.activeColor || !color || page.activeColor.toLowerCase() === color));
}

function paintLine(context: CanvasRenderingContext2D, line: KaraFunLine, page: KaraFunPage, lineIndex: number,
  timing: KaraFunTiming, position: number, options: KaraFunLyricsOptions, activeColor: string): void {
  const box = line.box ?? { x: timing.bounds.width * .05, y: timing.bounds.height * (.58 + lineIndex * .12), width: timing.bounds.width * .9, height: timing.bounds.height * .11 };
  const text = line.syllables.map(syllable => syllable.text).join('');
  if (!text || box.width <= 0 || box.height <= 0) return;
  const rtl = page.rightToLeft, family = options.fontFamily || 'Arial, sans-serif';
  let size = box.height * .8;
  const tracking = (line.letterSpacing ?? 0) / size;
  context.font = `700 ${size}px ${family}`;
  context.letterSpacing = `${size * tracking}px`;
  let measured = context.measureText(text).width;
  if (measured > box.width) {
    size *= box.width / measured;
    context.font = `700 ${size}px ${family}`;
    context.letterSpacing = `${size * tracking}px`;
    measured = context.measureText(text).width;
  }
  const x = box.x + box.width / 2 + (rtl ? measured / 2 : -measured / 2), y = box.y + box.height / 2;
  context.direction = rtl ? 'rtl' : 'ltr'; context.textAlign = rtl ? 'right' : 'left'; context.textBaseline = 'middle';
  context.lineJoin = 'round'; context.lineWidth = Math.max(1, size * .085);
  context.strokeStyle = options.outlineColor || '#101020';
  context.strokeText(text, x, y);
  const inactiveColor = page.inactiveColor || options.inactiveColor || '#FFFFF3';
  const clips: [left: number, width: number][] = [];
  let before = '';
  for (const syllable of line.syllables) {
    const priorWidth = before ? context.measureText(before).width : 0;
    before += syllable.text;
    const progress = position < syllable.startSeconds ? 0 : syllable.endSeconds <= syllable.startSeconds ? 1 : clamp((position - syllable.startSeconds) / (syllable.endSeconds - syllable.startSeconds));
    if (!progress) continue;
    const width = Math.max(0, context.measureText(before).width - priorWidth) * progress;
    if (width) clips.push([rtl ? x - priorWidth - width : x + priorWidth, width]);
  }
  const clipTop = box.y - size * .15, clipHeight = box.height + size * .3;
  context.fillStyle = inactiveColor;
  if (clips.length) {
    // Draw the two inks in complementary regions so translucent sung text
    // does not pick up the ink of the upcoming text underneath its sweep.
    context.save(); context.beginPath();
    context.rect(timing.bounds.x, clipTop, timing.bounds.width, clipHeight);
    for (const [left, width] of clips) context.rect(left, clipTop, width, clipHeight);
    context.clip('evenodd'); context.fillText(text, x, y); context.restore();
    context.save(); context.beginPath(); context.fillStyle = activeColor;
    for (const [left, width] of clips) context.rect(left, clipTop, width, clipHeight);
    context.clip(); context.fillText(text, x, y); context.restore();
  } else context.fillText(text, x, y);
  const indicator = line.singerIndicator;
  if (indicator?.ranges.some(range => position >= range.startSeconds && position < range.endSeconds)) {
    context.save();
    context.beginPath();
    context.roundRect(indicator.x, indicator.y, indicator.width, indicator.height, indicator.width / 2);
    context.fillStyle = position < line.syllables[0].startSeconds ? inactiveColor : activeColor;
    context.strokeStyle = indicator.strokeColor;
    context.lineWidth = indicator.strokeWidth;
    context.fill();
    context.stroke();
    context.restore();
  }
  context.fillStyle = activeColor;
  const cue = line.leadInCue;
  if (cue && position >= cue.startSeconds && position < cue.endSeconds) {
    const progress = (position - cue.startSeconds) / (cue.endSeconds - cue.startSeconds);
    const direction = rtl ? 1 : -1;
    const edge = x + direction * (cue.gap + cue.width / 2);
    const available = rtl ? timing.bounds.width - cue.inset - edge : edge - cue.inset;
    const center = edge + direction * Math.max(0, Math.min(cue.travel, available - cue.width / 2)) * (1 - progress);
    context.save();
    context.globalAlpha = 1;
    context.beginPath();
    context.roundRect(center - cue.width / 2, y - cue.height / 2, cue.width, cue.height, cue.width / 2);
    context.lineWidth = Math.max(1, cue.width * .2);
    context.stroke();
    context.fill();
    context.restore();
  }
  if (line.leadIn && position < (line.syllables[0]?.startSeconds ?? 0) && position >= line.leadIn.startSeconds) {
    const duration = (line.syllables[0]?.startSeconds ?? 0) - line.leadIn.startSeconds;
    if (duration > 0) {
      const progress = clamp((position - line.leadIn.startSeconds) / duration);
      context.fillStyle = activeColor;
      const left = Math.min(line.leadIn.x, box.x), width = Math.max(0, box.x - left);
      context.fillRect(left, box.y + box.height * .85, width * progress, Math.max(2, size * .06));
    }
  }
}

/** Draw provider text as canvas text only; no provider markup enters the DOM. */
export function paintKaraFunLyrics(canvas: HTMLCanvasElement, timing: KaraFunTiming, position: number,
  options: KaraFunLyricsOptions = {}): void {
  const width = Math.max(1, Math.min(8192, options.width ?? (canvas.clientWidth || canvas.width || 640)));
  const height = Math.max(1, Math.min(8192, options.height ?? (canvas.clientHeight || canvas.height || 360)));
  const ratio = Math.max(1, Math.min(2, options.pixelRatio ?? (globalThis.devicePixelRatio || 1)));
  const bitmapWidth = Math.round(width * ratio), bitmapHeight = Math.round(height * ratio);
  if (canvas.width !== bitmapWidth) canvas.width = bitmapWidth;
  if (canvas.height !== bitmapHeight) canvas.height = bitmapHeight;
  const context = canvas.getContext('2d'); if (!context) return;
  context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, canvas.width, canvas.height);
  const scale = Math.min(width / timing.bounds.width, height / timing.bounds.height);
  context.setTransform(scale * ratio, 0, 0, scale * ratio,
    (width - timing.bounds.width * scale) / 2 * ratio - timing.bounds.x * scale * ratio,
    (height - timing.bounds.height * scale) / 2 * ratio - timing.bounds.y * scale * ratio);
  context.save();
  const frame = karaFunLyricFrame(timing, position);
  const primary = primarySingerPages(timing), primaryColor = options.primarySingerColor || KARAFUN_PRIMARY_SINGER_COLOR;
  const primaryProviderColor = timing.pages.find(page => primary.has(page) && page.activeColor)?.activeColor?.toLowerCase();
  for (const { page, opacity } of frame.pages) {
    context.globalAlpha = opacity;
    const activeColor = !options.respectPageColors && primary.has(page) ? primaryColor : page.activeColor || options.activeColor || '#0EB7FF';
    for (let index = 0; index < page.lines.length; index++) paintLine(context, page.lines[index], page, index, timing, position, options, activeColor);
  }
  context.globalAlpha = 1;
  for (const { cue, progress } of frame.countIns) {
    const cueColor = !cue.activeColor || !options.respectPageColors && cue.activeColor.toLowerCase() === primaryProviderColor ? primaryColor : cue.activeColor;
    const box = cue.box ?? { x: timing.bounds.width * .3, y: timing.bounds.height * .8, width: timing.bounds.width * .4, height: timing.bounds.height * .06 };
    const steps = Math.max(1, Math.min(32, cue.steps || 4)), gap = box.width / steps * .18, stepWidth = box.width / steps;
    for (let index = 0; index < steps; index++) {
      const active = progress * steps >= index + 1;
      context.fillStyle = (active ? cueColor : cue.inactiveColor) || (active ? options.activeColor || '#0EB7FF' : options.inactiveColor || '#FFFFF3');
      context.fillRect(box.x + index * stepWidth + gap / 2, box.y, Math.max(0, stepWidth - gap), box.height);
      if (cue.borderWidth > 0) {
        context.strokeStyle = (active ? cue.activeBorderColor : cue.inactiveBorderColor) || options.outlineColor || '#101020';
        context.lineWidth = cue.borderWidth; context.strokeRect(box.x + index * stepWidth + gap / 2, box.y, Math.max(0, stepWidth - gap), box.height);
      }
    }
  }
  context.restore();
}
