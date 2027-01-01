import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUpdates } from '../js/updates.js';

function createEnv() {
  const appended = [];
  const makeNode = (tag) => {
    const listeners = new Map();
    const classes = new Set();
    return {
      tagName: tag.toUpperCase(),
      className: '',
      hidden: false,
      style: {},
      attributes: new Map(),
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        contains: (c) => classes.has(c)
      },
      setAttribute(k, v) { this.attributes.set(k, v); },
      append(...nodes) { appended.push(...nodes); },
      remove() {
        const idx = appended.indexOf(this);
        if (idx >= 0) appended.splice(idx, 1);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatch(type, event = {}) {
        for (const fn of [...(listeners.get(type) || [])]) fn(event);
      },
      listenerCount(type) { return listeners.get(type)?.size || 0; }
    };
  };
  const body = makeNode('body');
  globalThis.document = { body, createElement: makeNode, querySelector: () => null };
  globalThis.scrollY = 0;
  const target = makeNode('section');
  target.classList.add('active');
  return { appended, target };
}

function pull(target, distance, touchTarget = { closest: () => null }) {
  target.dispatch('touchstart', { target: touchTarget, touches: [{ clientX: 100, clientY: 100 }] });
  target.dispatch('touchmove', {
    target: touchTarget, cancelable: true,
    touches: [{ clientX: 100, clientY: 100 + distance }], preventDefault: () => {}
  });
  target.dispatch('touchend', { target: touchTarget, touches: [] });
}

test('pull-to-check-updates is disabled in store builds (updates.available = false)', () => {
  const { appended, target } = createEnv();
  let opened = 0;
  const screens = createUpdates({
    updates: { available: false, open: async () => { opened++; } },
    name: 'B-log',
    toast: () => {}
  });
  screens.attachPull({ target });
  assert.equal(appended.length, 0);
  assert.equal(target.listenerCount('touchstart'), 0);
  pull(target, 90);
  assert.equal(opened, 0);
});

test('pull-to-check-updates opens updates and ignores map drags', async () => {
  const { appended, target } = createEnv();
  let opened = 0;
  const screens = createUpdates({
    updates: { available: true, open: async () => { opened++; } },
    name: 'B-log',
    toast: () => {}
  });
  const detach = screens.attachPull({
    target,
    ignore: (node) => Boolean(node?.closest?.('.map-host'))
  });
  assert.equal(appended.length, 1);
  pull(target, 90, { closest: (s) => (s === '.map-host' ? {} : null) });
  assert.equal(opened, 0);
  pull(target, 90);
  await Promise.resolve();
  assert.equal(opened, 1);
  detach();
});
