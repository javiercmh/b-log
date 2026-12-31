// levels.js — the two Progress cards that compare gyms: every gym's grades side by side on one scale from
// its easiest to its hardest, and the level of the tops per period. Pure presentation: never reads the store.
// The scale assumes that the middle of one gym is about the middle of another (`gradeLevel` in stats.js).

import { h, svg, gradeLabel } from './dom.js';

const W = 340;
const NOTE = 'Compares each gym’s own scale: its middle grades count as middle. A rough guide, not an exact match.';
const BANDS = ['Easier', 'Middle', 'Harder'];

const text = (parent, x, y, content, attrs = {}) => {
  svg('text', { x, y, ...attrs }, parent).textContent = content;
};

const card = (title, unrated, ...content) => h('div', { class: 'card level-card' }, h('h2', { text: title }), ...content,
  h('p', { class: 'muted level-note', text: unrated ? `${NOTE} ${unrated} top${unrated === 1 ? '' : 's'} without a rating left out.` : NOTE }));

/**
 * One column per gym, all equally tall, hardest on top. `gyms` is [{ name, rows: [{ grade, tops }] }], rows easiest
 * first. More than three gyms scroll sideways.
 */
export function sideBySideCard(gyms, unrated) {
  const tall = 234;
  const labels = 46;
  const gap = 24;   // room for the grade's name left of its bar
  const col = Math.max(98, (W - labels) / gyms.length);
  const width = labels + col * gyms.length;
  const said = gyms.map((g) => `${g.name}: ${[...g.rows].reverse().filter((r) => r.tops).map((r) => `${gradeLabel(r.grade)} ${r.tops}`).join(', ') || 'no tops'}`);
  const root = svg('svg', { class: 'level-svg', viewBox: `0 0 ${width} ${tall + 24}`, role: 'img', 'aria-label': `Tops per grade, hardest first. ${said.join('. ')}` });
  if (width > W) root.style.width = `${(100 * width) / W}%`;
  BANDS.forEach((b, i) => text(root, 0, tall - (tall * (i + 0.5)) / 3 + 4, b));

  gyms.forEach((g, k) => {
    const x = labels + col * k + gap;
    const w = col - gap - 4;
    const step = tall / g.rows.length;
    const size = Math.min(11, step * 0.8);
    const max = Math.max(1, ...g.rows.map((r) => r.tops));
    g.rows.forEach(({ grade, tops }, i) => {
      const y = tall - step * (i + 1);
      const box = { x, y: y + 1, height: step - 2, rx: Math.min(4, step / 4) };
      svg('rect', { ...box, class: 'level-track', width: w }, root);
      // The bar leaves room for its count, which so never stands on a grade's colour.
      if (tops) svg('rect', { ...box, class: 'level-bar', width: Math.max(4, ((w - 24) * tops) / max), fill: grade.color }, root);
      if (grade.number) text(root, x - 5, y + step / 2 + size * 0.36, grade.name, { class: 'strong', 'text-anchor': 'end', 'font-size': size });
      else svg('circle', { class: 'level-bar', cx: x - 10, cy: y + step / 2, r: Math.min(5, step * 0.4), fill: grade.color }, root);
      if (tops) text(root, x + w - 4, y + step / 2 + size * 0.36, String(tops), { class: 'strong', 'text-anchor': 'end', 'font-size': size });
    });
    // The name fits its column: about 6 units per character.
    const room = Math.floor(col / 6);
    text(root, x + w / 2 - gap / 2, tall + 17, g.name.length > room ? `${g.name.slice(0, room - 1).trim()}…` : g.name, { class: 'strong', 'text-anchor': 'middle' });
  });
  for (const i of [1, 2]) svg('line', { class: 'level-third', x1: 0, x2: width, y1: (tall * i) / 3, y2: (tall * i) / 3 }, root);
  return card('Grades side by side', unrated, h('div', { class: 'level-scroll' }, root));
}

/** The middle top and the range per period. `buckets` come from `levelBuckets`; `label(start, long)` names a period. */
export function levelCard(buckets, unrated, label, labelEvery) {
  const tall = 170;
  const left = 46;
  const slot = (W - left) / buckets.length;
  const y = (level) => tall * (1 - level);
  const band = (level) => BANDS[Math.min(2, Math.floor(level * 3))].toLowerCase();
  const said = buckets.filter((b) => b.count).map((b) => `${label(b.start, true)}: ${band(b.median)}`);
  const root = svg('svg', { class: 'level-svg', viewBox: `0 0 ${W} ${tall + 24}`, role: 'img', 'aria-label': `Typical top. ${said.join('; ') || 'No rated tops yet'}` });
  BANDS.forEach((b, i) => {
    const top = tall - (tall * (i + 1)) / 3;
    svg('rect', { class: 'level-track', x: left, y: top + 1, width: W - left, height: tall / 3 - 2, rx: 4 }, root);
    text(root, 0, top + tall / 6 + 4, b);
  });
  const points = [];
  buckets.forEach((b, i) => {
    const x = left + slot * (i + 0.5);
    const last = i === buckets.length - 1;
    if ((buckets.length - 1 - i) % labelEvery === 0) text(root, last ? W : x, tall + 17, label(b.start), { 'text-anchor': last ? 'end' : 'middle' });
    if (!b.count) return;
    points.push([x, y(b.median)]);
    svg('line', { class: 'level-range', x1: x, x2: x, y1: y(b.low), y2: y(b.high) }, root);
  });
  svg('polyline', { class: 'level-line', points: points.map((p) => p.join()).join(' ') }, root);
  for (const [cx, cy] of points) svg('circle', { class: 'level-dot', cx, cy, r: 4 }, root);
  return card('Your level over time', unrated, root, h('div', { class: 'chart-legend' },
    h('span', {}, h('i', { class: 'dot level-key-typical' }), 'Typical top'),
    h('span', {}, h('i', { class: 'dot level-key-range' }), 'Easiest to hardest')));
}
