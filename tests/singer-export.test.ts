import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cdgLyricColors, toAss } from '../src/domain/lyrics-formats';
import type { LyricLine } from '../src/domain/project';
import { defaultLyricStyle } from '../src/domain/lyric-style';

const lyricStyle = { ...defaultLyricStyle, textColor: '#ffffff' };
const singers = [{ name: 'Casey', color: '#ff0000' }, { name: 'Jamie', color: '#0000ff' }];
const duet: LyricLine[] = [
  { id: 'one', text: 'First turn', startSeconds: 2, endSeconds: 4, words: [] },
  { id: 'two', text: 'Second turn', startSeconds: 3, endSeconds: 5, words: [], singer: 2 },
];

test('ASS colors each singer’s timed highlight and upcoming lyrics', () => {
  const ass = toAss('Song', 'Artist', 6, duet, 'video', lyricStyle, undefined, singers);
  const dialogue = ass.split('\n').filter(line => line.startsWith('Dialogue: 0,'));
  assert.equal(dialogue.length, 2);
  assert.match(dialogue[0], /\\1c&H0000ff&\\2c&H7373ff&.*First turn/);
  assert.match(dialogue[1], /\\1c&Hff0000&\\2c&Hff7373&.*Second turn/);
});

test('CD+G uses stable singer markers and keeps real ink colors in its palette', () => {
  const ass = toAss('Song', 'Artist', 6, duet, 'cdg', lyricStyle, undefined, singers);
  const dialogue = ass.split('\n').filter(line => line.startsWith('Dialogue: 0,'));
  assert.match(dialogue[0], /\\1c&Hff00ff&\\2c&H0000ff&.*First turn/);
  assert.match(dialogue[1], /\\1c&Hff55ff&\\2c&H0055ff&.*Second turn/);
  assert.deepEqual(cdgLyricColors(duet, lyricStyle, singers), [
    { activeColor: '#ff0000', inactiveColor: '#ff7373' },
    { activeColor: '#0000ff', inactiveColor: '#7373ff' },
  ]);
  const legacy = toAss('Song', 'Artist', 6, duet.slice(0, 1), 'cdg', lyricStyle);
  assert.equal(cdgLyricColors(duet.slice(0, 1), lyricStyle), undefined);
  assert.doesNotMatch(legacy, /\\1c/);
});

test('sparse singer assignments use the same fallback paint as a configured group', () => {
  const sparse = [{ ...duet[1], singer: 4 as const }];
  const palette = cdgLyricColors(sparse, lyricStyle);
  assert.equal(palette?.length, 4);
  assert.notEqual(palette?.[0].activeColor, palette?.[0].inactiveColor);
  assert.notEqual(palette?.[3].activeColor, palette?.[0].activeColor);
  const ass = toAss('Song', 'Artist', 6, sparse, 'cdg', lyricStyle);
  assert.match(ass, /\\1c&Hffffff&\\2c&H00ffff&.*Second turn/);
});
