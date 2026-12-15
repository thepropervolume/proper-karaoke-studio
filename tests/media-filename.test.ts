/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { projectOutputBase } from '../src/main/media-filename.cjs';

test('project exports suggest the artist and track with a portable basename', () => {
  assert.equal(projectOutputBase({ artist: ' Sigur Rós ', title: 'Stefán' }), 'Sigur Rós - Stefán');
  assert.equal(projectOutputBase({ artist: 'AC/DC', title: 'High Voltage: Live' }), 'AC-DC - High Voltage- Live');
  assert.equal(projectOutputBase({ artist: '', title: 'Song Title' }), 'Song Title');
  assert.equal(projectOutputBase({ artist: 'Artist', title: '' }), 'Untitled');
  assert.equal(projectOutputBase({ title: '...' }), 'Untitled');
  assert.equal(projectOutputBase({ title: 'CON' }), '_CON');
});

test('long metadata keeps room for the track without breaking multibyte characters', () => {
  const result = projectOutputBase({ artist: '🎵'.repeat(90), title: 'Song' });
  assert.equal(result, '🎵'.repeat(25) + ' - Song');
  const longTrack = projectOutputBase({ artist: 'Artist', title: '曲'.repeat(90) });
  assert.match(longTrack, /^Artist - 曲+$/u);
  assert.ok(Buffer.byteLength(longTrack) <= 220);
});
