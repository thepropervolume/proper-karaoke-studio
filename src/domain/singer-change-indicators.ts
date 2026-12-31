import type { KaraFunSingerIndicator } from '../shared/from-booth/domain/karafun-kit-timing';
import type { LyricSinger } from './singers';

type IndicatorRow = { showAt: number; hideAt: number; centerY: number; fontSize: number; singer: LyricSinger };

export const singerIndicatorKeyline = '#f6f2ff66';

/** Rows arrive in lyric order. A row cycling to the top is not a new entrance. */
export function planSingerIndicators(rows: readonly IndicatorRow[], width: number): (KaraFunSingerIndicator | undefined)[] {
  const multiple = new Set(rows.map(row => row.singer)).size > 1;
  const markerWidth = Math.max(4, Math.round(width * .005));
  let visibleUntil = -Infinity;
  return rows.map((row, index) => {
    const entrance = row.singer !== rows[index - 1]?.singer || row.showAt > visibleUntil + 1e-6;
    visibleUntil = Math.max(visibleUntil, row.hideAt);
    if (!multiple || !entrance) return undefined;
    const height = Math.max(markerWidth, Math.round(row.fontSize * .66));
    return { x: Math.round(width * .023), y: row.centerY - height / 2,
      width: markerWidth, height, strokeWidth: 1.5, strokeColor: singerIndicatorKeyline,
      ranges: [{ startSeconds: row.showAt, endSeconds: row.hideAt }] };
  });
}
