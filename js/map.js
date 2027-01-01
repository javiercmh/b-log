// map.js — renders the gym floor plan as SVG in grid units, converts taps to grid points,
// and renders the zone & wall legend. Pure presentation: never reads the store.
//
// The floor and walls are neutral on purpose: colour on the map only ever means a logged boulder
// (ring = difficulty, centre = holds; in a gym with number grades the number stands on the centre and the
// ring is neutral), so a red pin never disappears against a red wall.

import { polylineMidpoint, cluster, freeSpot, splitWidth } from './geometry.js';
import { h } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';
const PAD = 0.6;
const CLUSTER_PX = 20;   // pins that would overlap show as one number (grows with them, see pinScale)
const GROW_FROM = 18;    // screen pixels per grid unit from which pins and numbers grow
const GROW_MAX = 1.6;    // keeps CLUSTER_PX * GROW_MAX under SPLIT_PX, so a tapped number still splits
const SPLIT_PX = 36;     // how far apart a tapped number's closest pins are put
const LABEL_PX = 20;     // wall labels, at every zoom
const MIN_VIEW = 4;      // grid units across at full zoom: enough to split routes standing side by side
const ZOOM_MS = 300;     // a zoom the app makes itself; pan and pinch follow the fingers
export const mapScale = (cols) => Math.max(1, cols / 13);
/**
 * How much bigger pins and numbers are drawn at `unit` screen pixels per grid unit. It grows with
 * the square root, slower than the map, so zooming in still only ever splits numbers.
 */
export const pinScale = (unit) => Math.max(1, Math.min(GROW_MAX, Math.sqrt(unit / GROW_FROM)));

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

function polyCenter(points) {
  let sx = 0, sy = 0;
  for (const [x, y] of points) { sx += x; sy += y; }
  return [sx / points.length, sy / points.length];
}

/**
 * Creates a map inside `host`. Without `handlers` it is a static picture of the whole gym. With them
 * it pans and zooms: onTap([x, y], badgeWallId), grab([x, y]) → true to drag something instead of
 * the map, drag([x, y]) and drop(cancelled) when that finger lifts. Points are in grid units.
 */
export function createMap(host, handlers = null) {
  const svg = el('svg', { class: 'map-svg', role: 'img' });
  host.replaceChildren(svg);

  let data = null;          // what render() was last given
  let view = null;          // the visible part { x, y, w } in grid units (zoomable maps only)
  let gymKey = '';
  let groups = [];          // drawn pins and numbers, for the hit test
  let zoom = null;          // the running animation { to, frame }
  let corner = null;        // where on the page the map was last drawn

  const px = () => svg.clientWidth / view.w;
  const height = () => svg.clientHeight / px();
  const toGrid = (cx, cy) => {
    const box = svg.getBoundingClientRect();
    return [view.x + (cx - box.left) / px(), view.y + (cy - box.top) / px()];
  };
  const fitWidth = () => Math.max(data.cols + 2 * PAD, (data.rows + 2 * PAD) * svg.clientWidth / svg.clientHeight);
  const clampZoom = (w) => Math.max(MIN_VIEW, Math.min(fitWidth() * 1.2, w));
  const heightAt = (w) => w * svg.clientHeight / svg.clientWidth;
  const wholeInView = (v) => v.x <= 0.01 && v.y <= 0.01
    && v.x + v.w >= data.cols - 0.01 && v.y + heightAt(v.w) >= data.rows - 0.01;
  /** The view the map shows, or is on its way to. */
  const heading = () => zoom?.to || view;

  function halt() {
    if (zoom) cancelAnimationFrame(zoom.frame);
    zoom = null;
  }

  /** Zooms smoothly to the view `to`: the point both views share on screen stays put. */
  function go(to) {
    halt();
    const from = { ...view };
    if (!svg.clientWidth || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      view = to;
      draw();
      return;
    }
    let began = null;
    const step = (now) => {
      began ??= now;
      const t = Math.min(1, (now - began) / ZOOM_MS);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;
      // Width changes by an even factor; the corner moves in step with it.
      const w = from.w * (to.w / from.w) ** ease;
      const k = Math.abs(to.w - from.w) > 0.01 ? (w - from.w) / (to.w - from.w) : ease;
      view = t === 1 ? to : { w, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
      if (t === 1) zoom = null;
      else zoom.frame = requestAnimationFrame(step);
      draw();
    };
    zoom = { to, frame: requestAnimationFrame(step) };
  }
  // After a pan or pinch the centre stays over the gym, so the map can never be lost.
  const clampPan = () => {
    const h_ = height();
    view.x = Math.max(-view.w / 2, Math.min(data.cols - view.w / 2, view.x));
    view.y = Math.max(-h_ / 2, Math.min(data.rows - h_ / 2, view.y));
  };

  function draw() {
    if (!data) return;
    let scale = mapScale(data.cols);
    let unit = null;        // screen pixels per grid unit
    if (handlers) {
      if (!svg.clientWidth || !svg.clientHeight) return;   // hidden pane
      if (!view) {
        // Full width, centred on where the last boulder was logged (else the middle of the gym).
        view = { w: data.cols + 2 * PAD, x: -PAD, y: 0 };
        const [, hy] = data.home || [data.cols / 2, data.rows / 2];
        view.y = hy - height() / 2;
        view.y = Math.max(-PAD, Math.min(data.rows + PAD - height(), view.y));
        if (height() > data.rows + 2 * PAD) view.y = data.rows / 2 - height() / 2;
      }
      unit = px();
      // A panel showing or hiding moves the map's corner: keep the gym where it was on screen.
      const box = svg.getBoundingClientRect();
      const at = [box.left + window.scrollX, box.top + window.scrollY];
      if (corner) {
        view.x += (at[0] - corner[0]) / unit;
        view.y += (at[1] - corner[1]) / unit;
      }
      corner = at;
      svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${height()}`);
      scale = Math.max(0.45, 13 / unit);
    } else {
      const pad = PAD * scale;
      svg.setAttribute('viewBox', `${-pad} ${-pad} ${data.cols + 2 * pad} ${data.rows + 2 * pad}`);
    }
    // Grouped first: wall labels keep clear of the pins and numbers.
    const k = unit ? pinScale(unit) : 1;
    groups = unit ? cluster(data.pins, CLUSTER_PX * k / unit) : [];
    const taken = groups.map((g) => ({ x: g.x, y: g.y, r: 11 * k / unit }));
    if (unit && data.aim) taken.push({ x: data.aim.x, y: data.aim.y, r: 19 * k / unit });
    drawGym(svg, data, scale, unit, taken);
    if (unit) drawPins(svg, data, groups, unit);
    if (unit) handlers.view?.(wholeInView(heading()));
  }

  if (handlers) {
    const pointers = new Map();
    let start = null;
    let moved = false;
    let grabbed = false;
    let pinch = null;

    svg.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      pinch = null;
      if (pointers.size > 1) {
        // A second finger means a pinch, not a drag: a dragged pin goes back.
        if (grabbed) { grabbed = false; handlers.drop(true); }
        return;
      }
      start = [e.clientX, e.clientY];
      moved = false;
      grabbed = Boolean(handlers.grab(toGrid(e.clientX, e.clientY)));
    });
    svg.addEventListener('pointermove', (e) => {
      const old = pointers.get(e.pointerId);
      if (!old || !view) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
        moved = true;
        halt();
        svg.setPointerCapture(e.pointerId);
        if (pinch) {
          // The point between the fingers stays between the fingers.
          const held = toGrid(...pinch.mid);
          view.w = clampZoom(view.w * pinch.dist / dist);
          const now = toGrid(...mid);
          view.x += held[0] - now[0];
          view.y += held[1] - now[1];
          clampPan();
          draw();
        }
        pinch = { mid, dist };
        return;
      }
      if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 6) moved = true;
      if (!moved) return;
      halt();
      // Capture: redrawing removes the element the finger started on.
      svg.setPointerCapture(e.pointerId);
      if (grabbed) { handlers.drag(toGrid(e.clientX, e.clientY)); return; }
      view.x -= (e.clientX - old[0]) / px();
      view.y -= (e.clientY - old[1]) / px();
      clampPan();
      draw();
    });
    const release = (e) => {
      if (!pointers.delete(e.pointerId)) return;
      pinch = null;
      if (grabbed && moved && !pointers.size) {
        grabbed = false;
        handlers.drop(e.type === 'pointercancel');
      }
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      halt();
      const held = toGrid(e.clientX, e.clientY);
      view.w = clampZoom(view.w * (e.deltaY > 0 ? 1.15 : 0.87));
      const now = toGrid(e.clientX, e.clientY);
      view.x += held[0] - now[0];
      view.y += held[1] - now[1];
      clampPan();
      draw();
    }, { passive: false });
    // Use `click`, not pointerup: the browser only fires it for a real tap, and opening the sheet on
    // pointerup lets the trailing click land on the new dialog's backdrop and close it again.
    svg.addEventListener('click', (e) => {
      if (moved || !view) return;
      handlers.onTap(toGrid(e.clientX, e.clientY), e.target.closest('[data-wall]')?.dataset.wall || null);
    });
    new ResizeObserver(() => draw()).observe(svg);
  }

  return {
    svg,
    /**
     * data = { cols, rows, outline, zones, walls, label, home: [x, y] | null, openWall: id | null,
     *          newWalls: Set of ids, pins: [{x, y, ring, fill, number, result, today, small, item}],
     *          aim: {x, y, ring, fill} | null }
     */
    render(next) {
      const key = `${next.cols}×${next.rows} ${next.gymName || ''}`;
      if (key !== gymKey) { gymKey = key; halt(); view = null; corner = null; }
      data = next;
      svg.setAttribute('aria-label', next.label || 'Gym map');
      draw();
    },
    /** Screen pixels per grid unit. */
    pixels: () => (view ? px() : 1),
    /** Pins and numbers within `radius` pixels of a point, nearest first, as { items, px }. */
    hits(p, radius) {
      return groups.map((g) => ({ items: g.items.map((i) => i.item), px: Math.hypot(g.x - p[0], g.y - p[1]) * px() }))
        .filter((g) => g.px < radius)
        .sort((a, b) => a.px - b.px);
    },
    getView: () => view && { ...heading() },
    setView(v) { if (v && view) go({ ...v }); },
    fit() {
      if (!view) return;
      const w = fitWidth();
      go({ w, x: data.cols / 2 - w / 2, y: data.rows / 2 - heightAt(w) / 2 });
    },
    /** Zooms onto a wall. */
    focus(points) {
      if (!view) return;
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const w = Math.max(7, x1 - x0 + 4, (y1 - y0 + 3) * svg.clientWidth / svg.clientHeight);
      go({ w, x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - heightAt(w) / 2 });
    },
    /** Zooms in until the number holding `item` splits. False when no zoom would split it. */
    split(item) {
      const group = groups.find((g) => g.items.some((i) => i.item === item));
      if (!view || !group) return false;
      const width = svg.clientWidth;
      const w = Math.min(heading().w, splitWidth(group.items, { width, height: svg.clientHeight, apart: SPLIT_PX, min: MIN_VIEW }));
      if (cluster(group.items, CLUSTER_PX * pinScale(width / w) * w / width).length < 2) return false;
      const mid = (k) => (Math.min(...group.items.map((i) => i[k])) + Math.max(...group.items.map((i) => i[k]))) / 2;
      go({ w, x: mid('x') - w / 2, y: mid('y') - heightAt(w) / 2 });
      return true;
    },
    /** Zooms in to `width` grid units on a point and centres it in the map above screen row `bottom`. */
    aim([x, y], bottom, width) {
      if (!view) return;
      const w = Math.min(heading().w, width);
      const free = Math.max(80, Math.min(svg.clientHeight, bottom - svg.getBoundingClientRect().top));
      go({ w, x: x - w / 2, y: y - free / 2 * w / svg.clientWidth });
    }
  };
}

/** Floor, zones, walls and wall labels. `unit` (pixels per grid unit) is set on zoomable maps. */
function drawGym(svg, view, s, unit, taken = []) {
  const { cols, rows } = view;
  svg.style.setProperty('--s', s);
  svg.replaceChildren();

  el('rect', { class: 'map-floor', x: 0, y: 0, width: cols, height: rows, rx: 0.35 * s }, svg);

  if (view.outline && view.outline.length >= 3) {
    el('polygon', { class: 'map-outline', points: view.outline.map((p) => p.join(',')).join(' ') }, svg);
  }

  // Floor zones (mats, walkways, 2F decks, named areas like Bistro/Yoga/Entrance)
  const zones = view.zones || [];
  if (zones.length) {
    const zg = el('g', { class: 'map-zones' }, svg);
    for (const z of zones) {
      el('polygon', { class: `zone zone-${z.kind}`, points: z.points.map((p) => p.join(',')).join(' ') }, zg);
    }
  }

  // A light grid for orientation: every 5 units (10 on wide gyms).
  const grid = el('g', { class: 'map-grid' }, svg);
  const major = cols > 16 ? 10 : 5;
  for (let x = 0; x <= cols; x += major) el('line', { class: 'grid-major', x1: x, y1: 0, x2: x, y2: rows }, grid);
  for (let y = 0; y <= rows; y += major) el('line', { class: 'grid-major', x1: 0, y1: y, x2: cols, y2: y }, grid);

  if (zones.length) {
    const zlg = el('g', { class: 'map-zone-labels' }, svg);
    for (const z of zones) drawZoneLabel(zlg, z, s);
  }

  const wallsG = el('g', { class: 'map-walls' }, svg);
  for (const w of view.walls) {
    if (w.points.length === 1) {
      el('circle', { class: 'wall-dot', cx: w.points[0][0], cy: w.points[0][1], r: 0.22 * s }, wallsG);
    } else {
      el('polyline', { class: w.id === view.openWall ? 'wall open' : 'wall', points: w.points.map((p) => p.join(',')).join(' ') }, wallsG);
    }
  }

  // Wall code / name pill badges; on a zoomable map they keep their size on screen.
  const labelScale = unit ? LABEL_PX / unit : s;
  const labels = el('g', { class: 'map-labels' }, svg);
  labels.style.setProperty('--s', labelScale);
  const placed = [];
  for (const w of view.walls) {
    const tag = w.code || w.name;
    if (!tag) continue;
    const isNew = view.newWalls?.has(w.id);
    const strong = isNew || w.id === view.openWall ? ' strong' : '';
    const text = `${tag.length > 10 ? `${tag.slice(0, 9)}…` : tag}${isNew ? ' NEW' : ''}`;
    const k = 0.78 * labelScale;
    const wanted = w.labelPos || (() => {
      const m = polylineMidpoint(w.points);
      return [m.x, m.y - (unit ? 1.2 * k : 0.55 * s)];
    })();
    const pillW = Math.max(1.8 * k, text.length * 0.42 * k + 0.7 * k);
    const pillH = 1.05 * k;
    const pos = unit ? freeSpot(wanted, pillW, pillH, taken, placed) : wanted;
    placed.push({ x: pos[0], y: pos[1], w: pillW, h: pillH });
    const badge = el('g', { 'data-wall': w.id }, labels);
    el('rect', {
      class: `wall-badge-bg${strong}`, x: pos[0] - pillW / 2, y: pos[1] - pillH / 2,
      width: pillW, height: pillH, rx: pillH / 2
    }, badge);
    const t = el('text', { class: `wall-badge-text${strong}`, x: pos[0], y: pos[1] + 0.24 * k, 'text-anchor': 'middle' }, badge);
    t.textContent = text;
  }
}

/**
 * Route pins on a zoomable map, sized in screen pixels and growing a little as the map zooms in
 * (pinScale). Pins that would overlap merge into a number, so zooming in only ever splits them.
 */
function drawPins(svg, view, groups, unit) {
  const g = el('g', { class: 'map-pins' }, svg);
  const px = pinScale(unit) / unit;   // one pin pixel, in grid units
  // Next to numbered pins a count reads "×3", so it is never taken for a grade.
  const times = view.pins.some((p) => p.number) ? '×' : '';
  for (const group of groups) {
    const [pin] = group.items;
    const many = group.items.length > 1;
    const r = (many ? 11 : pin.small ? 7.8 : 10.2) * px;
    // A number or a pin steps back only when everything in it does. Its backing stays solid, so
    // the wall never shows through.
    const faded = group.items.every((p) => p.faded);
    if (faded) {
      el('circle', { class: 'pin-back', cx: group.x, cy: group.y, r: many ? r : r * RIM }, g);
      if (!many && pin.result === 'flash') el('circle', { class: 'pin-back', ...badgeAt(group.x, group.y, r) }, g);
    }
    const layer = faded ? el('g', { class: 'faded' }, g) : g;
    if (many) {
      el('circle', { class: 'pin-count-bg', cx: group.x, cy: group.y, r, 'stroke-width': 1.5 * px }, layer);
      el('text', { class: 'pin-count', x: group.x, y: group.y + 4.3 * px, 'text-anchor': 'middle', 'font-size': (times && group.items.length > 9 ? 10 : 12) * px }, layer)
        .textContent = `${times}${group.items.length}`;
    } else {
      drawPin(layer, pin, r);
    }
  }
  if (view.aim) {
    el('circle', { class: 'pin-aim', cx: view.aim.x, cy: view.aim.y, r: 19 * px, 'stroke-width': 2.5 * px }, g);
    drawPin(g, { result: 'sent', ...view.aim }, 12 * px);
  }
}

function drawZoneLabel(parent, z, s) {
  if (!z.label) return;
  const [x, y] = z.labelPos || polyCenter(z.points);
  const attrs = { class: `zone-label zone-label-${z.kind}`, x, y: y + 0.2 * s, 'text-anchor': 'middle' };
  if (z.rotate) attrs.transform = `rotate(${z.rotate} ${x} ${y})`;
  el('text', attrs, parent).textContent = z.label;
}

/** The lower right half of a circle: a two-colour hold's second colour. */
const half = (x, y, r) => {
  const c = r * Math.SQRT1_2;
  return `M${x + c} ${y - c}A${r} ${r} 0 0 1 ${x - c} ${y + c}Z`;
};

const RIM = 1.1;   // backing around a pin, relative to its radius: keeps it readable on any floor

/** A pin on the map, of outer radius `r`. */
function drawPin(parent, pin, r) {
  const g = el('g', { class: `pin pin-${pin.result}` }, parent);
  el('circle', { class: 'pin-back', cx: pin.x, cy: pin.y, r: r * RIM }, g);
  pinFace(g, pin, pin.x, pin.y, r);
}

/**
 * Centre = hold colour (split for two-colour holds, empty when none was recorded), ring = difficulty colour;
 * a hairline when the difficulty is a number, because that ring is neutral and says nothing by its colour.
 * Shape carries the result so colour is never the only cue: solid ring = sent, ⚡ badge = flash,
 * dashed ring = tried (with a gap to the centre, so the dashes stay visible on any hold colour).
 */
function pinFace(parent, { ring, fill, fill2, number, result }, x, y, r) {
  const tried = result === 'tried';
  const width = r * (number ? 0.12 : 0.26);
  const inner = r - width * (tried ? 1 : 0.9) - (tried ? r * 0.1 : 0);
  el('circle', { cx: x, cy: y, r: inner, fill: fill || 'var(--surface-solid)' }, parent);
  if (fill2) el('path', { d: half(x, y, inner), fill: fill2 }, parent);
  const mid = r - width / 2;
  const dash = (2 * Math.PI * mid) / 9;
  el('circle', {
    class: 'pin-ring', cx: x, cy: y, r: mid, stroke: ring, 'stroke-width': width,
    ...(tried ? { 'stroke-dasharray': `${dash * 0.62} ${dash * 0.38}` } : {})
  }, parent);
  if (number) pinNumber(parent, { fill, fill2, number }, x, y, r);
  if (result === 'flash') flashBadge(parent, badgeAt(x, y, r));
}

/** Where the ⚡ badge of a pin of radius `r` sits: its upper right edge. */
const badgeAt = (x, y, r) => ({ cx: x + r * 0.82, cy: y - r * 0.82, r: r * 0.6 });

function flashBadge(parent, { cx, cy, r }) {
  const disc = r * 0.85;
  el('circle', { class: 'pin-back', cx, cy, r }, parent);
  el('circle', { class: 'flash-disc', cx, cy, r: disc }, parent);
  el('path', { class: 'flash-bolt', d: 'M.18-.72-.46.12H-.04L-.18.72.46-.12H.04Z', transform: `translate(${cx} ${cy}) scale(${disc})` }, parent);
}

/** Black or white, whichever reads better on `hex`. */
const inkOn = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#111111' : '#ffffff';
};

/** The difficulty (a number, or a Font grade like 6A+) on a pin of radius `r`. */
function pinNumber(parent, { fill, fill2, number }, x, y, r) {
  const ink = fill ? inkOn(fill) : 'var(--text)';
  const size = r * [1.3, 1.05, 0.8][Math.min(3, String(number).length) - 1];
  el('text', {
    class: 'pin-number', x, y: y + size * 0.36, 'text-anchor': 'middle', 'font-size': size, fill: ink,
    // On two colours an outline keeps the number readable on both halves.
    ...(fill2 ? { stroke: ink === '#ffffff' ? '#111111' : '#ffffff', 'stroke-width': r * 0.22 } : {})
  }, parent).textContent = String(number);
}

/**
 * A pin as a small standalone SVG (the sheet's outcome buttons preview the pin they will drop).
 */
export function pinIcon(pin) {
  const svg = el('svg', { viewBox: '-1 -1 2 2', 'aria-hidden': 'true' });
  pinFace(svg, pin, 0, 0, 0.68);
  return svg;
}

/** The ⚡ badge alone, as the sign for flashes. */
export function flashIcon() {
  const svg = el('svg', { class: 'sym-flash', viewBox: '-1 -1 2 2', 'aria-hidden': 'true' });
  flashBadge(svg, { cx: 0, cy: 0, r: 1 / 0.85 });
  return svg;
}

/**
 * Renders the floor-zone key and the wall legend (code + name) inside `host`.
 */
export function renderMapLegend(host, { walls = [], zones = [] }) {
  const parts = [];
  const kinds = new Set((zones || []).map((z) => z.kind));
  const KEY = [['mat', 'Mats'], ['walkway', 'Walking'], ['area', 'Areas'], ['floor', '2nd floor']];
  const items = KEY.filter(([k]) => kinds.has(k)).map(([k, label]) =>
    h('span', { class: 'zone-key-item' }, h('i', { class: `zone-swatch zone-swatch-${k}` }), label));
  if (items.length) parts.push(h('div', { class: 'zone-key' }, ...items));

  if (walls.length) {
    parts.push(h('ul', { class: 'wall-legend' }, ...walls.map((w, i) =>
      h('li', { class: 'wall-legend-item' },
        h('span', { class: 'wall-code-pill', text: w.code || `W${i + 1}` }),
        h('span', { class: 'wall-legend-name', text: w.name })))));
  }

  host.replaceChildren(...parts);
  host.hidden = parts.length === 0;
}

/**
 * A small static preview of a gym (outline, zones, walls) as a standalone SVG. A gym taller than it
 * is wide is turned on its side so the preview fits a wide card. No labels, grid or pins.
 */
export function mapThumb({ cols, rows, outline, zones, walls }) {
  const turn = rows > cols;
  const w = turn ? rows : cols;
  const ht = turn ? cols : rows;
  const pad = Math.max(w, ht) * 0.015;
  const svg = el('svg', {
    class: 'map-thumb', viewBox: `${-pad} ${-pad} ${w + 2 * pad} ${ht + 2 * pad}`,
    preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true'
  });
  // Turned: (x, y) → (y, cols - x), i.e. a quarter turn anticlockwise.
  const g = el('g', turn ? { transform: `translate(0 ${cols}) rotate(-90)` } : {}, svg);
  const pts = (list) => list.map((p) => p.join(',')).join(' ');
  if (outline && outline.length >= 3) el('polygon', { class: 'thumb-outline', points: pts(outline) }, g);
  for (const z of zones || []) el('polygon', { class: 'thumb-zone', points: pts(z.points) }, g);
  for (const wall of walls) {
    if (wall.points.length === 1) el('circle', { class: 'thumb-dot', cx: wall.points[0][0], cy: wall.points[0][1], r: 0.6 }, g);
    else el('polyline', { class: 'thumb-wall', points: pts(wall.points) }, g);
  }
  return svg;
}
