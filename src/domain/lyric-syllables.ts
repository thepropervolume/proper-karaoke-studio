/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import hyphen from 'hyphen/en-us';
import type { LyricLine, TimedWord } from './project';
import { lyricTextFields, lyricTimingInput, lyricTimingTokens, lyricWordTokens } from './lyric-timing-text';

const english = /^en(?:-[a-z0-9]+)*$/i;
// Work only on a single English word. Existing splits, escaped slashes,
// compounds, contractions, and accented words stay exactly as written.
const englishWord = /^([^\p{L}\p{M}\p{N}/\\]*)([A-Za-z]{4,64})([^\p{L}\p{M}\p{N}/\\]*)$/u;

function suggestParts(token: string) {
  const match = englishWord.exec(token);
  if (!match) return [];
  const [, prefix, word, suffix] = match;
  const lowercase = word.toLowerCase();
  const parts = hyphen.hyphenateSync(lowercase, { hyphenChar: '/' }).split('/');
  if (parts.length < 2 || parts.some(part => !part) || parts.join('') !== lowercase) return [];

  let offset = 0;
  return parts.map((part, index) => {
    const spelling = word.slice(offset, offset + part.length);
    offset += part.length;
    return (index === 0 ? prefix : '') + spelling + (index === parts.length - 1 ? suffix : '');
  });
}

function divideTime(word: TimedWord, parts: string[]): TimedWord[] {
  const step = (word.endSeconds - word.startSeconds) / parts.length;
  return parts.map((text, index) => ({
    text,
    startSeconds: word.startSeconds + step * index,
    endSeconds: index === parts.length - 1 ? word.endSeconds : word.startSeconds + step * (index + 1),
  }));
}

/** Suggest reviewable spelling breaks, while leaving new timings inside the original word. */
export function suggestLyricSyllables(line: LyricLine, language = 'en'): { line: LyricLine; splitWords: number } {
  const unchanged = { line, splitWords: 0 };
  if (!english.test(language) || (line.words.length && line.words.map(word => word.text).join('') !== line.text)) return unchanged;

  const timedWords = new Map<number, TimedWord>();
  let offset = 0;
  for (const word of line.words) {
    timedWords.set(offset, word);
    offset += word.text.length;
  }

  const replacements = new Map<TimedWord, TimedWord[]>();
  let splitWords = 0;
  let position = 0;
  const timingText = lyricWordTokens(lyricTimingInput(line)).map(token => {
    const plainToken = lyricTextFields(token).text;
    const existing = timedWords.get(position);
    position += plainToken.length;
    const parts = suggestParts(token);
    if (!parts.length) return token;
    if (line.words.length) {
      // Split only a complete, individually timed word. Imported custom
      // fragments and their timings must stay as they were.
      if (!existing || existing.text !== plainToken || !Number.isFinite(existing.startSeconds) ||
          !Number.isFinite(existing.endSeconds) || existing.startSeconds < 0 || existing.endSeconds <= existing.startSeconds) return token;
      replacements.set(existing, divideTime(existing, parts));
    }
    splitWords++;
    return parts.join('/');
  }).join('');
  if (!splitWords) return unchanged;
  const fields = lyricTextFields(timingText);
  if (fields.text !== line.text) return unchanged;
  const updated = { ...line, ...fields, words: line.words.flatMap(word => replacements.get(word) ?? [word]) };
  if (updated.words.length) {
    const tokens = lyricTimingTokens(updated);
    if (tokens.length !== updated.words.length || tokens.some((token, index) => token !== updated.words[index].text)) return unchanged;
  }
  return { line: updated, splitWords };
}
