// geometry.js — pure map math in grid units. No DOM, no bridge; covered by tests/.

/** Closest point to p on segment a–b, with its squared distance. */
export function projectOnSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = a[0] + t * dx;
  const y = a[1] + t * dy;
  return { x, y, d2: (p[0] - x) ** 2 + (p[1] - y) ** 2 };
}

/**
 * Snaps p to the nearest wall within maxDist grid units.
 * Returns { wallId, x, y, dist } or null when no wall is close enough.
 */
export function snapToWall(p, walls, maxDist) {
  let best = null;
  for (const wall of walls) {
    const pts = wall.points;
    if (pts.length === 1) {
      const hit = projectOnSegment(p, pts[0], pts[0]);
      if (!best || hit.d2 < best.d2) best = { ...hit, wallId: wall.id };
    }
    for (let i = 1; i < pts.length; i++) {
      const hit = projectOnSegment(p, pts[i - 1], pts[i]);
      if (!best || hit.d2 < best.d2) best = { ...hit, wallId: wall.id };
    }
  }
  if (!best) return null;
  const dist = Math.sqrt(best.d2);
  if (dist > maxDist) return null;
  return { wallId: best.wallId, x: round2(best.x), y: round2(best.y), dist };
}

/** Rounds a point to the nearest grid intersection, clamped to the grid. */
export function snapToGrid(p, cols, rows) {
  return [
    Math.max(0, Math.min(cols, Math.round(p[0]))),
    Math.max(0, Math.min(rows, Math.round(p[1])))
  ];
}

/** The smallest grid size that still contains every wall point. */
export function wallExtent(walls) {
  let cols = 0;
  let rows = 0;
  for (const w of walls) for (const [x, y] of w.points) { cols = Math.max(cols, x); rows = Math.max(rows, y); }
  return { cols, rows };
}

/** Point halfway along a polyline, used to place the wall's name label. */
export function polylineMidpoint(points) {
  if (points.length === 1) return { x: points[0][0], y: points[0][1] };
  const lens = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const l = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    lens.push(l);
    total += l;
  }
  let target = total / 2;
  for (let i = 0; i < lens.length; i++) {
    if (target <= lens[i] || i === lens.length - 1) {
      const t = lens[i] === 0 ? 0 : target / lens[i];
      const a = points[i];
      const b = points[i + 1];
      return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t };
    }
    target -= lens[i];
  }
  return { x: points[0][0], y: points[0][1] };
}

// --- Positions along a wall ---

export function wallLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return total;
}

/** How far along the wall (from its first point) the spot nearest to p lies. */
export function distanceAlong(points, p) {
  let from = 0;
  let best = { d2: Infinity, d: 0 };
  for (let i = 1; i < points.length; i++) {
    const hit = projectOnSegment(p, points[i - 1], points[i]);
    const len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    if (hit.d2 < best.d2) best = { d2: hit.d2, d: from + Math.hypot(hit.x - points[i - 1][0], hit.y - points[i - 1][1]) };
    from += len;
  }
  return best.d;
}

/** The point `d` grid units along the wall. */
export function pointAlong(points, d) {
  let rest = Math.max(0, d);
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (rest <= len || i === points.length - 1) {
      const t = len ? Math.min(1, rest / len) : 0;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    rest -= len;
  }
  return [points[0][0], points[0][1]];
}

/**
 * Two routes are never on top of each other, they stand side by side: moves positions along a wall
 * of `length` at least `gap` apart, keeping their order and staying as close to where they were as
 * possible. Returns the new positions in the input's order.
 */
export function spread(positions, length, gap) {
  const g = positions.length > 1 ? Math.min(gap, length / (positions.length - 1)) : 0;
  const order = positions.map((d, i) => [d, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const blocks = [];
  const start = (b) => Math.max(0, Math.min(length - g * (b.n - 1), b.sum / b.n));
  for (const [d] of order) {
    let block = { n: 1, sum: d };
    while (blocks.length && start(blocks.at(-1)) + g * blocks.at(-1).n > start(block)) {
      const prev = blocks.pop();
      // `sum` collects where the block would have to start for each member to stay put.
      block = { n: prev.n + block.n, sum: prev.sum + block.sum - g * prev.n * block.n };
    }
    blocks.push(block);
  }
  const out = new Array(positions.length);
  let k = 0;
  for (const b of blocks) for (let j = 0; j < b.n; j++) out[order[k++][1]] = start(b) + g * j;
  return out;
}

/** Groups items ({x, y}) that lie within `radius` of a group's first item. */
export function cluster(items, radius) {
  const groups = [];
  for (const item of items) {
    const near = groups.find((c) => Math.hypot(c.x - item.x, c.y - item.y) < radius);
    if (near) near.items.push(item);
    else groups.push({ x: item.x, y: item.y, items: [item] });
  }
  return groups;
}

/**
 * How wide (grid units) a view has to be to split the number standing for `points` on a map of
 * `width`×`height` pixels: the closest two `apart` pixels from each other, everything still in view
 * and never narrower than `min`.
 */
export function splitWidth(points, { width, height, apart, min }) {
  let closest = Infinity;
  points.forEach((a, i) => points.slice(i + 1).forEach((b) => {
    closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y));
  }));
  const extent = (k) => Math.max(...points.map((p) => p[k])) - Math.min(...points.map((p) => p[k]));
  return Math.max(min, width * closest / apart, extent('x') + 2, (extent('y') + 2) * width / height);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Where to draw a `w`×`h` label wanted at [x, y]: there if it is free, else the nearest of a few
 * spots around it that covers none of the `circles` ({x, y, r}) or `boxes` ({x, y, w, h}, x/y the
 * centre). Falls back to [x, y] when everything around is taken.
 */
export function freeSpot([x, y], w, h, circles, boxes = []) {
  const covers = (cx, cy) => circles.some((c) => Math.hypot(
    Math.max(Math.abs(c.x - cx) - w / 2, 0), Math.max(Math.abs(c.y - cy) - h / 2, 0)) < c.r)
    || boxes.some((b) => Math.abs(b.x - cx) < (b.w + w) / 2 && Math.abs(b.y - cy) < (b.h + h) / 2);
  for (const step of [0, 0.6, 1.2, 1.8, 2.4]) {
    // Below first (the other side of the wall), then sideways, up and the diagonals.
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1], [-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const spot = [x + dx * step * w / 2, y + dy * step * h];
      if (!covers(spot[0], spot[1])) return spot;
    }
  }
  return [x, y];
}
