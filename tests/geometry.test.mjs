import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapToWall, snapToGrid, wallExtent, polylineMidpoint, wallLength, distanceAlong, pointAlong, spread, cluster } from '../js/geometry.js';
import { freeSpot, splitWidth } from '../js/geometry.js';

const walls = [
  { id: 'a', name: 'A', points: [[0, 0], [10, 0]] },
  { id: 'b', name: 'B', points: [[0, 5], [0, 10], [5, 10]] }
];

test('snaps a tap onto the nearest wall segment', () => {
  assert.deepEqual(snapToWall([3, 0.6], walls, 1), { wallId: 'a', x: 3, y: 0, dist: 0.6 });
  const hit = snapToWall([4, 9.2], walls, 1);
  assert.equal(hit.wallId, 'b');
  assert.deepEqual([hit.x, hit.y], [4, 10]);
});

test('clamps to segment ends', () => {
  const hit = snapToWall([11, 0.2], walls, 2);
  assert.deepEqual([hit.wallId, hit.x, hit.y], ['a', 10, 0]);
});

test('returns null when no wall is close enough', () => {
  assert.equal(snapToWall([5, 5], walls, 1), null);
  assert.equal(snapToWall([5, 5], [], 1), null);
});

test('snapToGrid rounds and clamps to the grid', () => {
  assert.deepEqual(snapToGrid([2.4, 3.6], 12, 16), [2, 4]);
  assert.deepEqual(snapToGrid([-1, 20], 12, 16), [0, 16]);
});

test('wallExtent and midpoint', () => {
  assert.deepEqual(wallExtent(walls), { cols: 10, rows: 10 });
  assert.deepEqual(polylineMidpoint([[0, 0], [4, 0], [4, 4]]), { x: 4, y: 0 });
  assert.deepEqual(polylineMidpoint([[2, 3]]), { x: 2, y: 3 });
});

test('distance along a wall and back again', () => {
  const bent = [[0, 0], [4, 0], [4, 4]];
  assert.equal(wallLength(bent), 8);
  assert.equal(distanceAlong(bent, [4.2, 1]), 5);
  assert.deepEqual(pointAlong(bent, 5), [4, 1]);
  assert.deepEqual(pointAlong(bent, 99), [4, 4]);
  assert.deepEqual(pointAlong([[2, 3]], 1), [2, 3]);
  assert.equal(wallLength([[2, 3]]), 0);
});

test('spread keeps routes side by side, in order and on the wall', () => {
  assert.deepEqual(spread([1, 5], 10, 0.5), [1, 5]);
  assert.deepEqual(spread([5, 5], 10, 0.5), [4.75, 5.25]);
  assert.deepEqual(spread([0, 0, 0], 10, 0.5), [0, 0.5, 1]);
  assert.deepEqual(spread([10, 10], 10, 0.5), [9.5, 10]);
  // Input order is kept in the result; equal spots are ordered by it.
  assert.deepEqual(spread([3, 1, 3], 10, 1), [2.5, 1, 3.5]);
  // Pushed neighbours merge into one row that stays on the wall.
  const row = spread([4, 4, 4.6], 10, 0.5);
  assert.ok(row[1] - row[0] >= 0.499 && row[2] - row[1] >= 0.499);
  // A full wall shares the space evenly; a one-point wall has none.
  assert.deepEqual(spread([0, 0, 0], 0.5, 0.5), [0, 0.25, 0.5]);
  assert.deepEqual(spread([0, 0], 0, 0.5), [0, 0]);
});

test('cluster groups what is closer than the radius', () => {
  const groups = cluster([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 0 }], 2);
  assert.deepEqual(groups.map((g) => g.items.length), [2, 1]);
});

test('a label stays put unless something covers it, then moves to a free spot', () => {
  assert.deepEqual(freeSpot([5, 5], 2, 1, [{ x: 9, y: 9, r: 0.5 }]), [5, 5]);
  const pin = { x: 5, y: 5, r: 0.5 };
  const [x, y] = freeSpot([5, 5], 2, 1, [pin]);
  assert.ok(Math.hypot(Math.max(Math.abs(pin.x - x) - 1, 0), Math.max(Math.abs(pin.y - y) - 0.5, 0)) >= pin.r);
  assert.notDeepEqual(freeSpot([5, 5], 2, 1, [], [{ x: 5, y: 5, w: 2, h: 1 }]), [5, 5]);
  assert.deepEqual(freeSpot([5, 5], 2, 1, [{ x: 5, y: 5, r: 50 }]), [5, 5]);
});

test('splitWidth puts the closest two pins apart, keeps all in view and stops at the minimum', () => {
  const map = { width: 360, height: 360, apart: 36, min: 4 };
  assert.equal(splitWidth([{ x: 0, y: 0 }, { x: 0.8, y: 0 }], map), 8);
  assert.equal(splitWidth([{ x: 0, y: 0 }, { x: 0.1, y: 0 }], map), 4);
  assert.equal(splitWidth([{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 9, y: 0 }], map), 11);
  assert.equal(splitWidth([{ x: 0, y: 0 }, { x: 0, y: 0.5 }, { x: 0, y: 9 }], { ...map, height: 720 }), 5.5);
});
