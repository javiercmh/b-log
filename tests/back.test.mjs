import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

test('page changes while the host is loading do not use up the wait for its history hook', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  let changed, pushes = 0;
  globalThis.window = { AndroidStorage: {}, addEventListener() {} };
  globalThis.history = { state: null, pushState() { pushes++; }, back() {} };
  globalThis.document = { body: {} };
  globalThis.MutationObserver = class { constructor(fn) { changed = fn; } observe() {} };
  const { installBack } = await import('../js/back.js');
  installBack({ isOpen: () => true, closeTop() {} });
  for (let i = 0; i < 200; i++) { changed(); mock.timers.tick(1); }
  assert.equal(pushes, 0);
  window.__app2HistoryTracking = true;
  mock.timers.tick(100);
  assert.equal(pushes, 1);
});
