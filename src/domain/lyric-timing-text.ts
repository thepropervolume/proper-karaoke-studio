import type { LyricLine, TimedWord } from './project';

const escapeSlash = (text: string) => text.replaceAll('/', '\\/');


/** The project and CLI use slash notation. Translate only at the editor boundary. */
export function displayTimingMarker(input: string, marker: string): string {
  if (marker === '/') return input;
  let text = '';
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (char === '\\' && input[index + 1] === '/') {
      text += '\\/';
      index++;
    } else if (char === '/') text += marker;
    else if (char === marker) text += '\\' + marker;
    else text += char;
  }
  return text;
}

export function canonicalTimingMarker(input: string, marker: string): string {
  if (marker === '/') return input;
  let text = '';
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    const next = input[index + 1];
    if (char === '\\' && (next === marker || next === '/')) {
      text += next === '/' ? '\\/' : next;
      index++;
    } else text += char === marker ? '/' : char;
  }
  return text;
}

export function lyricWordTokens(text: string): string[] {
  return text.match(/^\s*\S+\s*|\S+\s*/g) ?? [];
}

function parseTimingText(input: string) {
  const tokens: string[] = [];
  let pending = '';
  for (const part of input.match(/\\\/|\/|\s+|[^/\\\s]+|\\/g) ?? []) {
    if (part === '/') {
      if (pending.trim()) { tokens.push(pending); pending = ''; }
    } else if (part.trim()) {
      pending += part === '\\/' ? '/' : part;
    } else if (pending.trim()) {
      tokens.push(pending + part);
      pending = '';
    } else if (tokens.length) {
      tokens[tokens.length - 1] += part;
    } else {
      pending += part;
    }
  }
  if (pending.trim()) { tokens.push(pending); pending = ''; }
  const text = tokens.join('') + pending;
  return { text, tokens, timingText: input === escapeSlash(text) ? undefined : input };
}

export function lyricTextFields(input: string) {
  const { text, timingText } = parseTimingText(input);
  return { text, timingText };
}

export function savedLyricTimingText(text: string, input: unknown): string | undefined {
  return typeof input === 'string' && parseTimingText(input).text === text ? input : undefined;
}

function matchingWords(line: LyricLine): boolean {
  return line.words.length > 0 && line.words.map(word => word.text).join('') === line.text;
}

export function lyricTimingInput(line: LyricLine): string {
  if (line.timingText !== undefined) return line.timingText;
  if (!matchingWords(line)) return escapeSlash(line.text);
  // Timed imports can carry parts of a word without any Studio-specific metadata.
  return line.words.map(({ text }, index) => {
    const previous = line.words[index - 1]?.text;
    const boundary = previous && text && !/\s$/.test(previous) && !/^\s/.test(text);
    return (boundary ? '/' : '') + escapeSlash(text);
  }).join('');
}

export function lyricTimingTokens(line: LyricLine): string[] {
  if (line.timingText !== undefined) return parseTimingText(line.timingText).tokens;
  if (matchingWords(line)) return line.words.map(word => word.text);
  return lyricWordTokens(line.text);
}

/** Preserve existing endpoints. Estimate any new splits inside the original word's interval. */
export function remapTimedWords(words: readonly TimedWord[], tokens: readonly string[], interpolation: 'characters' | 'even' = 'characters'): TimedWord[] {
  if (!words.length || words.map(word => word.text).join('') !== tokens.join('')) return [];
  let source = 0, sourceOffset = 0, tokenOffset = 0;
  let boundaryOffset = 0;
  const offsets = interpolation === 'even' ? tokens.slice(0, -1).map(token => (boundaryOffset += token.length)) : [];
  let cachedSource = -1, interior: number[] = [];
  const findTime = (offset: number, start: boolean) => {
    while (source < words.length - 1) {
      const boundary = sourceOffset + words[source].text.length;
      if (offset < boundary || (!start && offset === boundary)) break;
      sourceOffset = boundary;
      source++;
    }
    const word = words[source];
    const index = offset - sourceOffset;
    if (index === 0) return word.startSeconds;
    if (index === word.text.length) return word.endSeconds;
    if (interpolation === 'even') {
      if (cachedSource !== source) {
        cachedSource = source;
        interior = offsets.filter(value => value > sourceOffset && value < sourceOffset + word.text.length);
      }
      const fraction = (interior.indexOf(offset) + 1) / (interior.length + 1);
      return word.startSeconds + (word.endSeconds - word.startSeconds) * fraction;
    }
    const fraction = word.text.slice(0, index).trim().length / Math.max(1, word.text.trim().length);
    return word.startSeconds + (word.endSeconds - word.startSeconds) * fraction;
  };
  return tokens.map(text => {
    const startSeconds = findTime(tokenOffset, true);
    tokenOffset += text.length;
    const endSeconds = Math.max(startSeconds, findTime(tokenOffset, false));
    return { text, startSeconds, endSeconds };
  });
}

export function editLyricTimingText(line: LyricLine, input: string, interpolation?: 'characters' | 'even'): LyricLine {
  if (input === lyricTimingInput(line)) return line;
  const { text, tokens, timingText } = parseTimingText(input);
  const words = text === line.text ? remapTimedWords(line.words, tokens, interpolation) : [];
  return { ...line, text, timingText, words };
}

/** Always edit against the cue at the start of typing, even after Select All / Backspace. */
export function editCueText(source: LyricLine, input: string) {
  const line = editLyricTimingText(source, input, 'even');
  const before = lyricTimingTokens(source), after = lyricTimingTokens(line);
  const changedCount = before.length !== after.length;
  if (line.text === source.text || !source.words.length || !after.length) return { line, changedCount };

  const old = source.words;
  const copy = (text: string, index: number) => ({ ...old[index], text });
  if (old.length === after.length) return { line: { ...line, words: after.map(copy) }, changedCount };
  // Keep unchanged ends anchored. For a shorter rewrite with no common text,
  // keep the outside beats and drop interior slots proportionally.
  let left = 0, right = 0;
  const limit = Math.min(old.length, after.length);
  const same = (i: number, j: number) => old[i].text.trim().toLowerCase() === after[j].trim().toLowerCase();
  while (left < limit && same(left, left)) left++;
  while (left + right < limit && same(old.length - 1 - right, after.length - 1 - right)) right++;
  const count = after.length - left - right, available = old.length - left - right;
  let start = available ? old[left].startSeconds : old[left - 1]?.endSeconds ?? source.startSeconds;
  let end = available ? old[old.length - 1 - right].endSeconds : old[left]?.startSeconds ?? source.endSeconds;
  // With no gap to insert into, split a neighbouring interval instead of
  // manufacturing zero-length words or moving the entire line.
  if (!available && count && end <= start) {
    if (left) {
      left--;
      start = old[left].startSeconds;
      end = old[left].endSeconds;
    } else {
      start = old[0].startSeconds;
      end = old[0].endSeconds;
      right--;
    }
  }
  const size = (end - start) / (after.length - left - right || 1);
  const words = after.map((text, index) => {
    if (index < left) return copy(text, index);
    if (index >= after.length - right) return copy(text, old.length - after.length + index);
    if (available >= count) return copy(text, left + Math.round((index - left) * (available - 1) / Math.max(1, count - 1)));
    return { text, startSeconds: start + (index - left) * size, endSeconds: start + (index + 1 - left) * size };
  });
  return { line: { ...line, words }, changedCount };
}
