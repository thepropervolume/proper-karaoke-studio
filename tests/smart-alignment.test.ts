/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import smartAlignment from '../src/main/smart-alignment.cjs';

const { alignSmart, activityFromPcm } = smartAlignment;

function cue(text: string, startSeconds: number, endSeconds: number, words = []) {
  return { text, startSeconds, endSeconds, words };
}

const cues = [
  cue('First line', 0.65, 1.75),
  cue('Second line', 2.4, 4.75),
  cue('Third line', 5.4, 6.65),
  cue('Final line', 8, 9.8),
];

const original = [
  { word: 'First', start: 0.65, end: 1.1 }, { word: 'line', start: 1.18, end: 1.75 },
  { word: 'Second', start: 2.4, end: 4.25 }, { word: 'line', start: 4.55, end: 4.75 },
  { word: 'Third', start: 5.4, end: 5.9 }, { word: 'line', start: 6.2, end: 6.65 },
  { word: 'Final', start: 8, end: 8.6 }, { word: 'line', start: 9, end: 9.8 },
];
const corrected = [
  ...original.slice(0, 2), { word: 'Second', start: 4.02, end: 4.3 }, original[3], ...original.slice(4),
];
const request = { audioPath: 'lead.wav', lyrics: cues.map(line => line.text), language: 'en' };
const probe = async () => 12;

function activity() {
  const pcm = Buffer.alloc(12 * 1000 * 2);
  for (const word of corrected) {
    for (let sample = Math.round(word.start * 1000); sample < Math.round(word.end * 1000); sample++) {
      pcm.writeInt16LE(1024, sample * 2);
    }
  }
  return activityFromPcm(pcm);
}

test('smart sync rechecks vocal drift and adopts the better bounded timing', async () => {
  const calls = [];
  const result = await alignSmart({
    request, cues, probe, isolatedVocal: true, analyze: async () => activity(),
    align: async () => ({ duration: 12, words: original }),
    alignRange: async input => {
      calls.push(input);
      const context = { ...corrected[0], start: 0.75 };
      return { duration: 12, words: [context, ...corrected.slice(1, 6)], reviewLineIndexes: [0] }; // Cue 1 is only context.
    },
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].lyrics, cues.slice(0, 3).map(line => line.text));
  assert.deepEqual(result.words, corrected);
  assert.equal(result.repairedLineCount, 1);
  assert.deepEqual(result.reviewLineIndexes, []);
});

test('smart sync retains the first pass when its retry has less vocal support', async () => {
  const result = await alignSmart({
    request, cues, probe, isolatedVocal: true, analyze: async () => activity(),
    align: async () => ({ duration: 12, words: original }),
    alignRange: async () => ({ duration: 12, words: original.slice(0, 6).map(word => ({ ...word, start: word.start + 0.3, end: word.end + 0.3 })) }),
  });
  assert.deepEqual(result.words, original);
  assert.deepEqual(result.reviewLineIndexes, [1]);
});

test('smart sync rechecks a cue when multiple words collapse into near-zero spans', async () => {
  const collapsed = corrected.map((word, index) => index === 2 || index === 3 ? { ...word, end: word.start + 0.001 } : word);
  const result = await alignSmart({
    request, cues, probe, isolatedVocal: true, analyze: async () => activity(),
    align: async () => ({ duration: 12, words: collapsed }),
    alignRange: async ({ lyrics }) => {
      assert.deepEqual(lyrics, cues.slice(0, 3).map(line => line.text));
      return { duration: 12, words: corrected.slice(0, 6) };
    },
  });
  assert.deepEqual(result.words, corrected);
  assert.equal(result.repairedLineCount, 1);
  assert.deepEqual(result.reviewLineIndexes, []);

  // Imported timing can attach spacing to the start of the next word.
  const imported = cues.map((line, index) => index === 1 ? { ...line, words: [
    { text: 'Second', startSeconds: 2.4, endSeconds: 4.25 },
    { text: ' line', startSeconds: 4.55, endSeconds: 4.75 },
  ] } : line);
  const unresolved = await alignSmart({
    request, cues: imported, probe,
    align: async () => ({ duration: 12, words: collapsed }),
    alignRange: async () => ({ duration: 12, words: collapsed.slice(0, 6) }),
  });
  assert.deepEqual(unresolved.words, collapsed);
  assert.deepEqual(unresolved.reviewLineIndexes, [1]);
});

test('one short word does not trigger a timing repair by itself', async () => {
  const shortWord = corrected.map((word, index) => index === 2 ? { ...word, end: word.start + 0.01 } : word);
  let rechecks = 0;
  const result = await alignSmart({
    request, cues, probe,
    align: async () => ({ duration: 12, words: shortWord }),
    alignRange: async () => { rechecks++; return { duration: 12, words: corrected.slice(0, 6) }; },
  });
  assert.equal(rechecks, 0);
  assert.deepEqual(result.words, shortWord);
  assert.deepEqual(result.reviewLineIndexes, []);
});

test('smart sync keeps the review flag when a better-shaped retry is still flagged by the engine', async () => {
  const result = await alignSmart({
    request, cues, probe, isolatedVocal: true, analyze: async () => activity(),
    align: async () => ({ duration: 12, words: original }),
    alignRange: async () => ({ duration: 12, words: corrected.slice(0, 6), reviewLineIndexes: [1] }),
  });
  assert.deepEqual(result.words, original);
  assert.equal(result.repairedLineCount, 0);
  assert.deepEqual(result.reviewLineIndexes, [1]);
});

test('selected synchronization bounds the audio by neighboring cues and runs cloud only once', async () => {
  const calls = [];
  const withSyllables = [{ ...cues[0], words: [
    { text: 'Fi', startSeconds: 0.65, endSeconds: 0.66 },
    { text: 'rst ', startSeconds: 0.66, endSeconds: 0.68 },
    { text: 'line', startSeconds: 1.18, endSeconds: 1.75 },
  ] }, ...cues.slice(1)];
  const result = await alignSmart({
    request: { ...request, lyrics: [cues[1].text] }, cues: withSyllables, startIndex: 1, endIndex: 1, probe, allowRepairs: false,
    align: async () => { throw new Error('Would upload the whole song'); },
    alignRange: async input => {
      calls.push(input);
      return { duration: 12, words: corrected.slice(2, 4) };
    },
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].range, { startSeconds: 1.71, endSeconds: 5.44 });
  assert.deepEqual(result.words, corrected.slice(2, 4));
});

test('local sync infers fresh placeholders from the full recording and only returns the scoped words', async () => {
  const untimed = cues.map((line, index) => cue(line.text, index * 3, (index + 1) * 3));
  const selected = { ...request, lyrics: cues.slice(2).map(line => line.text) };
  const result = await alignSmart({
    request: selected, cues: untimed, startIndex: 2, probe,
    align: async ({ lyrics }) => {
      assert.deepEqual(lyrics, request.lyrics);
      return { duration: 12, words: corrected };
    },
    alignRange: async () => { throw new Error('Placeholder cue times are not audio anchors'); },
  });
  assert.deepEqual(result.words, corrected.slice(4));
  await assert.rejects(alignSmart({
    request: selected, cues: untimed, startIndex: 2, probe, allowRepairs: false,
    align: async () => { throw new Error('Would upload the whole song'); },
  }), /manual audio range/);
});
