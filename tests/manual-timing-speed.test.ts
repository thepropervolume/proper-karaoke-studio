/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { recordTimingTap, startTimingSession } from '../src/domain/manual-timing.ts';
import { newLyricLines } from '../src/domain/project.ts';
import { KaraFunPlayer, type KaraFunAudioContext } from '../src/shared/from-booth/display/karafun-player.ts';

function rehearsal() {
  const changes: [number, number][] = [];
  const starts: [number, number, number][] = [];
  const context: KaraFunAudioContext & { currentTime: number } = {
    currentTime: 0, state: 'running', destination: {},
    createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
    createBufferSource() {
      const playbackRate = { value: 1, setValueAtTime(value: number, time: number) {
        changes.push([value, time]);
        this.value = value;
        return this as unknown as AudioParam;
      } };
      const source = {
        playbackRate, buffer: null, onended: null, connect() {}, disconnect() {}, stop() {},
        start(when: number, offset: number) { starts.push([when, offset, playbackRate.value]); },
      };
      return source;
    },
    decodeAudioData: async () => ({ duration: 12, length: 48000 * 12, numberOfChannels: 1 }),
    resume: async () => {}, close: async () => {},
  };
  const player = new KaraFunPlayer({
    createContext: () => context, fetchAudio: async () => new ArrayBuffer(64), onEvent() {}, autoTick: false,
  });
  const load = (generation = 'practice') => player.load({
    generation, stems: [{ id: 1, role: 'lead', src: 'lead' }, { id: 2, role: 'instrumental', src: 'music' }],
    durationSeconds: 12, outputId: '', volume: 1,
  });
  return { context, player, load, changes, starts };
}

function at(player: KaraFunPlayer, time: number) {
  assert.ok(Math.abs(player.snapshot()!.position - time) < 1e-8, 'Position in the original recording');
}

test('manual timing uses the source clock across rate changes and both stems share one schedule', async () => {
  const { context, player, load, changes, starts } = rehearsal();
  await load();
  assert.equal(player.setRate('practice', .5), true);
  assert.equal(await player.play('practice'), true);
  assert.deepEqual(starts, [[.025, 0, .5], [.025, 0, .5]]);

  context.currentTime = 4.025;
  at(player, 2);
  const capture = startTimingSession('line', newLyricLines('First line\nSecond line', 12), 0)!;
  const tap = recordTimingTap(capture, player.snapshot()!.position);
  assert.equal(tap.frames[1].lines[0].startSeconds, 2);

  assert.equal(player.setRate('practice', .75), true);
  assert.deepEqual(changes, [[.75, 4.025], [.75, 4.025]]);
  at(player, 2);
  context.currentTime = 6.025;
  at(player, 3.5);
  player.pause('practice');
  context.currentTime = 8.025;
  at(player, 3.5);
  assert.equal(await player.seek('practice', 6), true);
  assert.equal(await player.play('practice'), true);
  assert.deepEqual(starts.slice(-2), [[8.05, 6, .75], [8.05, 6, .75]]);

  assert.equal(player.setRate('other', .5), false);
  assert.equal(player.setRate('practice', NaN), false);
  assert.equal(player.setRate('practice', 0), false);
  await player.dispose();
});

test('the practice rate does not leak into a new recording and stays aligned before a scheduled start', async () => {
  const { context, player, load, changes, starts } = rehearsal();
  await load();
  await player.play('practice');
  context.currentTime = .01;
  assert.equal(player.setRate('practice', .5), true);
  assert.deepEqual(changes, [[.5, .025], [.5, .025]]);
  context.currentTime = 2.025;
  at(player, 1);
  await load('replacement');
  await player.play('replacement');
  assert.equal(starts.at(-1)?.[2], 1);
  context.currentTime += 2.025;
  at(player, 2);
  await player.dispose();
});
