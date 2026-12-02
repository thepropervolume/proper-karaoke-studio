/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
export const DEFAULT_SYLLABLE_MARKER = '|';

export function isSyllableMarker(value: unknown): value is string {
  // Visible ASCII punctuation, with backslash reserved for escaping a literal marker.
  return typeof value === 'string' && value.length === 1 &&
    /^[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]$/.test(value) && value !== '\\';
}

export function validateSyllableMarker(value: unknown): string {
  if (!isSyllableMarker(value)) {
    throw new Error('Choose one punctuation character for the syllable split marker, such as |, /, or ~. Backslash is reserved for escaping.');
  }
  return value;
}
