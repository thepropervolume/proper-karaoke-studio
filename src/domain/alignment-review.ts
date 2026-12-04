/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricLine } from './project';

export type AlignmentReview = ReadonlyMap<string, LyricLine>;

export function normalizeFlaggedCueIds(value: unknown, lines: readonly Pick<LyricLine, 'id' | 'text'>[]): string[] {
  if (!Array.isArray(value) || !value.length) return [];
  const ids = new Set(value);
  return lines.filter(line => line.text.trim() && ids.has(line.id)).map(line => line.id);
}

/** A successful sync replaces flags only for the cues it touched. */
export function updateAlignmentReview(previous: AlignmentReview, aligned: readonly LyricLine[], indexes: readonly number[]): AlignmentReview {
  const next = new Map(previous);
  const flagged = new Set(indexes);
  for (const [index, line] of aligned.entries()) {
    if (flagged.has(index)) next.set(line.id, line);
    else next.delete(line.id);
  }
  return next;
}

export function alignmentReviewCues(lines: readonly LyricLine[], review: AlignmentReview) {
  return lines.flatMap((line, index) => review.get(line.id) === line ? [{ line, index }] : []);
}

/** A flag belongs to the synchronized cue revision, not to the id forever. */
export function pruneAlignmentReview(lines: readonly LyricLine[], review: AlignmentReview): AlignmentReview {
  if (!review.size) return review;
  const current = alignmentReviewCues(lines, review);
  return current.length === review.size ? review : new Map(current.map(({ line }) => [line.id, line]));
}

export function reviewAuditionSpan(line: Pick<LyricLine, 'startSeconds' | 'endSeconds'>, duration: number) {
  const start = Math.max(0, Math.min(line.startSeconds, duration) - .8);
  // Keep some context on both sides. Long suspect cues can span several repetitions.
  const end = Math.min(duration, Math.max(start + 1, line.endSeconds + .8), start + 12);
  return { start, end };
}
