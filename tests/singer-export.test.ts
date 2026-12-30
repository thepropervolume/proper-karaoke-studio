import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cdgLyricColors, toAss, toTitleAss, toTitleFooterAss } from '../src/domain/lyrics-formats';
import type { LyricLine } from '../src/domain/project';
import { defaultLyricStyle } from '../src/domain/lyric-style';
import { defaultTitleCard, normalizeTitleCard } from '../src/domain/video-presentation';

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

test('video export preserves translucent singer and title ink while CD+G composites over black', () => {
  const style = { ...lyricStyle, singerColors: [{ color: '#ff000080', upcomingColor: '#ff800040' }, { color: '#0000ff' }] };
  const ass = toAss('Song', 'Artist', 6, duet, 'video', style, undefined, singers);
  const events = ass.split('\n');
  assert.match(events.find(line => line.endsWith('First turn'))!, /\\1c&H0000ff&\\2c&H0080ff&\\1a&H7f&\\2a&Hbf&/);
  const markers = events.filter(line => line.includes('\\an7\\pos(44,') && line.includes('\\p1'));
  assert.ok(!markers.some(line => /\\1c&H0080ff&/.test(line)), 'the marker never switches to the upcoming ink');
  assert.ok(markers.some(line => /\\1c&H0000ff&\\1a&H7f&/.test(line)), 'the singer-change indicator uses sung ink and alpha before the lyric starts');
  assert.ok(markers.some(line => line.includes('\\fade(')), 'indicators fade with the same rows');
  const cdg = toAss('Song', 'Artist', 6, duet, 'cdg', style, undefined, singers);
  assert.doesNotMatch(cdg, /\\an7\\pos\(44,/);
  assert.deepEqual(cdgLyricColors(duet, style, singers)?.[0], { activeColor: '#800000', inactiveColor: '#402000' });

  const card = normalizeTitleCard({ ...defaultTitleCard, footer: 'Credit', footerColor: '#00ff0080', subtitleColor: '#0000ff00', textColor: '#ff000040' });
  const title = toTitleAss('Song', 'Artist', card);
  assert.match(title, /\\1c&H0000ff&\\1a&Hbf&.*Song/);
  assert.match(title, /\\1c&Hff0000&\\1a&Hff&.*Artist/);
  assert.match(toTitleFooterAss(card, style), /\\1c&H00ff00&\\1a&H7f&.*Credit/);
});
