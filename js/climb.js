// climb.js — the Climb screen: the routes on the walls, day sheet, colour palette, logging,
// placing and moving pins, wall resets and the day summary.

import * as store from './store.js';
import { createMap, pinIcon, flashIcon } from './map.js';
import { snapToWall, wallExtent, wallLength, distanceAlong, pointAlong, spread } from './geometry.js';
import { NO_GRADE, gradeCounts, localIso, addDays, parseIso, isTop, routesOn, routeKey, RESULTS } from './stats.js';
import { $, h, toast, attempt, namedSwatch, countSwatch, gradeLabel, lineIcon } from './dom.js';

const TOUCH = 22;        // screen pixels: how far from a pin or wall a tap still counts
const GAP = 0.5;         // grid units: routes are shown at least this far apart along their wall
const ROUTE_VIEW = 8;    // grid units across when zooming in on a tapped route
const PLACE_VIEW = 11;   // and on a new pin, with more of the wall around it
const RESULT_WORD = { flash: 'flashed', sent: 'sent', tried: 'tried' };
const RESULT_LABEL = { flash: 'Flash', sent: 'Sent', tried: 'Tried' };

let day = localIso();
let followToday = true;  // keeps showing "today" when the app is reopened on a later day
let openWall = null;     // id of the wall zoomed into, with its route list
let placing = null;      // { wallId, x, y, gradeId, holdId } while a new pin is placed
let focus = null;        // { key | null, drag, undo, removing } after tapping a pin, or a number (key null)
let back = null;         // the view before that, to return to
let sheetWanted = false; // false once the code closes the sheet itself
let map = null;
let drawnAim = null;     // where the highlighted pin is drawn (spread from its neighbours)
let shown = [];          // the routes on the walls on the shown day

export function init() {
  map = createMap($('climb-map'), {
    onTap: handleTap, grab: grabPin, drag: dragPin, drop: dropPin,
    view: (whole) => { $('map-fit').hidden = whole || Boolean(placing || focus?.key); }   // nothing to zoom out to
  });

  $('day-prev').onclick = () => setDay(addDays(day, -1));
  $('day-next').onclick = () => setDay(addDays(day, 1));
  $('day-btn').onclick = openDay;
  $('map-fit').onclick = () => { openWall = null; focus = back = null; render(); map.fit(); };

  const dialog = $('sheet');
  // Closed by the system (Escape, or Back on a modal sheet), not by the code.
  dialog.addEventListener('close', () => { if (!dialog.open && sheetWanted) leaveSheet(); });
  // A tap on the backdrop closes it; a docked sheet has none, the map above it stays in use.
  dialog.addEventListener('click', (e) => { if (e.target === dialog && !dialog.classList.contains('docked')) leaveSheet(); });
}

function closeSheet() {
  sheetWanted = false;
  if ($('sheet').open) $('sheet').close();
}

/** Closes whatever is open, forgets the selection and returns to the view it was opened from. */
function leaveSheet() {
  const view = back;
  placing = focus = back = null;
  closeSheet();
  render();
  if (view) map.setView(view);
}

/** Whether Android Back has something to leave on this screen. */
export function canGoBack() {
  return Boolean(placing || focus || openWall || $('sheet').open);
}

/** Leaves the sheet or the selected pin first, then the open wall. */
export function goBack() {
  if (focus?.removing) { showRoute(); return; }
  if (placing || focus || $('sheet').open) leaveSheet();
  else { openWall = null; render(); map.fit(); }
}

/** Called when another tab is shown: a docked sheet is not modal, so it has to be closed. */
export function leave() {
  if (placing || focus || $('sheet').open) leaveSheet();
}

/** Called when the app becomes visible again: roll over to the new day if we were on today. */
export function refreshToday() {
  const today = localIso();
  if (!followToday || day === today) return;
  if (placing || focus) leaveSheet();
  day = today;
  render();
}

let gymPick = null;   // the gym chosen for a day at several gyms, as { day, id, current: the gym loaded then }

/** The gym on the map: the chosen one while that choice still applies, else the day's default. */
function shownGym() {
  const gyms = store.gymsOn(day);
  const valid = gymPick?.day === day && gymPick.current === store.gym.id && gyms.includes(gymPick.id);
  return valid ? gymPick.id : gyms[0];
}

/** Which gym to show, on a day at more than one. */
function renderGymTabs() {
  const gyms = store.gymsOn(day);
  const now = shownGym();
  const focused = $('day-gyms').contains(document.activeElement);
  $('day-gyms').replaceChildren(...(gyms.length < 2 ? [] : gyms).map((id) => h('button', {
    type: 'button', class: id === now ? 'seg active' : 'seg', 'aria-pressed': String(id === now), title: store.gymName(id), text: store.gymName(id),
    onclick: () => {
      if (focus) leaveSheet();
      gymPick = { day, id, current: store.gym.id };
      openWall = null;
      render();
    }
  })));
  if (focused) $('day-gyms').querySelector('.active')?.focus({ preventScroll: true });
}

function setDay(iso) {
  if (focus) leaveSheet();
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

const holdColor = (id) => store.hold(id)?.color || null;
const holdColor2 = (id) => store.hold(id)?.color2 || null;
const holdsText = (id) => (store.hold(id) ? `${store.hold(id).name} holds` : null);   // null: logged before they were required
const routeName = (s) => [holdsText(s.holdId), gradeLabel(store.gradeOf(s) || NO_GRADE)].filter(Boolean).join(' · ');
/** How a boulder's pin looks: a colour grade is the ring's colour, a number or Font grade stands on the pin. */
const look = (s) => {
  const g = store.gradeOf(s) || NO_GRADE;
  return { ring: g.number ? 'var(--text)' : g.color, number: g.number ? g.name : null, fill: holdColor(s.holdId), fill2: holdColor2(s.holdId) };
};
const icon = (s, result) => pinIcon({ ...look(s), result });

// --- Rendering ---

/**
 * Where each route is drawn: on its wall's current shape (a layout revision can reshape it), and
 * side by side with its neighbours. `aimed` overrides where one route is, or adds a new pin (no key).
 * Drawing never changes the saved x/y. Returns a Map key → [x, y].
 */
function spots(routes, walls, aimed) {
  const out = new Map();
  for (const w of walls) {
    // A dragged route keeps its place in the list, so selecting it never swaps it with a neighbour.
    const here = routes.map((r) => (r.key === aimed?.key ? { key: r.key, ...aimed } : { key: r.key, ...r.last }))
      .filter((r) => r.wallId === w.id);
    if (aimed && !aimed.key && aimed.wallId === w.id) here.push({ ...aimed, key: 'aim' });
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

  const walls = store.wallsOn(day, shownGym());
  const hasWalls = walls.length > 0 || store.activeWalls().length > 0;
  $('climb-empty').hidden = hasWalls;
  $('climb-main').hidden = !hasWalls;
  if (!hasWalls) return;

  const wallIds = new Set(walls.map((w) => w.id));
  shown = routesOn(store.sends, day, today).filter((r) => wallIds.has(r.last.wallId));
  if (openWall && !wallIds.has(openWall)) openWall = null;

  renderGymTabs();
  renderPalette();
  renderWallPanel();
  // An open wall or a pin being placed gets the room of the palette.
  $('palette').hidden = Boolean(openWall || placing || focus?.key);
  $('day-gyms').hidden = $('palette').hidden || !$('day-gyms').childElementCount;
  renderMap(walls);
}

function renderMap(walls = store.wallsOn(day, shownGym())) {
  // Once something is logged on the shown day, the routes of other days step back.
  const started = shown.some((r) => r.onDay);
  const selected = focus?.key && shown.find((r) => r.key === focus.key);
  const aimKey = placing ? 'aim' : selected?.key;
  const aimed = placing ? { wallId: placing.wallId, x: placing.x, y: placing.y }
    : focus?.drag ? { key: focus.key, ...focus.drag } : null;
  const at = spots(shown, walls, aimed);
  drawnAim = at.get(aimKey) || null;

  // Walls of an older layout can reach past the current grid.
  const plan = store.gymPlan(shownGym());
  const ext = wallExtent([...walls, { points: plan.outline || [] }]);
  const used = new Set(store.sends.filter((s) => s.date <= day).map((s) => s.wallId));
  const occupied = new Set(shown.map((r) => r.last.wallId));
  const latest = [...shown].sort((a, b) => b.last.date.localeCompare(a.last.date))[0];

  map.render({
    cols: Math.max(plan.cols, ext.cols),
    rows: Math.max(plan.rows, ext.rows),
    gymName: plan.name,
    outline: plan.outline,
    zones: plan.zones,
    walls,
    openWall,
    newWalls: new Set(walls.filter((w) => used.has(w.id) && !occupied.has(w.id)).map((w) => w.id)),
    home: latest ? [latest.last.x, latest.last.y] : null,
    pins: shown.filter((r) => at.has(r.key) && r.key !== aimKey).map((r) => {
      const [x, y] = at.get(r.key);
      return {
        x, y, item: r.key, result: r.best, faded: started && !r.onDay, small: r.best !== 'tried' && !r.onDay,
        ...look(r.last)
      };
    }),
    aim: drawnAim
      ? { x: drawnAim[0], y: drawnAim[1], ...look(placing || selected.last), result: placing ? 'sent' : selected.best }
      : null,
    label: `Gym map with ${shown.length} routes`
  });
}

/** Tops per colour on the shown day. Only counts: nothing here can be selected. */
function renderPalette() {
  const gym = shownGym();
  const grades = store.gradeList(gym);
  const numbers = store.usesNumbers(gym);
  const counts = new Map(gradeCounts(store.sendsOn(day).filter((s) => store.gymOf(s) === gym), [...grades, NO_GRADE])
    .map((r) => [r.grade.id, r.flash + r.sent]));
  const list = counts.get(null) ? [...grades, NO_GRADE] : grades;
  $('palette').setAttribute('aria-label', numbers ? 'Tops per grade' : 'Tops per colour');
  $('palette').replaceChildren(...list.map((g) => countSwatch(g, counts.get(g.id) || 0, numbers)));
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
  const w = openWall && !placing && !focus?.key ? store.wall(openWall) : null;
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

function onAim(p, radius = TOUCH) {
  return Boolean(drawnAim) && Math.hypot(p[0] - drawnAim[0], p[1] - drawnAim[1]) * map.pixels() < radius;
}

function handleTap(p, badgeWall) {
  if (placing) { movePin(p); return; }
  // With a route's sheet open, a tap anywhere but on its pin goes back.
  if (focus?.key) {
    if (!onAim(p)) leaveSheet();
    return;
  }
  const hits = map.hits(p, TOUCH);
  if (!focus && badgeWall && !(hits[0] && hits[0].px < 10)) {
    openWall = badgeWall;
    render();
    map.focus(store.wall(badgeWall).points);
    return;
  }
  const near = snapToWall(p, store.wallsOn(day, shownGym()), TOUCH / map.pixels());
  if (hits.length) {
    const { items } = hits[0];
    if (items.length === 1) openRoute(items[0]);
    else openNumber(items, near);
    return;
  }
  if (focus) { leaveSheet(); return; }
  if (!near) { toast('Tap closer to a wall.'); return; }
  startNew(near);
}

/** Zooms in until the number splits, for a second tap. Routes no zoom can split are listed. */
function openNumber(keys, spot) {
  back ??= map.getView();
  focus ??= { key: null };
  render();
  if (!map.split(keys[0])) openHere(keys, spot);
}

// --- Sheet ---

function sheet(kicker, title, ...body) {
  const dialog = $('sheet');
  const docked = Boolean(placing || focus?.key);   // not modal: the map above stays in use
  if (dialog.open && dialog.classList.contains('docked') !== docked) closeSheet();
  $('sheet-body').replaceChildren(
    h('div', { class: 'row-between' },
      h('h2', { id: 'sheet-title', tabindex: '-1', autofocus: true }, h('span', { class: 'sheet-kicker', text: kicker }), title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', text: '✕', onclick: leaveSheet })),
    ...body.filter(Boolean));
  dialog.classList.toggle('docked', docked);
  sheetWanted = true;
  if (!dialog.open) {
    if (docked) dialog.show();
    else dialog.showModal();
  }
}

/** Zooms in on the highlighted pin, centred in the map above the docked sheet. */
function aimAt(point, width) {
  map.aim(point, $('sheet').getBoundingClientRect().top, width);
}

/** The outcome buttons, each previewing the pin it gives the route. */
function results(send, choices, onPick, disabled = false) {
  return h('div', { class: 'results compact', style: `grid-template-columns:repeat(${choices.length},1fr)` },
    ...choices.map(([result, label]) => h('button', { type: 'button', class: 'result', 'data-result': result, disabled, onclick: () => onPick(result) },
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
  leaveSheet();
  if (ok) undoToast(`${routeName(r.last)} ${RESULT_WORD[result]}`, undo);
}

/** Routes too close to tell apart by tapping, plus a way to add one next to them. */
function openHere(keys, spot) {
  const list = shown.filter((r) => keys.includes(r.key));
  if (!list.length) return;
  sheet(store.wall(list[0].last.wallId)?.name || 'Wall', `${list.length} route${list.length === 1 ? '' : 's'} here`,
    h('div', { class: 'scroll' }, ...list.map((r) => routeRow(r, () => openRoute(r.key)))),
    spot && h('button', { type: 'button', class: 'btn primary', text: '+ New route here', onclick: () => startNew(spot) }));
}

function openRoute(key) {
  const r = shown.find((x) => x.key === key);
  if (!r) return;
  back ??= map.getView();
  focus = { key };
  $('toast').hidden = true;   // it would lie over the sheet's buttons
  routeSheet();
  render();
  aimAt(drawnAim, ROUTE_VIEW);
}

function routeSheet() {
  const { key, undo } = focus;
  focus.removing = false;
  const r = shown.find((x) => x.key === key);
  const choices = [['sent', r.best === 'tried' ? 'Sent it' : 'Sent again']];
  if (!r.logs.some((s) => s.date === day)) choices.push(['tried', 'Tried']);
  sheet(store.wall(r.last.wallId)?.name || 'Wall', routeName(r.last),
    undo
      ? h('div', { class: 'row-between' }, h('span', { class: 'muted', text: 'Pin moved' }),
        h('button', { type: 'button', class: 'link-btn', id: 'move-undo', text: 'Undo', onclick: undoMove }))
      : null,
    h('div', { class: 'scroll history' }, ...[...r.logs].reverse().map((s) => h('div', { class: 'log-row' },
      h('span', { text: dayLabel(s.date) }),
      h('b', { text: { flash: 'Flashed', sent: 'Sent', tried: 'Tried' }[s.result] })))),
    results(r.last, choices, (result) => logDay(r, result)),
    h('div', { class: 'row row-even' },
      h('button', { type: 'button', class: 'btn ghost sm', id: 'route-edit', text: 'Edit', onclick: () => { openEdit(key); aimAt(drawnAim, ROUTE_VIEW); } }),   // a taller sheet
      h('button', { type: 'button', class: 'btn ghost sm', id: 'route-remove', text: 'Remove', onclick: () => { removeSheet(r); aimAt(drawnAim, ROUTE_VIEW); } })));
}

/** Back to the route sheet from its Remove step. */
function showRoute() {
  routeSheet();
  aimAt(drawnAim, ROUTE_VIEW);
}

const ICONS = {
  offWall: 'M4 4v16M20 4v16M8 8h8M12 8v9M8.5 13.5 12 17l3.5-3.5',
  bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5'
};

/** Asks why: a boulder off the wall keeps its history, one logged by mistake is deleted with it. */
function removeSheet(r) {
  focus.removing = true;
  const n = store.sends.filter((s) => routeKey(s) === r.key).length;
  const reason = (id, icon, title, effect, onclick) => h('button', { type: 'button', class: 'reason', id, onclick },
    lineIcon(ICONS[icon]), h('span', {}, h('b', { text: title }), h('small', { text: effect })));
  sheet(routeName(r.last), 'Remove this boulder?',
    h('div', { class: 'reasons' },
      day === localIso() ? reason('route-gone', 'offWall', "It's off the wall", 'Leaves the map. Your climbs still count.', () => markGone(r)) : null,
      reason('route-delete', 'bin', 'I logged it by mistake', n === 1 ? 'Deletes it and its entry.' : `Deletes it and its ${n} entries.`, () => deleteRoute(r))),
    h('button', { type: 'button', class: 'btn ghost', id: 'route-keep', text: 'Keep it', onclick: showRoute }));
}

function deleteRoute(r) {
  let undo = null;
  const ok = attempt(() => { undo = store.removeRoute(r.key); });
  leaveSheet();
  if (ok) undoToast('Route deleted', undo);
}

function markGone(r) {
  let undo = null;
  const ok = attempt(() => { undo = store.updateRoutes([r.key], { goneOn: day }); });
  leaveSheet();
  if (ok) undoToast('Route taken off the wall', undo);
}

const difficultyLabel = () => h('span', { class: 'sheet-label' }, 'Difficulty ', h('span', { class: 'muted', text: 'optional' }));

/** Corrections: the route's colours, each day's outcome, or deleting an entry. */
function openEdit(key) {
  const logs = store.sends.filter((s) => routeKey(s) === key).sort((a, b) => a.date.localeCompare(b.date));
  if (!logs.length) { leaveSheet(); return; }
  const last = logs.at(-1);
  const change = (fn) => {
    if (!attempt(fn)) { leaveSheet(); return; }   // leaves the error toast in view
    render();
    if (shown.some((r) => r.key === key)) openEdit(key);
    else leaveSheet();
  };
  const remove = (undo, message) => {
    leaveSheet();
    undoToast(message, undo);
  };
  sheet('Edit route', routeName(last),
    h('span', { class: 'sheet-label', text: 'Holds' }),
    h('div', { class: 'swatch-grid', role: 'radiogroup', 'aria-label': 'Hold colour' }, ...store.colours('holds').map((c) =>
      namedSwatch(c, c.id === last.holdId, () => change(() => store.updateRoutes([key], { holdId: c.id }))))),
    difficultyLabel(),
    h('div', { class: 'swatch-grid', role: 'radiogroup', 'aria-label': 'Difficulty' }, ...store.gradeList(store.gymOf(last)).map((g) =>
      namedSwatch(g, g.id === last.gradeId, () => change(() => store.updateRoutes([key], { gradeId: g.id === last.gradeId ? null : g.id }))))),
    h('div', { class: 'scroll' }, ...[...logs].reverse().map((s) => h('div', { class: 'log-row' },
      h('span', { text: dayLabel(s.date) }),
      h('div', { class: 'row' },
        h('div', { class: 'segmented' }, ...RESULTS.filter((x) => x !== 'flash' || s === logs[0]).map((x) =>
          h('button', { type: 'button', class: x === s.result ? 'seg active' : 'seg', text: RESULT_LABEL[x], onclick: () => change(() => store.updateSend(s.id, { result: x })) }))),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Delete the entry of ${dayLabel(s.date)}`, text: '🗑︎', onclick: () => {
          let removed = null;
          if (!attempt(() => { removed = store.removeSend(s.id); })) return;
          remove(() => store.restoreSend(removed.send, removed.index), 'Entry deleted');
        } }))))));
}

// --- Placing and moving a pin ---

function placeSheet() {
  const wall = store.wall(placing.wallId);
  const pick = (patch) => { Object.assign(placing, patch); placeSheet(); renderMap(); };
  const pickGrade = (g) => pick({ gradeId: placing.gradeId === g.id ? null : g.id });
  const grades = store.gradeList(store.gymOf(placing));
  const ranked = Boolean(grades[0]?.number);   // numbers and Font grades: small circles, to fit many; colours have names below
  const tip = h('p', { class: 'muted', text: placing.holdId ? 'Drag the pin, or tap the wall, to place it exactly.' : 'Pick the hold colour. Drag the pin to move it.' });
  const kicker = `New route${wall?.code ? ` · ${wall.code}` : ''}`;
  sheet(kicker, wall?.name || 'Wall', tip,
    h('span', { class: 'sheet-label', text: 'Holds' }),
    h('div', { class: 'swatch-grid', role: 'radiogroup', 'aria-label': 'Hold colour' }, ...store.colours('holds').map((c) =>
      namedSwatch(c, c.id === placing.holdId, () => pick({ holdId: c.id })))),
    difficultyLabel(),
    h('div', { class: ranked ? 'dots nums' : 'swatch-grid', role: 'radiogroup', 'aria-label': 'Difficulty' }, ...grades.map((g) => (ranked
      ? h('button', {
        type: 'button', class: g.name.length > 2 ? 'dot-btn long' : 'dot-btn', role: 'radio', 'aria-label': gradeLabel(g),
        'aria-checked': String(g.id === placing.gradeId), text: g.name, onclick: () => pickGrade(g)
      })
      : namedSwatch(g, g.id === placing.gradeId, () => pickGrade(g))))),
    results(placing, [['flash', 'Flash'], ['sent', 'Sent'], ['tried', 'Tried']], saveNew, !placing.holdId));
}

function startPlacing(next) {
  back ??= map.getView();
  focus = null;
  placing = next;
  $('toast').hidden = true;   // it would lie over the sheet's swatches
  placeSheet();
  render();
  aimAt(drawnAim || [placing.x, placing.y], PLACE_VIEW);
}

function startNew(spot) {
  if (!store.colours('holds').length) { toast('Add a hold colour in Setup first.'); return; }
  startPlacing({ wallId: spot.wallId, x: spot.x, y: spot.y, gradeId: null, holdId: null });
}

function grabPin(p) {
  return Boolean(placing || focus?.key) && onAim(p, 32);
}

/** The wall spot a pin dragged or tapped to `p` goes to. */
const wallSpot = (p) => snapToWall(p, store.wallsOn(day, shownGym()), 60 / map.pixels());

function movePin(p) {
  const spot = wallSpot(p);
  if (!spot) return;
  const wallChanged = spot.wallId !== placing.wallId;
  Object.assign(placing, { wallId: spot.wallId, x: spot.x, y: spot.y });
  if (wallChanged) placeSheet();
  renderMap();
}

function dragPin(p) {
  if (placing) { movePin(p); return; }
  const spot = focus?.key && wallSpot(p);
  if (!spot) return;
  focus.drag = { wallId: spot.wallId, x: spot.x, y: spot.y };
  renderMap();
}

/** Saves where the selected pin was dragged to; an interrupted drag puts it back. */
function dropPin(cancelled) {
  if (!focus?.drag) return;
  const { key, drag } = focus;
  focus.drag = null;
  let undo = null;
  if (!cancelled && attempt(() => { undo = store.updateRoutes([key], drag); })) focus.undo = undo;
  render();
  if (undo) routeSheet();
}

function undoMove() {
  if (!attempt(focus.undo)) return;
  focus.undo = null;
  render();
  routeSheet();
  aimAt(drawnAim, ROUTE_VIEW);
}

function saveNew(result) {
  const { wallId, x, y, gradeId, holdId } = placing;
  let send = null;
  if (!attempt(() => { send = store.addSend({ date: day, gradeId, holdId, wallId, x, y, result }); })) return;
  leaveSheet();
  undoToast(`${routeName(send)} · ${RESULT_WORD[result]}`,
    () => store.removeSend(send.id));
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
        leaveSheet();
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
  if (focus) leaveSheet();
  const today = localIso();
  const go = (iso) => { setDay(iso); openDay(); };
  // Grades of different gyms are never added up: a day at two gyms has a block for each.
  const logged = store.sendsOn(day);
  const blocks = store.gyms().map((g) => ({
    name: g.name, rows: gradeCounts(logged.filter((s) => store.gymOf(s) === g.id), [...store.allGrades(g.id), NO_GRADE])
  })).filter((b) => b.rows.length);
  const rows = blocks.flatMap((b) => b.rows);
  const num = (n) => h('span', { class: n ? 'n' : 'n zero', text: String(n) });
  const sum = (key) => rows.reduce((a, r) => a + r[key], 0);
  const head = h('div', { class: 'sum-row head' }, h('span'), h('span'),
    h('span', { class: 'n', title: 'Flash' }, flashIcon()),
    h('span', { class: 'n', title: 'Sent' }, h('i', { class: 'sym sym-sent' })),
    h('span', { class: 'n', title: 'Tried' }, h('i', { class: 'sym sym-tried' })));
  const tops = sum('flash') + sum('sent');
  sheet('Day summary', dayLabel(day),
    h('div', { class: 'day-pick' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous day', text: '‹', onclick: () => go(addDays(day, -1)) }),
      h('input', { type: 'date', class: 'field', id: 'day-input', 'aria-label': 'Choose day', value: day, max: today, onchange: (e) => { if (e.target.value) go(e.target.value); } }),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next day', text: '›', disabled: day >= today, onclick: () => go(addDays(day, 1)) })),
    rows.length
      ? h('div', { class: 'summary' }, head, ...blocks.flatMap((b) => [
        blocks.length > 1 ? h('p', { class: 'sheet-label', text: b.name }) : null,
        ...b.rows.map((r) => h('div', { class: 'sum-row' },
        r.grade.number ? h('span') : h('span', { class: 'dot', style: `background:${r.grade.color}` }),
        h('span', { class: 'name', text: gradeLabel(r.grade) }),
        num(r.flash), num(r.sent), num(r.tried)))]),
      h('div', { class: 'sum-row total' }, h('span'), h('span', { text: `${tops} top${tops === 1 ? '' : 's'}` }),
        num(sum('flash')), num(sum('sent')), num(sum('tried'))))
      : h('p', { class: 'muted', text: 'Nothing logged on this day yet.' }));
}
