import type { KaraFunSingerIndicator } from '../shared/from-booth/domain/karafun-kit-timing';
import type { LyricSinger } from './singers';

type IndicatorRow = { showAt: number; hideAt: number; centerY: number; fontSize: number; singer: LyricSinger };

export const singerIndicatorKeyline = '#f6f2ff66';

/** Mark the first visible row of each consecutive run in visual order. */
export function planSingerIndicators(rows: readonly IndicatorRow[], width: number): (KaraFunSingerIndicator | undefined)[] {
  const markers: (KaraFunSingerIndicator | undefined)[] = rows.map(() => undefined);
  if (new Set(rows.map(row => row.singer)).size < 2) return markers;

  const changes = new Map<number, { enter: number[]; leave: number[] }>();
  const at = (time: number) => {
    if (!changes.has(time)) changes.set(time, { enter: [], leave: [] });
    return changes.get(time)!;
  };
  rows.forEach((row, index) => {
    at(row.showAt).enter.push(index);
    at(row.hideAt).leave.push(index);
  });
  const times = [...changes.keys()].sort((a, b) => a - b);
  const visible = new Set<number>();
  const markerWidth = Math.max(4, Math.round(width * .005));
  for (let i = 0; i + 1 < times.length; i++) {
    const startSeconds = times[i], endSeconds = times[i + 1];
    const { enter, leave } = at(startSeconds);
    for (const row of leave) visible.delete(row);
    for (const row of enter) visible.add(row);
    const ordered = [...visible].sort((a, b) => rows[a].centerY - rows[b].centerY || a - b);
    let previous: LyricSinger | undefined;
    for (const index of ordered) {
      const row = rows[index];
      if (row.singer === previous) continue;
      previous = row.singer;
      const height = Math.max(markerWidth, Math.round(row.fontSize * .66));
      // Stay outside the lead-in's 3.5% inset even for the widest lyric line.
      const marker = markers[index] ??= { x: Math.round(width * .023), y: row.centerY - height / 2,
        width: markerWidth, height, strokeWidth: 1.5, strokeColor: singerIndicatorKeyline, ranges: [] };
      const last = marker.ranges.at(-1);
      if (last?.endSeconds === startSeconds) last.endSeconds = endSeconds;
      else marker.ranges.push({ startSeconds, endSeconds });
    }
  }
  return markers;
}
