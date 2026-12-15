/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import test from 'node:test';
import connectionsModule from '../src/main/integration-connections.cjs';

test('verification stays green only while the effective credential and source match', async () => {
  const connections = connectionsModule.createIntegrationConnections();
  let source = 'profile';
  const resolve = async () => ({ source, value: 'sample-key' });
  assert.equal(await connections.connected('vultr', resolve), false);
  await connections.verify('vultr', resolve, async () => ({ connected: true }));
  assert.equal(await connections.connected('vultr', resolve), true);
  assert.equal(await connections.connected('mvsep', resolve), false);
  source = 'environment';
  assert.equal(await connections.connected('vultr', resolve), false);
  source = 'profile';
  assert.equal(await connections.connected('vultr', resolve), false);
});

test('rejected, replaced, and overlapping checks cannot put an old credential back in the connected state', async () => {
  const connections = connectionsModule.createIntegrationConnections();
  const first = async () => ({ source: 'profile', value: 'first-key' });
  const current = async () => ({ source: 'profile', value: 'second-key' });
  const old = Promise.withResolvers<{ connected: boolean }>();
  const pending = connections.verify('vultr', first, () => old.promise);
  await connections.verify('vultr', current, async () => ({ connected: true }));
  old.resolve({ connected: true });
  await pending;
  assert.equal(await connections.connected('vultr', current), true);

  await assert.rejects(connections.verify('vultr', current, async () => { throw new Error('Rejected'); }), /Rejected/);
  assert.equal(await connections.connected('vultr', current), false);
  const replacement = Promise.withResolvers<{ connected: boolean }>();
  const previous = connections.verify('vultr', current, () => replacement.promise);
  connections.reset('vultr');
  replacement.resolve({ connected: true });
  await previous;
  assert.equal(await connections.connected('vultr', current), false);
});
