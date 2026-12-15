import type { LyricStyle } from '../domain/lyric-style';
import { seedTimedWords, type LyricLine } from '../domain/project';
import type { AppearancePreviewMode } from './appearance-sections';

export function lyricAppearanceDemo(mode: AppearancePreviewMode | undefined, lines: readonly LyricLine[], style: LyricStyle) {
  if (mode !== 'progress' && mode !== 'leadIn' && mode !== 'countdown') return undefined;
  const sources = lines.filter(line => line.text.trim()).slice(0, 2);
  const cue = (index: number, startSeconds: number, endSeconds: number): LyricLine => ({
    id: 'demo-' + index, text: sources[index]?.text ?? (index === 0 ? 'Ready when you are' : 'The next line starts here'),
    singer: sources[index]?.singer, startSeconds, endSeconds, words: [],
  });
  if (mode === 'progress') {
    return { lines: seedTimedWords([cue(0, 1.5, 4.2), cue(1, 4.2, 6.4)]), duration: 7, start: 0, end: 7, speed: 1 };
  }
  const first = cue(0, 1.5, 3.7);
  if (mode === 'leadIn' && !style.leadInCue.enabled) {
    return { lines: seedTimedWords([first]), duration: 4, start: 0, end: 4, speed: 1 };
  }
  // Give the real lyric renderer a gap that meets the current threshold.
  // Jump to the interesting part of the song without moving the editor playhead.
  const gap = mode === 'leadIn' ? Math.max(style.leadInCue.minimumGap, style.countdownBar.minimumBreak) : style.countdownBar.minimumBreak;
  const onset = first.endSeconds + gap + 1.5;
  const start = mode === 'leadIn' ? onset - 1.5 : first.endSeconds + .18;
  const end = onset + 2;
  return {
    lines: seedTimedWords([first, cue(1, onset, end)]), duration: end + .3,
    start, end, speed: Math.max(1, (end - start) / 7),
  };
}
