/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findLyrics, replaceLyrics } from '../src/domain/lyric-search';
import { lyricTimingTokens } from '../src/domain/lyric-timing-text';
import { DEFAULT_STUDIO_SHORTCUTS, studioShortcutForEvent } from '../src/domain/studio-shortcuts';
import type { LyricLine } from '../src/domain/project';

const first: LyricLine = {
  id: 'a', singer: 2, startSeconds: 1, endSeconds: 7, text: 'Now turning again again', timingText: 'Now turn/ing again again',
  words: [
    { text: 'Now ', startSeconds: 1.1, endSeconds: 1.5 },
    { text: 'turn', startSeconds: 2, endSeconds: 2.2 },
    { text: 'ing ', startSeconds: 2.4, endSeconds: 3 },
    { text: 'again ', startSeconds: 4, endSeconds: 5 },
    { text: 'again', startSeconds: 5.5, endSeconds: 6.9 },
  ],
};
const second: LyricLine = { id: 'b', text: 'Why (twice)?', startSeconds: 10, endSeconds: 13, words: [] };

test('Ctrl+F and Cmd+F are rebindable lyric search shortcuts while editing text', () => {
  for (const key of ['ctrlKey', 'metaKey']) {
    const event = { code: 'KeyF', [key]: true, target: { closest: (selector: string) => selector.startsWith('input') } } as unknown as KeyboardEvent;
    assert.equal(studioShortcutForEvent(DEFAULT_STUDIO_SHORTCUTS, event, false), 'find-lyrics');
  }
});

test('search matches rendered text, repeated words and syllables with exact seek positions', () => {
  const lines = [first, second];
  assert.equal(findLyrics(lines, { pattern: 'TURNING' })[0].startSeconds, 2);
  assert.equal(findLyrics(lines, { pattern: 'TURNING', caseSensitive: true }).length, 0);
  assert.equal(findLyrics(lines, { pattern: 'ing' })[0].startSeconds, 2.4);
  assert.deepEqual(findLyrics(lines, { pattern: 'again' }).map(hit => hit.startSeconds), [4, 5.5]);
  assert.equal(findLyrics(lines, { pattern: '(twice)?' })[0].startSeconds, 10);
  assert.throws(() => findLyrics(lines, { pattern: '[', regex: true }), /regular expression/i);
  assert.throws(() => findLyrics(lines, { pattern: '' }), /search term/);
  const punctuation = '[*.?^$+{}()|\\/]';
  assert.equal(findLyrics([{ ...second, text: punctuation }], { pattern: punctuation })[0].text, punctuation);
});

test('one replacement and regex capture replacements keep line, singer, syllable and all unchanged word times', () => {
  const lines = [first, second];
  const single = replaceLyrics(lines, {}, findLyrics(lines, { pattern: 'again' }).slice(0, 1), 'twice');
  assert.equal(single.lines[0].text, 'Now turning twice again');
  assert.equal(single.lines[0].words[4].startSeconds, 5.5);
  assert.equal(single.lines[1], second);
  assert.equal(first.text, 'Now turning again again');
  const hits = findLyrics(lines, { pattern: '(?<stem>turn)(ing)', regex: true });
  const edited = replaceLyrics(lines, {}, hits, 'danc$2').lines[0];
  assert.equal(edited.text, 'Now dancing again again');
  assert.equal(edited.timingText, 'Now danc/ing again again');
  assert.equal(edited.singer, 2);
  assert.deepEqual(edited.words.map(({ startSeconds, endSeconds }) => [startSeconds, endSeconds]),
    first.words.map(({ startSeconds, endSeconds }) => [startSeconds, endSeconds]));
  assert.equal(replaceLyrics(lines, {}, hits, '$<stem>$2').lines[0], first);
  assert.equal(replaceLyrics(lines, {}, findLyrics(lines, { pattern: 'again' }), '$1').lines[0].text, 'Now turning $1 $1');
});

test('insertion, deletion and multiword replacement reflow only changed timing and preserve punctuation', () => {
  const lines = [first, second];
  const updated = replaceLyrics(lines, {}, findLyrics(lines, { pattern: 'again' }).slice(0, 1), 'once more').lines[0];
  assert.deepEqual(updated.words.slice(3).map(word => [word.text, word.startSeconds, word.endSeconds]), [
    ['once ', 4, 4.5], ['more ', 4.5, 5], ['again', 5.5, 6.9],
  ]);
  assert.equal(updated.timingText, 'Now turn/ing once more again');
  const deleted = replaceLyrics(lines, {}, findLyrics(lines, { pattern: 'again ' }), '').lines[0];
  assert.equal(deleted.words[3].startSeconds, 5.5);
  assert.equal(deleted.text, 'Now turning again');
  const inserted = replaceLyrics(lines, {}, findLyrics(lines, { pattern: '^', regex: true }), 'New ').lines[0];
  assert.equal(inserted.words[1].startSeconds, 1.1);
  assert.equal(inserted.words[0].endSeconds, 1.1);
  const literalSlash = replaceLyrics(lines, {}, findLyrics(lines, { pattern: 'Why' }), 'Why/when').lines[1];
  assert.deepEqual(lyricTimingTokens(literalSlash), ['Why/when ', '(twice)?']);
  assert.throws(() => replaceLyrics([second, first], {}, findLyrics(lines, { pattern: 'again' }), 'a'), /changed/);
});

test('search keeps partial timing drafts and preserves legacy word labels and line times', () => {
  const draft = { b: [{ startSeconds: 10.5 }, { endSeconds: 12.5 }] };
  const updated = replaceLyrics([second], draft, findLyrics([second], { pattern: 'Why' }), 'When');
  assert.deepEqual(updated.wordTimingDrafts, draft);
  assert.equal(updated.lines[0].words.length, 0);
  const legacy = { ...first, words: first.words.map(word => ({ ...word, text: word.text.trim() })) };
  const result = replaceLyrics([legacy], {}, findLyrics([legacy], { pattern: 'Now' }), 'Soon');
  assert.equal(result.lines[0].words[4].startSeconds, 5.5);
  assert.equal(result.lines[0].startSeconds, 1);
  assert.equal(result.lines[0].endSeconds, 7);
});
