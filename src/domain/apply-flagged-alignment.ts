/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { alignmentLinesToReview, applyForcedAlignment, type ForcedAlignedWord } from './forced-alignment';
import type { LyricLine } from './project';

type Span = { startIndex: number; endIndex: number };
type Section = Span & { words: readonly ForcedAlignedWord[]; duration: number; reviewLineIndexes?: readonly number[] };
type Issue = Span & { message: string };

export function applyFlaggedAlignment(lines: readonly LyricLine[], sections: readonly Section[], initialIssues: readonly Issue[]) {
  const lyrics = lines.slice();
  const changed = new Set<string>();
  const resolved: string[] = [];
  const updates: { aligned: LyricLine[]; review: number[] }[] = [];
  const issues = [...initialIssues];
  for (const { startIndex, endIndex, words, duration, reviewLineIndexes } of sections) {
    try {
      const aligned = applyForcedAlignment(lines.slice(startIndex, endIndex + 1), words, duration);
      const review = alignmentLinesToReview(aligned, reviewLineIndexes);
      aligned.forEach((line, index) => {
        lyrics[startIndex + index] = line;
        changed.add(line.id);
        if (!review.includes(index)) resolved.push(line.id);
      });
      updates.push({ aligned, review });
    } catch (cause) { issues.push({ startIndex, endIndex, message: cause instanceof Error ? cause.message : String(cause) }); }
  }
  return { lyrics, changed, resolved, updates, issues };
}
