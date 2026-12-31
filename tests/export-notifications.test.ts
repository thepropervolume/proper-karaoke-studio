/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createExportNotifier } from '../src/main/notify.cjs';

function fixture(platform: NodeJS.Platform, isPackaged: boolean) {
  const calls: string[] = [];
  const app = { isPackaged, setAppUserModelId: (id: string) => calls.push(id) };
  const shown: Notification[] = [];
  class Notification extends EventEmitter {
    static isSupported() { calls.push('supported'); return true; }
    constructor(readonly options: { title: string, body: string }) { super(); }
    show() { shown.push(this); }
  }
  return { calls, shown, notify: createExportNotifier({ app, Notification }, platform) };
}

test('Windows source runs cannot claim the installed Start shortcut or register Electron for toasts', () => {
  const { calls, shown, notify } = fixture('win32', false);
  assert.equal(notify('success', 'CLI export'), false);
  assert.equal(notify('error', 'Video export'), false);
  assert.deepEqual(calls, []);
  assert.deepEqual(shown, []);
});

test('packaged Windows editor and CLI notifications share the installer ID and keep the editor click action', () => {
  const { build } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const { calls, shown, notify } = fixture('win32', true);
  assert.deepEqual(calls, [build.appId]);
  let focused = 0;
  assert.equal(notify('success', 'Video export', () => focused++), true);
  assert.equal(notify('error', 'CLI export'), true);
  assert.deepEqual(shown.map(item => item.options.title), ['KaraStudio export complete', 'KaraStudio export failed']);
  shown[0].emit('click');
  shown[0].emit('click');
  assert.equal(focused, 1);
});

test('source runs on macOS and Linux keep native export notifications', () => {
  for (const platform of ['darwin', 'linux'] as const) {
    const { calls, shown, notify } = fixture(platform, false);
    assert.equal(notify('success', 'CLI export'), true);
    assert.deepEqual(calls, ['supported']);
    assert.equal(shown.length, 1);
  }
});
