import type { LyricLine, TimedWord } from './project';
import { syllableGroups } from './syllable-boundaries';
import { lyricTimingTokens, lyricWordTokens, remapTimedWords } from './lyric-timing-text';

export type ForcedAlignedWord = { word: string; start: number; end: number };

function comparable(value: string): string {
  return value.normalize('NFKD').toLocaleLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '');
}

/** Reconcile provider tokenization only when the full lexical sequence still matches. */
export function matchProviderWords(lyrics: readonly string[], aligned: readonly ForcedAlignedWord[]): readonly ForcedAlignedWord[] {
  const reference = lyrics.flatMap(lyricWordTokens).map(word => word.trim());
  const keys = reference.map(comparable);
  if (aligned.length === keys.length && aligned.every((word, index) => comparable(word.word) === keys[index])) return aligned;
  if (aligned.some((word, index) => index > 0 && word.start < aligned[index - 1].start)) return aligned;
  const acoustic = aligned.map(word => ({ text: comparable(word.word), startSeconds: word.start, endSeconds: word.end }))
    .filter(word => word.text);
  const matches = remapTimedWords(acoustic, keys.filter(Boolean));
  // Let the strict mapper report the mismatch without discarding any existing cue timing.
  if (!matches.length) return aligned;
  let index = 0;
  return reference.map((word, position) => {
    if (keys[position]) {
      const match = matches[index++];
      return { word, start: match.startSeconds, end: match.endSeconds };
    }
    // A punctuation-only token has no acoustic boundary. Attach it to a nearby word.
    const previous = matches[index - 1];
    const next = matches[index];
    if (!previous) return { word, start: next.startSeconds, end: Math.min(next.endSeconds, next.startSeconds + 0.001) };
    const end = Math.min(previous.endSeconds, next ? Math.max(previous.startSeconds + 0.001, next.startSeconds) : previous.endSeconds);
    return { word, start: Math.max(previous.startSeconds, end - 0.001), end };
  });
}

function alignSyllables(line: LyricLine, words: TimedWord[]): TimedWord[] {
  const fragments = remapTimedWords(words, lyricTimingTokens(line), 'even');
  if (!fragments.length || fragments.length !== line.words.length
    || fragments.some(({ text }, index) => text !== line.words[index].text)) return fragments;
  for (const group of syllableGroups(line)) {
    const aligned = words[group.lexicalIndex];
    const span = group.endSeconds - group.startSeconds;
    const original = line.words.slice(group.first, group.last + 1);
    if (!aligned || original.some(({ startSeconds, endSeconds }, index) =>
      startSeconds < group.startSeconds || endSeconds <= startSeconds || endSeconds > group.endSeconds
      || index > 0 && startSeconds < original[index - 1].endSeconds - .001)) continue;
    // A resync moves the lexical word. Retain the user's relative syllable lengths inside it.
    const time = (value: number) => aligned.startSeconds + (value - group.startSeconds) * (aligned.endSeconds - aligned.startSeconds) / span;
    original.forEach((word, index) => {
      fragments[group.first + index] = { ...word, startSeconds: time(word.startSeconds), endSeconds: time(word.endSeconds) };
    });
  }
  return fragments;
}

/** Apply timestamps from a forced aligner while preserving the user's exact lyric text and line breaks. */
export function applyForcedAlignment(lines: readonly LyricLine[], aligned: readonly ForcedAlignedWord[], duration: number): LyricLine[] {
  const tokens = lines.flatMap((line, lineIndex) => lyricWordTokens(line.text).map(text => ({ lineIndex, text })));
  if (!tokens.length) throw new Error('Add lyric text before synchronizing.');
  if (aligned.length !== tokens.length) {
    throw new Error(`The aligner returned ${aligned.length} word timings for ${tokens.length} lyric words. Try a vocal stem or correct the lyrics, then try again.`);
  }

  let previousStart = -1;
  const words = aligned.map((item, index) => {
    if (comparable(item.word) !== comparable(tokens[index].text)) {
      throw new Error(`The alignment did not match “${tokens[index].text.trim()}” to the supplied lyrics. Your lyric text was kept unchanged.`);
    }
    if (!Number.isFinite(item.start) || !Number.isFinite(item.end) || item.start < 0 || item.end <= item.start || item.end > duration + 0.5 || item.start < previousStart) {
      throw new Error('The aligner returned invalid or out-of-order timestamps. Your existing lyric timing was kept unchanged.');
    }
    previousStart = item.start;
    return { ...tokens[index], startSeconds: item.start, endSeconds: item.end };
  });

  return lines.map((line, lineIndex) => {
    const lineWords = words.filter(word => word.lineIndex === lineIndex).map(({ text, startSeconds, endSeconds }) => ({ text, startSeconds, endSeconds }));
    if (!lineWords.length) return { ...line, words: [] };
    // The aligner matches sung words. Keep the editor's splits within each newly aligned interval.
    const fragments = alignSyllables(line, lineWords);
    return {
      ...line, startSeconds: lineWords[0].startSeconds, endSeconds: lineWords.at(-1)!.endSeconds,
      words: fragments.length ? fragments : lineWords,
    };
  });
}

/** A timing stretched over a long pause can indicate a match to another repetition. */
export function alignmentLinesToReview(lines: readonly LyricLine[], reported: readonly number[] = []): number[] {
  const review = new Set(reported.filter(index => Number.isInteger(index) && index >= 0 && index < lines.length));
  for (const [index, line] of lines.entries()) {
    const longPause = line.words.some((word, position) => word.endSeconds - word.startSeconds >= 3
      || position > 0 && word.startSeconds - line.words[position - 1].endSeconds >= 1.5);
    if (longPause) review.add(index);
  }
  return [...review].sort((first, second) => first - second);
}
