// climb.js — the Climb screen: the routes on the walls, day sheet, colour palette, logging,
// placing and moving pins, wall resets and the day summary.

import * as store from './store.js';
import { createMap, pinIcon } from './map.js';
import { snapToWall, wallExtent, wallLength, distanceAlong, pointAlong, spread } from './geometry.js';
import { gradeCounts, localIso, addDays, parseIso, isTop, routesOn, routeKey, RESULTS } from './stats.js';
import { $, h, toast, attempt, namedSwatch, paint } from './dom.js';

const TOUCH = 22;        // screen pixels: how far from a pin or wall a tap still counts
const GAP = 0.5;         // grid units: routes are shown at least this far apart along their wall
const RESULT_WORD = { flash: 'flashed', sent: 'sent', tried: 'tried' };
const RESULT_LABEL = { flash: 'Flash', sent: 'Sent', tried: 'Tried' };

let day = localIso();
let followToday = true;  // keeps showing "today" when the app is reopened on a later day
let openWall = null;     // id of the wall zoomed into, with its route list
let placing = null;      // { key | null, wallId, x, y, gradeId, holdId, back } while a pin is placed
let map = null;
let drawnAim = null;     // where the pin being placed is drawn (spread from its neighbours)
let shown = [];          // the routes on the walls on the shown day

export function init() {
  map = createMap($('climb-map'), {
    onTap: handleTap, grab: grabPin, drag: movePin,
    view: (whole) => { $('map-fit').hidden = whole || Boolean(placing); }   // nothing to zoom out to
  });

  $('day-prev').onclick = () => setDay(addDays(day, -1));
  $('day-next').onclick = () => setDay(addDays(day, 1));
  $('day-btn').onclick = openDay;
  $('map-fit').onclick = () => { openWall = null; render(); map.fit(); };

  const dialog = $('sheet');
  dialog.addEventListener('close', () => {
    if (dialog.open) return;          // already reopened with something else
    if (placing) stopPlacing();
    render();
  });
  // A tap on the backdrop closes it; the pin sheet has none and must not lose the pin to a stray tap.
  dialog.addEventListener('click', (e) => { if (e.target === dialog && !placing) dialog.close(); });
}

/** Called when another tab is shown: the pin sheet is not modal, so it has to be closed. */
export function leave() {
  if (placing) stopPlacing();
  if ($('sheet').open) $('sheet').close();
}

/** Called when the app becomes visible again: roll over to the new day if we were on today. */
export function refreshToday() {
  const today = localIso();
  if (followToday && day !== today) { day = today; render(); }
}

function setDay(iso) {
  const today = localIso();
  day = iso > today ? today : iso;
  followToday = day === today;
  render();
}

function dayLabel(iso) {
  const today = localIso();
  if (iso === today) return 'Today';
  if (iso === addDays(today, -1)) return 'Yesterday';
  return parseIso(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** When a route was last logged, seen from the shown day. */
function since(date) {
  const days = Math.round((parseIso(day) - parseIso(date)) / 864e5);
  if (days === 0) return dayLabel(day).toLowerCase();
  if (day === localIso()) return days === 1 ? 'yesterday' : `${days} days ago`;
  return days === 1 ? 'the day before' : `${days} days earlier`;
}

const gradeColor = (id) => store.grade(id)?.color || '#888888';
const holdColor = (id) => store.hold(id)?.color || null;
const holdColor2 = (id) => store.hold(id)?.color2 || null;
const holdName = (id) => store.hold(id)?.name.toLowerCase() || null;
const routeName = (s) => [store.grade(s.gradeId)?.name || 'Boulder', holdName(s.holdId)].filter(Boolean).join(' · ');
const icon = (s, result) => pinIcon({ ring: gradeColor(s.gradeId), fill: holdColor(s.holdId), fill2: holdColor2(s.holdId), result });

// --- Rendering ---

/**
 * Where each route is drawn: on its wall's current shape (a layout revision can reshape it), and
 * side by side with its neighbours. The saved x/y never change. Returns a Map key → [x, y].
 */
function spots(routes, walls, aimed) {
  const out = new Map();
  for (const w of walls) {
    const here = routes.filter((r) => r.last.wallId === w.id && r.key !== aimed?.key)
      .map((r) => ({ key: r.key, x: r.last.x, y: r.last.y }));
    if (aimed && aimed.wallId === w.id) here.push({ key: 'aim', x: aimed.x, y: aimed.y });
    if (!here.length) continue;
    const length = wallLength(w.points);
    // Kept off the ends, so routes at a corner shared by two walls do not land on each other.
    const inset = Math.min(GAP / 2, length / 2);
    const at = spread(here.map((r) => distanceAlong(w.points, [r.x, r.y]) - inset), length - 2 * inset, GAP);
    here.forEach((r, i) => out.set(r.key, pointAlong(w.points, at[i] + inset)));
  }
  return out;
}

export function render() {
  const today = localIso();
  // Today needs no label: just the calendar. A past day shows its date and the arrows.
  const past = day < today;
  $('day-text').textContent = past ? dayLabel(day) : '';
  $('day-icon').toggleAttribute('hidden', past);
  $('day-btn').setAttribute('aria-label', `${dayLabel(day)}: day summary, choose day`);
  $('day-prev').hidden = $('day-next').hidden = !past;
  $('day-btn').disabled = $('day-prev').disabled = $('day-next').disabled = Boolean(placing);

  const walls = store.wallsOn(day);
  const hasWalls = walls.length > 0 || store.activeWalls().length > 0;
  $('climb-empty').hidden = hasWalls;
  $('climb-main').hidden = !hasWalls;
  if (!hasWalls) return;

  const wallIds = new Set(walls.map((w) => w.id));
  shown = routesOn(store.sends, day, today).filter((r) => wallIds.has(r.last.wallId));
  if (openWall && !wallIds.has(openWall)) openWall = null;

  renderPalette();
  renderWallPanel();
  // An open wall or a pin being placed gets the room of the palette.
  $('palette').hidden = Boolean(openWall || placing);
  renderMap(walls);
}

function renderMap(walls = store.wallsOn(day)) {
  // Once something is logged on the shown day, the routes of other days step back.
  const started = shown.some((r) => r.onDay);
  const aimed = placing && { key: placing.key, wallId: placing.wallId, x: placing.x, y: placing.y };
  const at = spots(shown, walls, aimed);
  drawnAim = at.get('aim') || null;

  // Walls of an older layout can reach past the current grid.
  const ext = wallExtent([...walls, { points: store.gym.outline || [] }]);
  const used = new Set(store.sends.filter((s) => s.date <= day).map((s) => s.wallId));
  const occupied = new Set(shown.map((r) => r.last.wallId));
  const latest = [...shown].sort((a, b) => b.last.date.localeCompare(a.last.date))[0];

  map.render({
    cols: Math.max(store.gym.cols, ext.cols),
    rows: Math.max(store.gym.rows, ext.rows),
    gymName: store.gym.name,
    outline: store.gym.outline,
    zones: store.gym.zones,
    walls,
    openWall,
    newWalls: new Set(walls.filter((w) => used.has(w.id) && !occupied.has(w.id)).map((w) => w.id)),
    home: latest ? [latest.last.x, latest.last.y] : null,
    pins: shown.filter((r) => at.has(r.key) && r.key !== placing?.key).map((r) => {
      const [x, y] = at.get(r.key);
      return {
        x, y, item: r.key, result: r.best, faded: started && !r.onDay, small: r.best !== 'tried' && !r.onDay,
        ring: gradeColor(r.last.gradeId), fill: holdColor(r.last.holdId), fill2: holdColor2(r.last.holdId)
      };
    }),
    aim: placing && at.has('aim')
      ? { x: at.get('aim')[0], y: at.get('aim')[1], ring: gradeColor(placing.gradeId), fill: holdColor(placing.holdId), fill2: holdColor2(placing.holdId) }
      : null,
    label: `Gym map with ${shown.length} routes`
  });
}

function renderPalette() {
  const counts = new Map(gradeCounts(store.sendsOn(day), store.gym.grades)
    .map((r) => [r.grade.id, r]));
  const selected = store.selectedGrade();
  $('palette').replaceChildren(...store.gym.grades.map((g) => {
    const r = counts.get(g.id);
    return namedSwatch(g, Boolean(selected && g.id === selected.id), () => {
      if (attempt(() => store.selectGrade(g.id))) render();
    }, r ? r.flash + r.sent : 0);
  }));
}

/** A route with its pin, and Sent / Tried for the shown day. A topped route can be sent again. */
function routeRow(r, onOpen) {
  const today = r.logs.filter((s) => s.date === day);
  const buttons = [h('button', { type: 'button', class: 'route-btn', text: today.some(isTop) ? '✓ Again' : '✓ Sent', onclick: () => logDay(r, 'sent') })];
  if (!today.length) buttons.push(h('button', { type: 'button', class: 'route-btn', text: 'Tried', onclick: () => logDay(r, 'tried') }));
  const tops = r.logs.filter(isTop).length;
  return h('div', { class: 'route' },
    h('button', { type: 'button', class: 'route-open', onclick: onOpen }, icon(r.last, r.best),
      h('span', { class: 'route-main' }, routeName(r.last),
        h('small', { text: `${r.best === 'tried' ? 'Open' : tops > 1 ? `Topped ${tops}×` : 'Topped'} · ${since(r.last.date)}` }))),
    ...buttons);
}

function renderWallPanel() {
  const panel = $('wall-panel');
  const scrolled = panel.dataset.wall === openWall ? panel.querySelector('.scroll')?.scrollTop : 0;
  panel.dataset.wall = openWall || '';
  const w = openWall && !placing ? store.wall(openWall) : null;
  panel.hidden = !w;
  if (!w) return;
  const order = (r) => [r.best === 'tried' ? 0 : 1, distanceAlong(w.points, [r.last.x, r.last.y])];
  const list = shown.filter((r) => r.last.wallId === w.id)
    .sort((a, b) => order(a)[0] - order(b)[0] || order(a)[1] - order(b)[1]);
  panel.replaceChildren(
    h('div', { class: 'row-between' }, h('b', { text: w.code ? `${w.code} · ${w.name}` : w.name }),
      h('button', { type: 'button', class: 'link-btn', id: 'wall-close', text: 'Close', onclick: () => { openWall = null; render(); } })),
    h('div', { class: 'scroll' }, ...(list.length
      ? list.map((r) => routeRow(r, () => openRoute(r.key)))
      : [h('p', { class: 'muted', text: 'No routes logged. Tap the wall to add one.' })])),
    ...(day === localIso() && list.length
      ? [h('button', { type: 'button', class: 'link-btn reset', id: 'wall-reset', text: '↻ This wall was reset', onclick: () => openReset(w) })]
      : []));
  panel.querySelector('.scroll').scrollTop = scrolled || 0;
}

// --- Tapping the map ---

function handleTap(p, badgeWall) {
  if (placing) { movePin(p); return; }
  const hits = map.hits(p, TOUCH);
  if (badgeWall && !(hits[0] && hits[0].px < 10)) {
    openWall = badgeWall;
    render();
    map.focus(store.wall(badgeWall).points);
    return;
  }
  const near = snapToWall(p, store.wallsOn(day), TOUCH / map.pixels());
  const keys = hits.flatMap((g) => g.items);
  if (keys.length === 1 && hits[0].px < 12) { openRoute(keys[0], near); return; }
  if (keys.length) { openHere(keys, near); return; }
  if (!near) { toast('Tap closer to a wall.'); return; }
  startNew(near);
}

// --- Sheet ---

function sheet(kicker, title, ...body) {
  const dialog = $('sheet');
  $('sheet-body').replaceChildren(
    h('div', { class: 'row-between' },
      h('h2', { id: 'sheet-title', tabindex: '-1', autofocus: true }, h('span', { class: 'sheet-kicker', text: kicker }), title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', text: '✕', onclick: () => dialog.close() })),
    ...body.filter(Boolean));
  dialog.classList.toggle('placing', Boolean(placing));
  if (!dialog.open) {
    if (placing) dialog.show();
    else dialog.showModal();
  }
}

/** The outcome buttons, each previewing the pin it gives the route. */
function results(send, choices, onPick) {
  return h('div', { class: 'results compact', style: `grid-template-columns:repeat(${choices.length},1fr)` },
    ...choices.map(([result, label]) => h('button', { type: 'button', class: 'result', 'data-result': result, onclick: () => onPick(result) },
      h('span', { class: 'result-pin' }, icon(send, result)), h('span', { text: label }))));
}

function undoToast(message, undo) {
  toast(message, 'Undo', () => { if (attempt(undo)) render(); });
}

/** Logs a route again on the shown day. A send turns that day's try into the top; later ones add up. */
function logDay(r, result) {
  const today = r.logs.filter((s) => s.date === day);
  if (result === 'tried' && today.length) return;
  const tried = today.some(isTop) ? null : today[0];
  let undo = null;
  const ok = attempt(() => {
    if (tried) {
      store.updateSend(tried.id, { result });
      undo = () => store.updateSend(tried.id, { result: tried.result });
    } else {
      const { gradeId, holdId, wallId, x, y } = r.last;
      const send = store.addSend({ date: day, gradeId, holdId, wallId, x, y, result, routeId: r.key });
      undo = () => store.removeSend(send.id);
    }
  });
  if ($('sheet').open) $('sheet').close();
  render();
  if (ok) undoToast(`${routeName(r.last)} ${RESULT_WORD[result]}`, undo);
}

/** Routes too close to tell apart by tapping, plus a way to add one next to them. */
function openHere(keys, spot) {
  const list = shown.filter((r) => keys.includes(r.key));
  if (!list.length) return;
  sheet(store.wall(list[0].last.wallId)?.name || 'Wall', `${list.length} route${list.length === 1 ? '' : 's'} here`,
    h('div', { class: 'scroll' }, ...list.map((r) => routeRow(r, () => openRoute(r.key, spot)))),
    spot && h('button', { type: 'button', class: 'btn primary', text: '+ New route here', onclick: () => startNew(spot) }));
}

function openRoute(key, spot = null) {
  const r = shown.find((x) => x.key === key);
  if (!r) return;
  const choices = [['sent', r.best === 'tried' ? 'Sent it' : 'Sent again']];
  if (!r.logs.some((s) => s.date === day)) choices.push(['tried', 'Tried']);
  const here = spot || { wallId: r.last.wallId, x: r.last.x, y: r.last.y };
  sheet(store.wall(r.last.wallId)?.name || 'Wall', routeName(r.last),
    h('div', {}, ...[...r.logs].reverse().map((s) => h('div', { class: 'log-row' },
      h('span', { text: dayLabel(s.date) }),
      h('b', { text: { flash: 'Flashed', sent: 'Sent', tried: 'Tried' }[s.result] })))),
    results(r.last, choices, (result) => logDay(r, result)),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn ghost sm', id: 'route-edit', text: 'Edit', onclick: () => openEdit(key) }),
      h('button', { type: 'button', class: 'btn ghost sm', id: 'route-move', text: 'Move pin', onclick: () => startMove(r) }),
      h('button', { type: 'button', class: 'btn ghost sm', text: '+ New here', onclick: () => startNew(here) }),
      day === localIso() ? h('button', { type: 'button', class: 'btn danger sm', id: 'route-gone', text: 'Gone', onclick: () => markGone(r) }) : null));
}

function markGone(r) {
  let undo = null;
  const ok = attempt(() => { undo = store.updateRoutes([r.key], { goneOn: day }); });
  $('sheet').close();
  render();
  if (ok) undoToast('Route taken off the wall', undo);
}

/** Corrections: the route's colours, each day's outcome, or deleting an entry or the whole route. */
function openEdit(key) {
  const logs = store.sends.filter((s) => routeKey(s) === key).sort((a, b) => a.date.localeCompare(b.date));
  if (!logs.length) { $('sheet').close(); return; }
  const last = logs.at(-1);
  const change = (fn) => {
    if (attempt(fn)) { render(); openEdit(key); }
    else $('sheet').close();   // the error toast is hidden behind a modal sheet
  };
  const remove = (undo, message) => {
    $('sheet').close();
    render();
    undoToast(message, undo);
  };
  sheet('Edit route', routeName(last),
    h('span', { class: 'sheet-label', text: 'Difficulty' }),
    h('div', { class: 'swatch-grid', role: 'radiogroup', 'aria-label': 'Difficulty colour' }, ...store.gym.grades.map((g) =>
      namedSwatch(g, g.id === last.gradeId, () => change(() => store.updateRoutes([key], { gradeId: g.id }))))),
    h('span', { class: 'sheet-label' }, 'Holds ', h('span', { class: 'muted', text: 'optional' })),
    h('div', { class: 'swatch-grid', role: 'radiogroup', 'aria-label': 'Hold colour' }, ...store.colours('holds').map((c) =>
      namedSwatch(c, c.id === last.holdId, () => change(() => store.updateRoutes([key], { holdId: c.id === last.holdId ? null : c.id }))))),
    h('div', { class: 'scroll' }, ...[...logs].reverse().map((s) => h('div', { class: 'log-row' },
      h('span', { text: dayLabel(s.date) }),
      h('div', { class: 'row' },
        h('div', { class: 'segmented' }, ...RESULTS.filter((x) => x !== 'flash' || s === logs[0]).map((x) =>
          h('button', { type: 'button', class: x === s.result ? 'seg active' : 'seg', text: RESULT_LABEL[x], onclick: () => change(() => store.updateSend(s.id, { result: x })) }))),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Delete the entry of ${dayLabel(s.date)}`, text: '🗑︎', onclick: () => {
          let removed = null;
          if (!attempt(() => { removed = store.removeSend(s.id); })) return;
          remove(() => store.restoreSend(removed.send, removed.index), 'Entry deleted');
        } }))))),
    h('button', { type: 'button', class: 'btn danger', id: 'route-delete', text: 'Delete route and its history', onclick: () => {
      let undo = null;
      if (attempt(() => { undo = store.removeRoute(key); })) remove(undo, 'Route deleted');
    } }));
}

// --- Placing and moving a pin ---

function placeSheet() {
  const wall = store.wall(placing.wallId);
  const dots = (label, list, current, pick) => h('div', { class: 'dots', role: 'radiogroup', 'aria-label': label },
    ...list.map((c) => h('button', {
      type: 'button', class: 'dot-btn', role: 'radio', 'aria-label': c.name, 'aria-checked': String(c.id === current),
      style: `background:${paint(c)}`, onclick: () => { pick(c.id); placeSheet(); renderMap(); }
    })));
  const tip = h('p', { class: 'muted', text: 'Drag the pin, or tap the wall, to place it exactly.' });
  const kicker = `${placing.key ? 'Move route' : 'New route'}${wall?.code ? ` · ${wall.code}` : ''}`;
  if (placing.key) {
    sheet(kicker, wall?.name || 'Wall', tip,
      h('button', { type: 'button', class: 'btn primary', id: 'place-done', text: 'Done', onclick: saveMove }));
    return;
  }
  sheet(kicker, wall?.name || 'Wall', tip,
    h('span', { class: 'sheet-label', text: 'Difficulty' }),
    dots('Difficulty colour', store.gym.grades, placing.gradeId, (id) => { placing.gradeId = id; }),
    h('span', { class: 'sheet-label' }, 'Holds ', h('span', { class: 'muted', text: 'optional' })),
    dots('Hold colour', store.colours('holds'), placing.holdId, (id) => { placing.holdId = placing.holdId === id ? null : id; }),
    results(placing, [['flash', 'Flash'], ['sent', 'Sent'], ['tried', 'Tried']], saveNew));
}

function startPlacing(next) {
  const back = placing ? placing.back : map.getView();
  placing = null;
  if ($('sheet').open) $('sheet').close();
  placing = { ...next, back };
  $('toast').hidden = true;   // it would lie over the sheet's swatches
  placeSheet();
  render();
  map.aim(drawnAim || [placing.x, placing.y], $('sheet').getBoundingClientRect().top);
}

function stopPlacing() {
  const { back } = placing;
  placing = null;
  $('sheet').classList.remove('placing');
  map.setView(back);
}

function startNew(spot) {
  const grade = store.selectedGrade();
  if (!grade) { toast('Add a colour in Setup first.'); return; }
  startPlacing({ key: null, wallId: spot.wallId, x: spot.x, y: spot.y, gradeId: grade.id, holdId: null });
}

function startMove(r) {
  const { wallId, x, y, gradeId, holdId } = r.last;
  // Start where the pin is drawn now, which can differ from the saved spot after a reshape.
  const w = store.wall(wallId);
  const spot = w ? snapToWall([x, y], [w], Infinity) : null;
  startPlacing({ key: r.key, wallId, x: spot?.x ?? x, y: spot?.y ?? y, gradeId, holdId });
}

function grabPin(p) {
  return Boolean(placing && drawnAim) && Math.hypot(p[0] - drawnAim[0], p[1] - drawnAim[1]) * map.pixels() < 32;
}

function movePin(p) {
  if (!placing) return;
  const spot = snapToWall(p, store.wallsOn(day), 60 / map.pixels());
  if (!spot) return;
  const wallChanged = spot.wallId !== placing.wallId;
  Object.assign(placing, { wallId: spot.wallId, x: spot.x, y: spot.y });
  if (wallChanged) placeSheet();
  renderMap();
}

/** Closes the pin sheet and returns to the view it was opened from. */
function finishPlacing() {
  const view = map.getView();
  const { back } = placing;
  placing = null;
  $('sheet').classList.remove('placing');
  $('sheet').close();
  render();
  map.setView(back || view);
}

function saveNew(result) {
  const { wallId, x, y, gradeId, holdId } = placing;
  let send = null;
  if (!attempt(() => { send = store.addSend({ date: day, gradeId, holdId, wallId, x, y, result }); })) return;
  finishPlacing();
  const holds = holdName(holdId);
  undoToast(`${store.grade(gradeId)?.name || 'Boulder'} ${RESULT_WORD[result]}${holds ? ` · ${holds} holds` : ''}`,
    () => store.removeSend(send.id));
}

function saveMove() {
  const { key, wallId, x, y } = placing;
  let undo = null;
  if (!attempt(() => { undo = store.updateRoutes([key], { wallId, x, y }); })) return;
  finishPlacing();
  undoToast('Pin moved', undo);
}

// --- Wall reset ---

function openReset(wall) {
  const list = shown.filter((r) => r.last.wallId === wall.id);
  // Routes climbed today are on the new set, so they start unticked.
  const gone = new Set(list.filter((r) => !r.onDay).map((r) => r.key));
  const draw = () => {
    const scrolled = $('sheet-body').querySelector('.scroll')?.scrollTop || 0;
    sheet('Wall was reset', wall.name,
    h('p', { class: 'muted', text: `Untick any route that is still up.${list.some((r) => r.onDay) ? ' Today\'s routes are kept.' : ''} Your history is kept.` }),
    h('div', { class: 'scroll' }, ...list.map((r) => h('button', {
      type: 'button', class: 'route', role: 'checkbox', 'aria-checked': String(gone.has(r.key)),
      onclick: () => { if (!gone.delete(r.key)) gone.add(r.key); draw(); }
    }, icon(r.last, r.best), h('span', { class: 'route-main', text: routeName(r.last) }),
    h('span', { class: 'muted', text: gone.has(r.key) ? '✓ gone' : 'still up' })))),
    h('button', {
      type: 'button', class: 'btn primary', id: 'reset-confirm', disabled: gone.size === 0,
      text: `Reset · clear ${gone.size} route${gone.size === 1 ? '' : 's'}`,
      onclick: () => {
        let undo = null;
        const ok = attempt(() => { undo = store.updateRoutes([...gone], { goneOn: day }); });
        $('sheet').close();
        render();
        if (ok) undoToast(`${wall.code || wall.name} reset`, undo);
      }
    }));
    $('sheet-body').querySelector('.scroll').scrollTop = scrolled;
  };
  draw();
}

// --- Day summary ---

/** The shown day: move to another one, and what was logged on it. */
function openDay() {
  const today = localIso();
  const go = (iso) => { setDay(iso); openDay(); };
  const rows = gradeCounts(store.sendsOn(day), store.gym.grades);
  const num = (n) => h('span', { class: n ? 'n' : 'n zero', text: String(n) });
  const sum = (key) => rows.reduce((a, r) => a + r[key], 0);
  const head = h('div', { class: 'sum-row head' }, h('span'), h('span'),
    h('span', { class: 'n', title: 'Flash' }, h('i', { class: 'sym sym-flash' })),
    h('span', { class: 'n', title: 'Sent' }, h('i', { class: 'sym sym-sent' })),
    h('span', { class: 'n', title: 'Tried' }, h('i', { class: 'sym sym-tried' })));
  const tops = sum('flash') + sum('sent');
  sheet('Day summary', dayLabel(day),
    h('div', { class: 'day-pick' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous day', text: '‹', onclick: () => go(addDays(day, -1)) }),
      h('input', { type: 'date', class: 'field', id: 'day-input', 'aria-label': 'Choose day', value: day, max: today, onchange: (e) => { if (e.target.value) go(e.target.value); } }),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next day', text: '›', disabled: day >= today, onclick: () => go(addDays(day, 1)) })),
    rows.length
      ? h('div', { class: 'summary' }, head, ...rows.map((r) => h('div', { class: 'sum-row' },
        h('span', { class: 'dot', style: `background:${r.grade.color}` }), h('span', { class: 'name', text: r.grade.name }),
        num(r.flash), num(r.sent), num(r.tried))),
      h('div', { class: 'sum-row total' }, h('span'), h('span', { text: `${tops} top${tops === 1 ? '' : 's'}` }),
        num(sum('flash')), num(sum('sent')), num(sum('tried'))))
      : h('p', { class: 'muted', text: 'Nothing logged on this day yet.' }));
}
