// progress.js — the Progress screen: climbing frequency, headline tiles and a stacked bar chart of tops per period.
// Bar colours are the gym's own grade colours (identity is fixed by the hold colour), so the
// legend, per-bar details and the table view always carry the grade names as well.
// Number and Font grades have no colour of their own: they get shades of the accent, stronger = harder.
// Difficulties are never mixed across gyms: "All gyms" splits tops by gym and compares grades only by their
// place on each gym's own scale (levels.js); a chosen gym shows its own grades. Untracked gyms are left out.

import * as store from './store.js';
import { NO_GRADE, topBuckets, summary, firstTopIds, gradeCounts, niceScale, localIso, parseIso, addDays, weekStart, monthStart, frequency, isTop, gradeLevel, gradeKind, levelBuckets } from './stats.js';
import { $, h, svg, gradeLabel } from './dom.js';
import { sideBySideCard, levelCard } from './levels.js';

const ALL = 'all';
const COUNT = 12;
const W = 340;
const H = 190;
const M = { top: 10, right: 6, bottom: 24, left: 26 };

/** The shade of a number grade: towards the accent up to the middle, then on towards the text colour. */
function shade(number, top) {
  const t = top > 1 ? (number - 1) / (top - 1) : 1;
  return t <= 0.5 ? `color-mix(in srgb, var(--accent) ${Math.round(30 + 140 * t)}%, var(--surface-solid))`
    : `color-mix(in srgb, var(--text) ${Math.round(140 * (t - 0.5))}%, var(--accent))`;
}

/** A gym's grades, with number and Font grades given the shade they are charted in. */
function chartGrades(gymId) {
  const all = store.allGrades(gymId);
  const top = (kind) => Math.max(...all.filter((g) => gradeKind(g) === kind).map((g) => g.number));
  return all.map((g) => (g.number ? { ...g, color: shade(g.number, top(gradeKind(g))) } : g));
}

/** How gyms are told apart in the chart: the accent, fading towards the card. Always named in the legend. */
const gymShade = (i) => `color-mix(in srgb, var(--accent) ${[100, 40, 70, 20][i % 4]}%, var(--surface-solid))`;

let period = 'week';
let view = ALL;   // or a gym's id
let activeIndex = null;
let activeDay = null;

export function init() {
  for (const btn of document.querySelectorAll('.seg[data-period]')) {
    btn.onclick = () => {
      period = btn.dataset.period;
      activeIndex = null;
      document.querySelectorAll('.seg[data-period]').forEach((b) => b.classList.toggle('active', b === btn));
      render();
    };
  }
  $('chart-table-toggle').onclick = () => {
    const table = $('chart-table');
    table.hidden = !table.hidden;
    $('chart-table-toggle').textContent = table.hidden ? 'Table' : 'Chart';
    $('chart').hidden = !table.hidden;
    $('chart-tip').hidden = true;
    activeIndex = null;
  };
}

/** Every how many bars the time axis is labelled. */
const labelEvery = () => (period === 'week' ? 3 : 2);

function bucketLabel(start, long = false) {
  const d = parseIso(start);
  if (period === 'month') return d.toLocaleDateString('en-GB', long ? { month: 'long', year: 'numeric' } : { month: 'short' });
  return long ? `Week of ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Start of the period `count` periods before `start`. */
function periodsBefore(start, count) {
  if (period !== 'month') return addDays(start, -7 * count);
  const d = parseIso(start);
  d.setMonth(d.getMonth() - count);
  return localIso(d);
}

/** All gyms or one of them. Only shown with two or more tracked gyms to choose from. */
function renderTabs(gyms) {
  const tab = (id, name) => h('button', {
    type: 'button', class: view === id ? 'seg active' : 'seg', 'aria-pressed': String(view === id), title: name, text: name,
    onclick: () => { view = id; activeIndex = null; activeDay = null; render(); }
  });
  const focused = $('gym-tabs').contains(document.activeElement);
  $('gym-tabs').hidden = gyms.length < 2;
  $('gym-tabs').replaceChildren(tab(ALL, 'All gyms'), ...gyms.map((g) => tab(g.id, g.name)));
  if (focused) $('gym-tabs').querySelector('.active').focus({ preventScroll: true });
}

export function render() {
  const today = localIso();
  const known = store.gyms();
  const gyms = known.filter((g) => g.count && store.isTracked(g.id))
    .map((g, i) => ({ ...g, color: gymShade(i), grades: chartGrades(g.id) }));
  const off = known.filter((g) => g.count && !store.isTracked(g.id));
  if (!gyms.some((g) => g.id === view)) view = ALL;
  renderTabs(gyms);
  $('untracked-note').hidden = !off.length;
  $('untracked-note').textContent = `Not counted: ${off.map((g) => g.name).join(', ')}. Change this in Setup under Tracked gyms.`;

  // With a single gym there is nothing to compare, so its own page is the whole story.
  const mixed = view === ALL && gyms.length > 1;
  const shown = mixed ? gyms : [gyms.find((g) => g.id === view) || gyms[0]].filter(Boolean);
  const ids = new Set(shown.map((g) => g.id));
  const sends = store.sends.filter((s) => ids.has(store.gymOf(s)));
  const rated = mixed ? [] : shown[0]?.grades || [];
  // What the chart stacks: gyms, or grades with the boulders without a rating below the easiest.
  const parts = mixed ? [...gyms].reverse() : [NO_GRADE, ...rated];
  const counted = mixed ? sends.map((s) => ({ ...s, gradeId: store.gymOf(s) })) : sends;

  const buckets = topBuckets(counted, period, COUNT, today);
  const from = buckets[0].start;
  const keyOf = period === 'month' ? monthStart : weekStart;
  const inRange = sends.filter((s) => keyOf(s.date) >= from);
  const prevFrom = periodsBefore(from, COUNT);
  const before = sends.filter((s) => keyOf(s.date) >= prevFrom && keyOf(s.date) < from);

  $('chart-title').textContent = period === 'month' ? 'Tops per month' : 'Tops per week';
  $('tiles-caption').textContent = period === 'month'
    ? 'Last 12 months, compared with the 12 before'
    : 'Last 12 weeks, compared with the 12 before';
  renderFrequency(sends, shown, today);
  const firsts = firstTopIds(sends);
  renderTiles(summary(inRange, rated, firsts), summary(before, rated, firsts), !mixed);
  $('grade-bars-card').hidden = mixed;
  $('grade-bars-title').textContent = shown[0] && store.usesNumbers(shown[0].id) ? 'Tops by grade' : 'Tops by colour';
  if (!mixed) renderGradeBars(inRange, parts);
  $('level-cards').hidden = !mixed;
  $('level-cards').replaceChildren(...(mixed ? levelCards(inRange, gyms, today) : []));
  renderChart(buckets, parts);
  renderLegend(buckets, parts);
  renderTable(buckets, parts);
}

/** The comparison of gyms by relative difficulty, for the tops of the shown range. */
function levelCards(inRange, gyms, today) {
  const tops = inRange.filter(isTop);
  const columns = gyms.map((g) => {
    const counts = new Map(gradeCounts(tops.filter((s) => store.gymOf(s) === g.id), g.grades).map((r) => [r.grade.id, r.flash + r.sent]));
    // The gym's own scale; grades of a style it no longer uses are not on it.
    return { name: g.name, rows: store.gradeList(g.id).map((x) => ({ grade: g.grades.find((y) => y.id === x.id), tops: counts.get(x.id) || 0 })) };
  }).filter((c) => c.rows.length);
  const gradesOf = new Map(gyms.map((g) => [g.id, g.grades]));
  const levels = tops.map((s) => ({ date: s.date, level: gradeLevel(s.gradeId, gradesOf.get(store.gymOf(s))) })).filter((t) => t.level !== null);
  const unrated = tops.length - levels.length;
  return [
    sideBySideCard(columns, unrated),
    levelCard(levelBuckets(levels, period, COUNT, today), unrated, bucketLabel, labelEvery())
  ];
}

/** The last 7 days as dots and days per week for 12 weeks. The Weeks / Months switch doesn't apply. */
function renderFrequency(sends, gyms, today) {
  const card = $('frequency');
  const focused = card.contains(document.activeElement) ? document.activeElement.dataset.date : null;
  const { days, count, weeks, average } = frequency(sends, today);
  const parts = [h('h2', { text: 'How often you climb' })];
  if (!days.some((d) => d.date === activeDay && d.climbed)) activeDay = null;

  if (count) {
    parts.push(h('p', { class: 'freq-head' }, h('b', { text: String(count) }),
      ` climbing day${count === 1 ? '' : 's'} in the last 7`));
    parts.push(h('div', { class: 'freq-days' }, ...days.map((d) => {
      const tops = d.sends.filter(isTop).length;
      const long = parseIso(d.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
      const label = d.climbed ? `${long}: ${tops} top${tops === 1 ? '' : 's'}${tops ? '' : ', tries only'}` : `${long}: no climbing`;
      const dot = h('span', { class: `freq-dot${tops ? ' topped' : d.climbed ? ' tried' : ''}`, 'aria-hidden': 'true', text: tops ? String(tops) : '' });
      const name = h('span', { class: 'freq-name', 'aria-hidden': 'true', text: parseIso(d.date).toLocaleDateString('en-GB', { weekday: 'short' }) });
      const cls = `freq-day${d.date === today ? ' today' : ''}`;
      // Only a climbing day has details to open.
      if (!d.climbed) return h('span', { class: cls, role: 'img', 'aria-label': label }, dot, name);
      return h('button', {
        type: 'button', class: cls, 'data-date': d.date, 'aria-label': label, 'aria-expanded': String(d.date === activeDay),
        onclick: () => { activeDay = activeDay === d.date ? null : d.date; renderFrequency(sends, gyms, today); }
      }, dot, name);
    })));
    const day = days.find((d) => d.date === activeDay);
    if (day) parts.push(dayDetails(day, gyms));
  }

  if (weeks.some((w) => w.days)) {
    const date = (iso) => parseIso(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    parts.push(h('p', { class: 'sheet-label', text: average ? `Days per week · average ${average.toFixed(1)}` : 'Days per week' }),
      h('div', { class: 'freq-weeks', role: 'img', 'aria-label': `Climbing days per week: ${weeks.map((w) => `week of ${date(w.start)}, ${w.days}`).join('; ')}` },
        ...weeks.map((w) => h('span', {}, h('em', { text: w.days ? String(w.days) : '' }), h('i', { style: `height:${w.days * 8}px` })))),
      h('div', { class: 'freq-ends' }, h('span', { text: date(weeks[0].start) }), h('span', { text: 'This week' })));
  } else if (!count) {
    parts.push(h('p', { class: 'muted', text: 'Your climbing days appear here.' }));
  }
  card.replaceChildren(...parts);
  if (focused) card.querySelector(`[data-date="${focused}"]`)?.focus({ preventScroll: true });
}

/** Tops per grade on one day, hardest first, under each gym climbed at, and the tries. */
function dayDetails(day, gyms) {
  const tops = day.sends.filter(isTop).length;
  const tried = day.sends.length - tops;
  const rows = gyms.flatMap((g) => {
    const own = gradeCounts(day.sends.filter((s) => store.gymOf(s) === g.id), [NO_GRADE, ...g.grades]).filter((r) => r.flash + r.sent).reverse();
    return [
      own.length && gyms.length > 1 ? h('div', { class: 'tip-row tip-gym', text: g.name }) : null,
      ...own.map((r) => h('div', { class: 'tip-row' }, h('span', { class: 'dot', style: `background:${r.grade.color}` }),
        h('span', { text: r.grade.name }), h('b', { text: String(r.flash + r.sent) })))
    ];
  });
  return h('div', { class: 'chart-tip' },
    h('div', { class: 'tip-row' }, h('strong', { text: parseIso(day.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }) }),
      h('b', { text: `${tops} top${tops === 1 ? '' : 's'}` })),
    ...rows,
    tried ? h('div', { class: 'tip-row' }, h('span', { text: 'Tried, not topped' }), h('b', { text: String(tried) })) : null);
}

/** `hardest`: whether to show the hardest top, which only means something within one gym. */
function renderTiles(now, before, hardest) {
  const delta = (a, b) => {
    const d = a - b;
    return h('span', { class: `delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`, text: d === 0 ? '±0' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}` });
  };
  const tile = (label, value, foot, lead = null, small = false) =>
    h('div', { class: 'tile' }, h('div', { class: 'label', text: label }),
      h('div', { class: small ? 'value small' : 'value' }, lead, value), foot);
  const hard = now.hardest;
  const wasHard = before.hardest && (!hard || before.hardest.id !== hard.id)
    ? h('span', { class: 'delta', text: `was ${before.hardest.name}` }) : null;
  $('tiles').classList.toggle('three', !hardest);
  $('tiles').replaceChildren(...[
    tile('Sessions', String(now.sessions), delta(now.sessions, before.sessions)),
    tile('Tops', String(now.tops), delta(now.tops, before.tops)),
    tile('Flash rate', now.firstTops ? `${Math.round((100 * now.flashes) / now.firstTops)}%` : '—',
      h('span', { class: 'delta', text: `${now.flashes} of ${now.firstTops} first top${now.firstTops === 1 ? '' : 's'}` })),
    hardest && tile('Hardest top', hard ? hard.name : '—', wasHard,
      hard && !hard.number ? h('span', { class: 'gpill', style: `background:${hard.color}` }) : null, true)
  ].filter(Boolean));
}

/** Tops per colour, hardest first; the solid part of each bar is the flashes. */
function renderGradeBars(sends, grades) {
  const rows = gradeCounts(sends, grades).filter((r) => r.flash + r.sent).reverse();
  if (!rows.length) {
    $('grade-bars').replaceChildren(h('p', { class: 'muted', text: 'No tops in this range yet.' }));
    return;
  }
  const max = Math.max(...rows.map((r) => r.flash + r.sent));
  $('grade-bars').replaceChildren(...rows.map((r) => {
    const tops = r.flash + r.sent;
    return h('div', { class: 'gb-row', 'aria-label': `${gradeLabel(r.grade)}: ${tops} tops, ${r.flash} flashed` },
      h('span', { class: 'gb-name' }, h('i', { class: 'dot', style: `background:${r.grade.color}` }), r.grade.name),
      h('span', { class: 'gb-track' },
        h('span', { class: 'gb-bar', style: `width:${(100 * tops) / max}%;--g:${r.grade.color}` },
          h('span', { class: 'gb-flash', style: `width:${(100 * r.flash) / tops}%` }))),
      h('span', { class: 'gb-n', text: String(tops) }));
  }));
}

function renderChart(buckets, grades) {
  const { max, ticks } = niceScale(Math.max(0, ...buckets.map((b) => b.total)));
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const slot = plotW / buckets.length;
  const barW = Math.min(18, slot * 0.62);
  const y = (v) => M.top + plotH - (v / max) * plotH;

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': $('chart-title').textContent });
  const axis = svg('g', { class: 'axis' }, root);
  for (let i = 0; i <= ticks; i++) {
    const v = (max / ticks) * i;
    svg('line', { class: 'gridline', x1: M.left, x2: W - M.right, y1: y(v), y2: y(v) }, axis);
    const t = svg('text', { x: M.left - 6, y: y(v) + 3.5, 'text-anchor': 'end' }, axis);
    t.textContent = String(v);
  }

  buckets.forEach((b, i) => {
    const cx = M.left + slot * i + slot / 2;
    if ((buckets.length - 1 - i) % labelEvery() === 0) {
      const t = svg('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, axis);
      t.textContent = bucketLabel(b.start);
    }

    const col = svg('g', { class: i === activeIndex ? 'bar-col active' : 'bar-col' }, root);
    svg('rect', { class: 'hit', x: cx - slot / 2, y: M.top, width: slot, height: plotH, rx: 4 }, col);
    if (b.total > 0) {
      // Clip the stack to a rounded top; the clip extends below the baseline so the bottom stays square.
      const clipId = `clip-${i}`;
      const clip = svg('clipPath', { id: clipId }, root);
      svg('rect', { x: cx - barW / 2, y: y(b.total), width: barW, height: y(0) - y(b.total) + 4, rx: 4 }, clip);
      const stack = svg('g', { 'clip-path': `url(#${clipId})` }, col);
      let acc = 0;
      for (const g of grades) {
        const n = b.byGrade[g.id] || 0;
        if (!n) continue;
        const top = y(acc + n);
        const bottom = y(acc);
        svg('rect', { class: 'bar-seg', x: cx - barW / 2, y: top, width: barW, height: bottom - top, fill: g.color }, stack);
        // 2px surface gap between stacked segments.
        if (acc > 0) svg('rect', { x: cx - barW / 2, y: bottom - 1, width: barW, height: 2, fill: 'var(--surface)' }, stack);
        acc += n;
      }
    }
    col.addEventListener('click', () => { activeIndex = activeIndex === i ? null : i; render(); });
  });

  $('chart').replaceChildren(root);
  renderTip(buckets, grades);
}

function renderTip(buckets, grades) {
  const tip = $('chart-tip');
  if (activeIndex === null) { tip.hidden = true; return; }
  const b = buckets[activeIndex];
  const rows = grades.filter((g) => b.byGrade[g.id]).reverse().map((g) =>
    h('div', { class: 'tip-row' }, h('span', { class: 'dot', style: `background:${g.color}` }),
      h('span', { text: g.name }), h('b', { text: String(b.byGrade[g.id]) })));
  tip.replaceChildren(
    h('div', { class: 'tip-row' }, h('strong', { text: bucketLabel(b.start, true) }), h('b', { text: `${b.total} top${b.total === 1 ? '' : 's'}` })),
    ...rows);
  tip.hidden = false;
}

function renderLegend(buckets, grades) {
  const used = grades.filter((g) => buckets.some((b) => b.byGrade[g.id]));
  $('chart-legend').replaceChildren(...(used.length ? used : []).map((g) =>
    h('span', {}, h('i', { class: 'dot', style: `background:${g.color}` }), g.name)));
  if (!used.length) $('chart-legend').replaceChildren(h('span', { text: 'No tops in this range yet.' }));
}

function renderTable(buckets, grades) {
  const used = grades.filter((g) => buckets.some((b) => b.byGrade[g.id]));
  const head = h('tr', {}, h('th', { text: period === 'month' ? 'Month' : 'Week' }),
    ...used.map((g) => h('th', { text: g.name })), h('th', { text: 'Total' }));
  const body = [...buckets].reverse().map((b) => h('tr', {}, h('td', { text: bucketLabel(b.start) }),
    ...used.map((g) => h('td', { text: String(b.byGrade[g.id] || 0) })), h('td', { text: String(b.total) })));
  $('chart-table').replaceChildren(h('table', {}, h('thead', {}, head), h('tbody', {}, body)));
}
