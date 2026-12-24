import { test } from 'node:test';
import assert from 'node:assert/strict';

// Just enough DOM to drive the map's pointer handlers.
const onWindow = {};
const node = () => ({
  children: [], on: {}, style: { setProperty() {} }, dataset: {}, clientWidth: 400, clientHeight: 600,
  setAttribute() {}, appendChild(c) { this.children.push(c); return c; }, replaceChildren(...c) { this.children = c; },
  addEventListener(type, fn) { this.on[type] = fn; }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}
});
globalThis.document = { createElementNS: node, createElement: node };
globalThis.window = { scrollX: 0, scrollY: 0, addEventListener: (type, fn) => { onWindow[type] = fn; }, matchMedia: () => ({ matches: true }) };
globalThis.ResizeObserver = class { observe() {} };
const { createMap, pinScale } = await import('../js/map.js');

test('a second finger cancels a pin drag, whichever finger lifts first', () => {
  for (const first of [1, 2]) {
    const calls = [];
    const map = createMap(node(), {
      onTap() {}, view() {}, grab: () => true,
      drag: () => calls.push('drag'), drop: (cancelled) => calls.push(cancelled ? 'cancel' : 'save')
    });
    map.render({ cols: 12, rows: 16, walls: [], pins: [] });
    const finger = (type, id, x, y) => (map.svg.on[type] || onWindow[type])({ type, pointerId: id, clientX: x, clientY: y });
    finger('pointerdown', 1, 200, 300);
    finger('pointermove', 1, 220, 320);
    finger('pointerdown', 2, 300, 400);
    finger('pointermove', 2, 340, 440);
    finger('pointerup', first, 0, 0);
    finger('pointermove', 3 - first, 150, 250);
    finger('pointerup', 3 - first, 150, 250);
    assert.deepEqual(calls, ['drag', 'cancel']);
  }
});

test('pins grow with zoom, and two routes side by side still split', () => {
  assert.equal(pinScale(10), 1);
  assert.equal(pinScale(500), 1.6);
  // The merge distance in grid units must shrink as the map zooms in.
  for (let unit = 5; unit < 200; unit++) assert.ok(pinScale(unit + 1) / (unit + 1) < pinScale(unit) / unit);
  const map = createMap(node(), { onTap() {}, view() {}, grab: () => false });
  const pins = [{ x: 5, y: 5, item: 'a', result: 'sent' }, { x: 5.5, y: 5, item: 'b', result: 'sent' }];
  map.render({ cols: 12, rows: 16, walls: [], pins });
  assert.equal(map.split('a'), true);
  assert.equal(map.hits([5, 5], 100).length, 2);
});
