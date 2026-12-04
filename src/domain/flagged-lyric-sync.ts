/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import type { LyricLine } from './project';
import type { LyricSyncSelection } from './lyric-sync-scope';

type CueRange = Pick<LyricSyncSelection, 'startIndex' | 'endIndex'>;
type AudioRange = { startSeconds: number; endSeconds: number };
export type FlaggedSyncSection = CueRange & AudioRange;
export type FlaggedSyncIssue = CueRange & { message: string };

const minimumAudioSeconds = .1;
const contextSeconds = 2;
// Match the local drift repair budget when a cue has no useful times of its own.
const maximumInferredSeconds = 70;

function usableCue(line: LyricLine, duration: number): boolean {
  return Number.isFinite(line.startSeconds) && Number.isFinite(line.endSeconds)
    && line.startSeconds >= 0 && line.startSeconds < duration && line.endSeconds > line.startSeconds
    && line.endSeconds <= duration + .02;
}

function evenlyEstimated(lines: readonly LyricLine[]): boolean {
  const width = (lines.at(-1)?.endSeconds ?? 0) / lines.length;
  // New text is laid out on an exact grid until it has been timed.
  return width > 0 && lines.every((line, index) => !line.words.length
    && Math.abs(line.startSeconds - width * index) < .001
    && Math.abs(line.endSeconds - width * (index + 1)) < .001);
}

function audioWindow(lines: readonly LyricLine[], group: CueRange, duration: number): AudioRange | string {
  const { startIndex, endIndex } = group;
  const selected = lines.slice(startIndex, endIndex + 1);
  if (selected.some(line => !line.text.trim())) return 'Add text or clear the flag on the empty cue.';
  if (selected.length > 500) return 'Sync up to 500 cues at a time.';

  const before = lines[startIndex - 1], after = lines[endIndex + 1];
  if (before && !usableCue(before, duration) || after && !usableCue(after, duration)) {
    return 'Time the neighboring cues or choose a manual audio range.';
  }
  const lower = before?.endSeconds ?? 0;
  const upper = Math.min(after?.startSeconds ?? duration, duration);
  if (upper - lower < minimumAudioSeconds) return 'Neighboring cues overlap or leave too little audio. Choose a manual audio range.';

  const timed = selected.filter(line => usableCue(line, duration));
  const startKnown = timed[0] === selected[0];
  const endKnown = timed.at(-1) === selected.at(-1);
  if (!startKnown && !before || !endKnown && !after) {
    return 'Set times for this section or choose a manual audio range.';
  }

  const start = startKnown ? timed.reduce((value, line) => Math.min(value, line.startSeconds), upper) : lower;
  const end = endKnown ? timed.reduce((value, line) => Math.max(value, line.endSeconds), lower) : upper;
  let startSeconds = Math.max(lower, start - contextSeconds);
  let endSeconds = Math.min(upper, end + contextSeconds);
  if (start >= upper || end <= lower) {
    // A badly drifted cue can still be repaired from two close, timed neighbors.
    if (!before || !after || upper - lower > maximumInferredSeconds) return 'The cue sits outside its timed neighbors. Choose a manual audio range.';
    startSeconds = lower;
    endSeconds = upper;
  }
  if (endSeconds - startSeconds < minimumAudioSeconds || (!startKnown || !endKnown) && endSeconds - startSeconds > maximumInferredSeconds) {
    return 'There is no short, reliably bounded section for these cues. Choose a manual audio range.';
  }
  if (lines.some((line, index) => (index < startIndex || index > endIndex) && usableCue(line, duration)
    && line.startSeconds < endSeconds && line.endSeconds > startSeconds)) {
    return 'Another cue overlaps this section. Choose a manual audio range.';
  }
  return { startSeconds, endSeconds };
}

/** Send neighboring flagged cues together without taking unrelated lyrics or long surrounding gaps. */
export function planFlaggedLyricSync(lines: readonly LyricLine[], ids: ReadonlySet<string>, audioDuration: number) {
  const duration = Math.min(3600, audioDuration);
  const groups: CueRange[] = [];
  for (const [index, line] of lines.entries()) {
    if (!ids.has(line.id)) continue;
    const previous = groups.at(-1);
    const prior = lines[index - 1];
    // An instrumental break separates jobs even when no cue occurs inside it.
    const longGap = prior && usableCue(prior, duration) && usableCue(line, duration)
      && line.startSeconds - prior.endSeconds > 2 * contextSeconds;
    if (previous && previous.endIndex === index - 1 && !longGap) previous.endIndex = index;
    else groups.push({ startIndex: index, endIndex: index });
  }
  const sections: FlaggedSyncSection[] = [];
  const issues: FlaggedSyncIssue[] = [];
  const unavailable = !Number.isFinite(audioDuration) || duration <= 0 ? 'Choose audio with a known duration.'
    : evenlyEstimated(lines) ? 'Set approximate cue times before syncing flags, or choose a manual audio range.' : undefined;
  for (const group of groups) {
    const window = unavailable ?? audioWindow(lines, group, duration);
    if (typeof window === 'string') issues.push({ ...group, message: window });
    else sections.push({ ...group, ...window });
  }
  return { sections, issues };
}
