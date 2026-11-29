/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import fontTools from '../src/main/lyric-fonts.cjs';
import { toAss } from '../src/domain/lyrics-formats';
import { defaultLyricStyle, type LyricStyle } from '../src/domain/lyric-style';
import { toPortableKitProject } from '../src/domain/project';
import { normalizeVideoPresentation } from '../src/domain/video-presentation';
import { exportKit, exportVideo } from '../src/main/studio-operations.cjs';
import { importKit } from '../src/main/kit-import.cjs';

test('custom lyric fonts are named, reusable, and included in portable kits', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'tpv-font-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fontFile = resolve('public/lyric-fonts/LiberationSerif-Bold.ttf');
  const library = fontTools.createFontLibrary(join(dir, 'library'));
  assert.deepEqual(await library.list(), []);
  const imported = await library.add(fontFile);
  assert.match(imported.family, /Liberation Serif/);
  assert.equal(imported.exportName, 'Liberation Serif Bold');
  assert.deepEqual(await library.add(fontFile), imported);
  assert.deepEqual(await library.list(), [imported]);
  assert.throws(() => fontTools.readFontNames(Buffer.alloc(100)), /font face/);
  const lyricStyle = { ...defaultLyricStyle, font: 'custom' as const, customFont: imported };
  assert.match(toAss('Song', 'Artist', 8, [], 'video', lyricStyle), /Style: Default,Liberation Serif Bold,/);
  const project = toPortableKitProject({ schema: 'com.thepropervolume.karaoke-studio', version: 1,
    title: 'Song', artist: '', durationSeconds: 8, lyrics: [], stems: [], lyricStyle });
  assert.equal(project.lyricStyle?.customFont?.path, 'fonts/lyric-font.ttf');
  const kit = join(dir, 'track.tpvkit');
  await exportKit({ manifest: JSON.stringify(project), lyrics: {}, stems: [], customFontPath: imported.path }, kit);
  const reopened = (await importKit(kit, join(dir, 'track.tpv.json'))).project;
  assert.equal(reopened.lyricStyle.font, 'custom');
  assert.deepEqual(await readFile(reopened.lyricStyle.customFont.path), await readFile(fontFile));
});

const hasLibass = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { windowsHide: true }).stdout?.includes(' subtitles ');

test('MP4 lyrics and title cards render the selected custom face instead of a fallback', { skip: !hasLibass, timeout: 90000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'tpv-mp4-font-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const ffmpeg = (args: string[]) => {
    const run = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { windowsHide: true, timeout: 30000 });
    if (run.status !== 0) throw new Error(run.error?.message || run.stderr.toString());
    return run.stdout;
  };
  const audio = join(dir, 'tone.wav');
  const duration = 3;
  ffmpeg(['-f', 'lavfi', '-i', `sine=frequency=330:duration=${duration}`, audio]);
  const title = 'IIIIIIIIIIIIIIII';
  const base = { ...defaultLyricStyle, textColor: '#ffffff', highlightColor: '#ffffff', outlineColor: '#000000' };
  const fontFile = resolve('public/lyric-fonts/LiberationMono-Bold.ttf');
  const customFont = await fontTools.describeLyricFont(fontFile);
  const presentation = normalizeVideoPresentation({ titleCard: {
    enabled: true, placement: 'opening', duration: 1, enter: 'cut', exit: 'cut', backgroundColor: '#000000',
  } });
  const render = (name: string, lyricStyle: LyricStyle) => exportVideo({
    title, artist: '', duration, backgroundColor: '#000000', ffmpegPath: 'ffmpeg',
    stems: [{ path: audio, volume: 1 }], lyrics: [{ id: 'one', text: title, startSeconds: 2.5, endSeconds: 2.9, words: [] }],
    lyricStyle, videoPresentation: presentation,
  }, join(dir, `${name}.mp4`));
  const glyphs = (video: string, time: string) => {
    const width = 1200, height = 220;
    const frame = ffmpeg(['-ss', time, '-i', video, '-frames:v', '1', '-vf', `crop=${width}:${height}:360:430`,
      '-c:v', 'rawvideo', '-threads', '1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-']);
    assert.equal(frame.length, width * height);
    let first = width, last = -1, pixels = 0;
    for (let at = 0; at < frame.length; at++) {
      if (frame[at] < 180) continue;
      const x = at % width;
      first = Math.min(first, x);
      last = Math.max(last, x);
      pixels++;
    }
    return { width: last - first + 1, pixels };
  };
  const mono = await render('mono', { ...base, font: 'mono' });
  const sans = await render('sans', { ...base, font: 'sans' });
  // A project saved by an older release has the PostScript name and a font path in its style.
  const custom = await render('custom', { ...base, font: 'custom', customFont: { ...customFont, exportName: 'LiberationMono-Bold' } });
  for (const [scene, time] of [['title', '0.50'], ['lyrics', '2.65']]) {
    const expected = glyphs(mono, time);
    const fallback = glyphs(sans, time);
    const actual = glyphs(custom, time);
    // Monospace capital I is wider than the sans-serif control. Its bright
    // pixels also verify the weight of the imported bold face.
    assert.ok(expected.width > fallback.width * 1.5, `${scene}: fixtures must distinguish the faces`);
    assert.ok(Math.abs(actual.width - expected.width) <= 4, `${scene}: ${actual.width}px wide, expected ${expected.width}px`);
    assert.ok(Math.abs(actual.pixels - expected.pixels) <= expected.pixels * .08, `${scene}: the custom face must retain the same ink coverage as the bundled bold face`);
  }
});
