/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricBar } from '../domain/lyric-style';

// The lyric painter has already set the canvas transform to video coordinates.
export function paintStudioBars(canvas: HTMLCanvasElement, bars: readonly LyricBar[], position: number) {
  const context = canvas.getContext('2d');
  if (!context) return;
  context.save();
  // Keep upcoming lyrics readable above a centered countdown.
  context.globalCompositeOperation = 'destination-over';
  for (const { start, end, x, y, width, height, border, style } of bars) {
    if (position < start || position >= end || !style.opacity) continue;
    const progress = (position - start) / (end - start);
    const innerWidth = width - 2 * border, innerHeight = height - 2 * border;
    const fillWidth = innerWidth * progress;
    context.globalAlpha = style.opacity;
    if (border) {
      context.fillStyle = style.borderColor;
      context.fillRect(x, y, width, border);
      context.fillRect(x, y + height - border, width, border);
      context.fillRect(x, y + border, border, innerHeight);
      context.fillRect(x + width - border, y + border, border, innerHeight);
    }
    context.fillStyle = style.trackColor;
    context.fillRect(x + border + fillWidth, y + border, innerWidth - fillWidth, innerHeight);
    context.fillStyle = style.fillColor;
    context.fillRect(x + border, y + border, fillWidth, innerHeight);
  }
  context.restore();
}
