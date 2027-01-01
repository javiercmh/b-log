// store.js — persistence for the gym layout, grades, sends and settings (incl. hold colours).
// Talks to bridge.js; never touches the DOM. Every mutation builds the next state, writes it,
// and only then publishes it, so a failed write leaves both the file and memory unchanged.

import * as bridge from './bridge.js';
import { RESULTS, localIso, routeKey, gradeKind } from './stats.js';
import { BUILT_IN_GYMS } from './gyms.js';

export const FILES = {
  gym: 'data/gym.json',
  sends: 'data/sends.json',
  settings: 'data/settings.json'
};

export const DEFAULT_GYM = {
  version: 1,
  cols: 12,
  rows: 16,
  walls: [],
  grades: [
    { id: 'g_yellow', name: 'Yellow', color: '#facc15' },
    { id: 'g_green', name: 'Green', color: '#22c55e' },
    { id: 'g_blue', name: 'Blue', color: '#3b82f6' },
    { id: 'g_red', name: 'Red', color: '#ef4444' },
    { id: 'g_black', name: 'Black', color: '#1f2937' }
  ]
};

/**
 * Common hold colours; the user can edit the list in Setup. Hold colours are an input method,
 * the same at every gym, so they live in settings.json, never in a gym file.
 */
function defaultHolds() {
  return [
    ['red', 'Red', '#dc2626'], ['orange', 'Orange', '#f97316'], ['yellow', 'Yellow', '#facc15'],
    ['green', 'Green', '#15803d'], ['turquoise', 'Cyan', '#22d3ee'], ['blue', 'Blue', '#2563eb'],
    ['purple', 'Purple', '#9333ea'], ['pink', 'Pink', '#ec4899'], ['black', 'Black', '#111111'],
    ['white', 'White', '#f8fafc'], ['grey', 'Grey', '#9ca3af'], ['brown', 'Brown', '#92400e']
  ].map(([id, name, color]) => ({ id: `h_${id}`, name, color }));
}

// Default green and turquoise (now Cyan) up to 0.18.0, too alike to tell apart. Saved lists still hold them.
const OLD_HOLD_COLOURS = { '#16a34a': '#15803d', '#14b8a6': '#22d3ee' };

/** Brings untouched default holds, and two-colour copies of them, to the current colours and name. Ids and own names stay. */
function refreshHolds(holds) {
  const swap = (hex) => OLD_HOLD_COLOURS[hex.toLowerCase()] || hex;
  return holds.map((c) => {
    if (!c.color2 && c.id !== 'h_green' && c.id !== 'h_turquoise') return c;
    const next = { ...c, color: swap(c.color) };
    if (next.color !== c.color) next.name = c.name.replace(/^Turquoise(?=$|\/)/, 'Cyan');
    if (c.color2) {
      next.color2 = swap(c.color2);
      if (next.color2 !== c.color2) next.name = next.name.replace(/\/turquoise$/, '/cyan');
    }
    return next;
  });
}

export const THEMES = ['system', 'light', 'dark'];
export const DEFAULT_SETTINGS = { version: 1, theme: 'system', holds: defaultHolds(), pullToCheckUpdates: true };

export const MIN_GRID = 4;
export const MAX_GRID = 100;

export let gym = structuredClone(DEFAULT_GYM);
export let sends = [];
export let settings = structuredClone(DEFAULT_SETTINGS);

/** Files that exist but could not be read or parsed. They are never overwritten. */
export const corrupt = new Set();

// --- Loading & validation ---

/**
 * The host returns "" for a missing file and for a failed read alike. A file that is listed with
 * content was not read; inside App² an empty listing is a failed read too (the app itself is there).
 */
function unreadable(path) {
  const files = bridge.listFiles();
  if (!files.length) return Boolean(window.AndroidStorage);
  return files.some((f) => f.name === path && f.size > 0);
}

function readJson(path) {
  const raw = bridge.readFile(path);
  if (!raw && unreadable(path)) return { error: true };
  if (!raw || !raw.trim()) return { missing: true };
  try {
    return { value: JSON.parse(raw) };
  } catch (err) {
    console.error(`[store] ${path} is not valid JSON:`, err);
    return { error: true };
  }
}

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const isColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const isPoint = (p) => Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1]);
const ZONE_KINDS = new Set(['mat', 'walkway', 'area', 'floor']);
const colourOk = (c) => c && typeof c.id === 'string' && typeof c.name === 'string' && isColor(c.color)
  && (c.color2 === undefined || isColor(c.color2));
const gradeOk = (g) => colourOk(g) && (g.number === undefined || (Number.isInteger(g.number) && g.number >= 1))
  && (g.font === undefined || (g.font === true && g.number >= 1));
const colourListOk = (list) => Array.isArray(list) && list.every(colourOk);

function validZone(z) {
  return z && typeof z === 'object' && ZONE_KINDS.has(z.kind)
    && Array.isArray(z.points) && z.points.length >= 3 && z.points.every(isPoint)
    && (z.label === undefined || z.label === null || typeof z.label === 'string')
    && (z.labelPos === undefined || z.labelPos === null || isPoint(z.labelPos))
    && (z.rotate === undefined || z.rotate === null || isNum(z.rotate))
    && (z.color === undefined || z.color === null || isColor(z.color));
}

/** The floor plan kept of an earlier gym. */
const planValid = (p) => p && typeof p === 'object' && Number.isInteger(p.cols) && Number.isInteger(p.rows)
  && (p.outline === null || (Array.isArray(p.outline) && p.outline.every(isPoint)))
  && (p.zones === null || (Array.isArray(p.zones) && p.zones.every(validZone)));

export function validGym(g) {
  if (!g || typeof g !== 'object') return false;
  if (!Number.isInteger(g.cols) || !Number.isInteger(g.rows)) return false;
  if (!Array.isArray(g.walls) || !Array.isArray(g.grades)) return false;
  const wallsOk = g.walls.every((w) => typeof w.id === 'string' && typeof w.name === 'string'
    && Array.isArray(w.points) && w.points.length >= 1 && w.points.every(isPoint)
    && (w.code === undefined || w.code === null || typeof w.code === 'string')
    && (w.color === undefined || w.color === null || isColor(w.color))
    && (w.gymId === undefined || typeof w.gymId === 'string')
    && (w.labelPos === undefined || w.labelPos === null || isPoint(w.labelPos)));
  // `holds` only appears in gym files written before hold colours moved to settings.json.
  const holdsOk = g.holds === undefined || colourListOk(g.holds);
  const outlineOk = g.outline === undefined || g.outline === null || (Array.isArray(g.outline)
    && g.outline.every(isPoint));
  const zonesOk = g.zones === undefined || g.zones === null || (Array.isArray(g.zones) && g.zones.every(validZone));
  const nameOk = g.name === undefined || g.name === null || typeof g.name === 'string';
  const sourceOk = g.source === undefined || g.source === null || validSource(g.source);
  const styleOk = g.gradeStyle === undefined || (['number', 'font'].includes(g.gradeStyle) && g.grades.some((x) => x && gradeKind(x) === g.gradeStyle));
  const idOk = g.id === undefined || typeof g.id === 'string';
  const pastOk = g.pastGyms === undefined || (Array.isArray(g.pastGyms) && g.pastGyms.every((p) => p && typeof p === 'object'
    && typeof p.id === 'string' && (p.name === null || typeof p.name === 'string')
    && Array.isArray(p.grades) && p.grades.every(gradeOk)
    && (p.plan === undefined || planValid(p.plan))));
  return idOk && pastOk && wallsOk && styleOk && g.grades.every(gradeOk) && holdsOk && outlineOk && zonesOk && nameOk && sourceOk;
}

/** Which built-in gym (and which revision of it) the current layout was loaded from. */
function validSource(s) {
  return s && typeof s === 'object' && typeof s.id === 'string' && s.id.length > 0 && s.id.length <= 40
    && Number.isInteger(s.revision) && s.revision >= 1;
}

export function validSend(s) {
  return s && typeof s.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date)
    && (s.gradeId === null || typeof s.gradeId === 'string') && typeof s.wallId === 'string'
    && isNum(s.x) && isNum(s.y) && RESULTS.includes(s.result)
    && (s.holdId === undefined || s.holdId === null || typeof s.holdId === 'string')
    && (s.routeId === undefined || typeof s.routeId === 'string')
    && (s.goneOn === undefined || /^\d{4}-\d{2}-\d{2}$/.test(s.goneOn));
}

export function load() {
  corrupt.clear();
  unsavedWalls = new Set();

  const g = readJson(FILES.gym);
  let legacyHolds = null;
  if (g.missing) gym = structuredClone(DEFAULT_GYM);
  else if (g.value && validGym(g.value)) {
    const { holds, ...rest } = g.value;
    gym = rest;
    legacyHolds = holds || null;
  } else corrupt.add(FILES.gym);

  const s = readJson(FILES.sends);
  if (s.missing) sends = [];
  else if (Array.isArray(s.value) && s.value.every(validSend)) sends = s.value;
  else corrupt.add(FILES.sends);

  if (g.value && !corrupt.has(FILES.gym)) {
    const saved = new Set(gym.walls.map((w) => w.id));
    gym = completeWalls(assignGyms(gym));
    unsavedWalls = new Set(gym.walls.map((w) => w.id).filter((id) => !saved.has(id)));
  }

  const st = readJson(FILES.settings);
  let savedHolds = false;
  if (st.missing) settings = structuredClone(DEFAULT_SETTINGS);
  else if (st.value && typeof st.value === 'object' && (st.value.holds === undefined || colourListOk(st.value.holds))) {
    settings = { ...structuredClone(DEFAULT_SETTINGS), ...st.value };
    savedHolds = st.value.holds !== undefined;
  } else corrupt.add(FILES.settings);
  if (!THEMES.includes(settings.theme)) settings = { ...settings, theme: 'system' };
  if (typeof settings.pullToCheckUpdates !== 'boolean') settings = { ...settings, pullToCheckUpdates: true };
  if (settings.untracked !== undefined && !(Array.isArray(settings.untracked) && settings.untracked.every((x) => typeof x === 'string'))) {
    settings = { ...settings, untracked: [] };
  }

  // Before v0.8 hold colours lived in gym.json. Move them to settings.json once (settings first,
  // so a failed write never loses them), keeping their ids so logged boulders still match.
  if (legacyHolds && !savedHolds) {
    settings = { ...settings, holds: legacyHolds };
    let moved = false;
    try {
      write(FILES.settings, settings);
      moved = true;
      write(FILES.gym, gym);
    } catch (err) {
      console.error('[store] could not move hold colours to settings.json:', err);
      // Until settings.json can take them, keep them in gym.json so later gym writes don't drop them.
      if (!moved) gym = { ...gym, holds: legacyHolds };
    }
  }
  settings = { ...settings, holds: refreshHolds(settings.holds) };   // saved with the next settings change
}

function write(path, value) {
  if (corrupt.has(path)) {
    throw new Error(`${path} could not be read, so B-log will not overwrite it. Reopen B-log, or fix the file in the App² editor.`);
  }
  if (!bridge.writeFile(path, JSON.stringify(value, null, 2))) {
    throw new Error('Could not save. Your previous data is unchanged.');
  }
}

// Walls that load brought back (`completeWalls`) and gym.json does not have yet.
let unsavedWalls = new Set();

function commitGym(next) { write(FILES.gym, next); gym = next; unsavedWalls = new Set(); }
function commitSettings(next) { write(FILES.settings, next); settings = next; }
function commitSends(next) {
  // A boulder must never point to a wall that is only in memory: a later layout may not bring it back.
  if (next.some((s) => unsavedWalls.has(s.wallId))) commitGym(gym);
  write(FILES.sends, next);
  sends = next;
}

export function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// --- Lookups ---

export function hold(id) { return (id && settings.holds.find((h) => h.id === id)) || null; }
export function wall(id) { return gym.walls.find((w) => w.id === id) || null; }
export function sendsOn(date) { return sends.filter((s) => s.date === date); }

// --- Gyms: the current one and those climbed at before ---
// Difficulties only mean something within one gym. A boulder belongs to the gym of its wall: a wall of an
// earlier gym carries that gym's `gymId`, a wall without one is the current gym's. `gym.pastGyms` keeps
// each earlier gym's name and grades, so its history still reads as it did there.

const currentId = () => gym.id || 'gym';
export const gymOfWall = (wallId) => wall(wallId)?.gymId || currentId();
export const gymOf = (send) => gymOfWall(send.wallId);
const gymById = (id) => (id === currentId() ? null : gym.pastGyms?.find((p) => p.id === id)) || gym;

/** The gyms with a history: the current one (always, once loaded), then the others, last climbed at first. */
export function gyms() {
  const stats = new Map();
  for (const s of sends) {
    const id = gymOf(s);
    const e = stats.get(id) || { count: 0, last: '' };
    stats.set(id, { count: e.count + 1, last: s.date > e.last ? s.date : e.last });
  }
  const entry = (g, id, current) => ({ id, name: g.name || 'Unnamed gym', current, count: 0, last: '', ...stats.get(id) });
  return [
    ...(hasGym() || stats.has(currentId()) ? [entry(gym, currentId(), true)] : []),
    ...(gym.pastGyms || []).filter((p) => stats.has(p.id)).map((p) => entry(p, p.id, false))
      .sort((a, b) => b.last.localeCompare(a.last))
  ];
}

/**
 * The gyms a day can be shown with, the default first: on a past day those climbed at, latest first (without
 * boulders the one loaded then); today the current gym, then any other climbed at.
 */
export function gymsOn(date) {
  const climbed = [...new Set(sendsOn(date).map(gymOf).reverse())];
  if (date >= localIso()) return [...new Set([currentId(), ...climbed])];
  if (climbed.length) return climbed;
  // Walls of a gym gone back to also stood while another was loaded, so the latest arrival counts.
  const [stood] = gym.walls.filter((w) => stoodOn(w, date)).sort((a, b) => (b.addedOn || '').localeCompare(a.addedOn || ''));
  return [stood ? gymOfWall(stood.id) : currentId()];
}

/** A gym's name, as its owner calls it. */
export const gymName = (id) => gymById(id).name || 'Unnamed gym';

const planOf = ({ cols, rows, outline, zones }) => ({ cols, rows, outline: outline || null, zones: zones || null });

/**
 * A gym's floor plan as { name, cols, rows, outline, zones }. An earlier gym without a kept plan (left before
 * 0.17.1) has its built-in one, else none: just its walls.
 */
export function gymPlan(id) {
  const g = gymById(id);
  if (g === gym) return { name: gym.name, ...planOf(gym) };
  const plan = g.plan || facing(BUILT_IN_GYMS.find((b) => isFrom(g, b)), gym.walls.filter((w) => w.gymId === id));
  return { name: g.name, ...planOf(plan || { cols: MIN_GRID, rows: MIN_GRID }) };
}

// A layout revision can turn the whole map upside down (Boulder Monkeys, revision 3). Boulders are stored
// as points on the map, so they turn with it.
const turnPoint = ({ cols, rows }, [x, y]) => [Math.round((cols - x) * 100) / 100, Math.round((rows - y) * 100) / 100];
const turnPoints = (g, points) => points.map((p) => turnPoint(g, p));
const turnShape = (g, s) => ({ ...s, points: turnPoints(g, s.points), ...(s.labelPos ? { labelPos: turnPoint(g, s.labelPos) } : {}) });
const turnSend = (g, s) => { const [x, y] = turnPoint(g, [s.x, s.y]); return { ...s, x, y }; };

/** Whether `walls` show `layout` the other way up: most of those in both are where a half turn puts them. */
function isTurned(layout, walls) {
  const shapes = new Map(layout.walls.map((w) => [wallKey(w), w.points]));
  const both = walls.filter((w) => shapes.has(wallKey(w)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const turned = both.filter((w) => !same(w.points, shapes.get(wallKey(w))) && same(turnPoints(layout, w.points), shapes.get(wallKey(w))));
  return turned.length > both.length / 2;
}

/** A built-in layout, turned if need be to face the way `walls` do. */
const facing = (layout, walls) => (layout && isTurned(layout, walls) ? {
  ...layout,
  outline: layout.outline && turnPoints(layout, layout.outline),
  zones: layout.zones?.map((z) => turnShape(layout, z)),
  walls: layout.walls.map((w) => turnShape(layout, w))
} : layout);

/** The walls an earlier gym had when it was left. */
function lastWalls(g, gymId) {
  const own = g.walls.filter((w) => w.gymId === gymId);
  const left = own.map((w) => w.removedOn).sort().at(-1);
  return own.filter((w) => w.removedOn === left);
}

/**
 * Before 0.17.3, leaving a gym dropped its walls without boulders. For a built-in gym they come back from its
 * layout. Only changes memory, like `assignGyms`, so their ids must come out the same on every load.
 */
function completeWalls(g) {
  const added = [];
  const pastGyms = g.pastGyms?.map((p) => {
    const layout = !p.allWalls && BUILT_IN_GYMS.find((b) => isFrom(p, b));
    const last = layout ? lastWalls(g, p.id) : [];
    if (!last.length) return p;
    const have = new Set(last.map(wallKey));
    const addedOn = last.every((w) => w.addedOn) ? last.map((w) => w.addedOn).sort()[0] : null;
    added.push(...facing(layout, last).walls.filter((w) => !have.has(wallKey(w))).map((w) => ({
      ...w, id: `w_${p.id}_${w.code}_${last[0].removedOn}`, ...(addedOn ? { addedOn } : {}), removedOn: last[0].removedOn, gymId: p.id
    })));
    return { ...p, allWalls: true };
  });
  return pastGyms ? { ...g, pastGyms, walls: [...g.walls, ...added] } : g;
}

/** The grade a boulder was logged with, as its own gym has it. */
export function gradeOf(send) {
  const find = (list) => list.find((g) => g.id === send.gradeId);
  return find(gymById(gymOf(send)).grades) || find(gym.grades) || null;
}

/** Whether a gym counts in Progress. Its boulders stay logged and on the map either way. */
export const isTracked = (id) => !(settings.untracked || []).includes(id);

export function setTracked(id, on) {
  const others = (settings.untracked || []).filter((x) => x !== id);
  commitSettings({ ...settings, untracked: on ? others : [...others, id] });
}

/** Numbers only ever match numbers, colours only colours, Font grades only Font grades. */
const gradeKey = (g) => `${gradeKind(g)} ${g.name.toLowerCase()}`;

/** A layout's grades as { name, color, number?, font? }, easiest first, or undefined when it has none. */
const layoutGrades = (layout) => (layout.gradeNumbers
  ? Array.from({ length: layout.gradeNumbers }, (_, i) => ({ name: String(i + 1), color: NUMBER_COLOR, number: i + 1 }))
  : layout.gradeFont ? fontGrades(FONT_GRADES.indexOf(layout.gradeFont) + 1) : layout.grades);
const layoutStyle = (layout) => (layout.gradeNumbers ? 'number' : layout.gradeFont ? 'font' : 'colour');

/**
 * Files from before 0.17 don't say which gym a wall was at. Walls that left when another gym was loaded
 * are recognised by their code when they are a built-in gym's; the rest are kept together as "Earlier
 * gym". Only changes memory: it is saved with the next change to the gym.
 */
function assignGyms(g) {
  if (g.id) return g;
  const own = BUILT_IN_GYMS.find((b) => isFrom(g, b));
  const id = own?.id || g.source?.id || 'gym';
  const active = g.walls.filter((w) => !isRetired(w));
  const retired = g.walls.filter(isRetired);
  // Loading another gym dates every wall it brings; an update of the same gym leaves matched walls undated.
  if (!retired.length || !active.every((w) => w.addedOn)) return { ...g, id };
  const changedOn = active.map((w) => w.addedOn).sort()[0] || '9999';
  const ownKeys = new Set([...(own?.walls || []), ...active].map(wallKey));
  const ownerOf = (w) => {
    if (ownKeys.has(wallKey(w))) return id;
    const builtIn = w.code && BUILT_IN_GYMS.find((b) => b.walls.some((x) => x.code === w.code));
    return builtIn ? builtIn.id : w.removedOn <= changedOn ? 'earlier' : id;
  };
  const owners = new Map(retired.map((w) => [w.id, ownerOf(w)]));
  const pastGyms = [...new Set(owners.values())].filter((x) => x !== id).map((pastId) => {
    const used = new Set(sends.filter((s) => owners.get(s.wallId) === pastId).map((s) => s.gradeId));
    const logged = g.grades.filter((x) => used.has(x.id));
    const layout = BUILT_IN_GYMS.find((b) => b.id === pastId);
    if (!layout) return { id: pastId, name: 'Earlier gym', ...styleKey(logged.length && logged.every((x) => gradeKind(x) === gradeKind(logged[0])) ? gradeKind(logged[0]) : 'colour'), grades: logged };
    const listed = layoutGrades(layout).map((x, i) =>
      g.grades.find((y) => gradeKey(y) === gradeKey(x)) || { id: `g_${pastId}_${i}`, ...x });
    return {
      id: pastId, name: layout.name, source: { id: layout.id, revision: layout.revision },
      ...styleKey(layoutStyle(layout)), grades: [...listed, ...logged.filter((x) => !listed.includes(x))]
    };
  });
  return {
    ...g, id, pastGyms,
    walls: g.walls.map((w) => (owners.has(w.id) && owners.get(w.id) !== id ? { ...w, gymId: owners.get(w.id) } : w))
  };
}

// --- Difficulty: colours, numbers or Font grades ---
// `gym.gradeStyle` is 'number' for a gym that grades with numbers, 'font' for Font grades (6A+), absent for
// colours. Both have a `number`, their rank; a Font grade also has `font: true` and its grade as the name.
// `gym.grades` can hold every kind: switching keeps the others, so boulders logged with them keep their
// grade and switching back restores the list.

export const MAX_GRADE_NUMBER = 20;
export const FONT_GRADES = ['4', '5A', '5B', '5C', '6A', '6A+', '6B', '6B+', '6C', '6C+', '7A', '7A+', '7B', '7B+', '7C', '7C+', '8A', '8A+'];
const NUMBER_COLOR = '#64748b';   // never drawn; every grade in gym.json has a colour
const fontGrades = (count) => FONT_GRADES.slice(0, count).map((name, i) => ({ name, color: NUMBER_COLOR, number: i + 1, font: true }));
/** The highest rank a style can have. */
export const hardestRank = (style = gradeStyle()) => (style === 'font' ? FONT_GRADES.length : MAX_GRADE_NUMBER);
export const gradeStyle = (gymId = currentId()) => gymById(gymId).gradeStyle || 'colour';
/** Whether a gym's grades are written out (numbers or Font) instead of being colours. */
export const usesNumbers = (gymId = currentId()) => gradeStyle(gymId) !== 'colour';
const styleKey = (style) => ({ gradeStyle: style === 'colour' ? undefined : style });
const ranked = (style, count) => (style === 'font' ? fontGrades(count)
  : Array.from({ length: count }, (_, i) => ({ name: String(i + 1), color: NUMBER_COLOR, number: i + 1 })))
  .map((g) => ({ id: uid(`g${g.number}`), ...g }));

/** The grades to log with at a gym (by default the current one), easiest first: only those of its own style. */
export function gradeList(gymId = currentId()) {
  const style = gradeStyle(gymId);
  const own = gymById(gymId).grades.filter((g) => gradeKind(g) === style);
  return style === 'colour' ? own : own.sort((a, b) => a.number - b.number);
}

/** Every grade of a gym, for its history: those of the other styles count as easier than its own. */
export function allGrades(gymId = currentId()) {
  const own = gradeList(gymId);
  return [...gymById(gymId).grades.filter((g) => !own.includes(g)), ...own];
}

/** Switches the gym to 'colour', 'number' (as many as there were colours, at first) or 'font'. */
export function setGradeStyle(style) {
  if (style === gradeStyle()) return;
  let grades = gym.grades;
  if (!grades.some((g) => gradeKind(g) === style)) {
    const colours = grades.filter((g) => !g.number).length || DEFAULT_GYM.grades.length;
    grades = [...grades, ...(style === 'colour' ? structuredClone(DEFAULT_GYM.grades)
      : ranked(style, style === 'font' ? FONT_GRADES.length : Math.min(MAX_GRADE_NUMBER, colours)))];
  }
  commitGym({ ...gym, ...styleKey(style), grades });
}

/** Sets the rank of the hardest number or Font grade. One used by logged boulders cannot be removed. */
export function setGradeNumbers(top) {
  const style = gradeStyle();
  if (style === 'colour' || !Number.isInteger(top) || top < 1 || top > hardestRank(style)) return;
  const own = gradeList();
  const drop = own.filter((g) => g.number > top);
  if (drop.some((g) => colourSendCount('grades', g.id) > 0)) {
    throw new Error('This grade is used by logged boulders, so it cannot be removed.');
  }
  const have = new Set(own.map((g) => g.number));
  commitGym({ ...gym, grades: [...gym.grades.filter((g) => !drop.includes(g)), ...ranked(style, top).filter((g) => !have.has(g.number))] });
}

// --- Settings ---

/** 'system' follows the phone; 'light' and 'dark' override it. */
export function setTheme(theme) {
  if (!THEMES.includes(theme)) throw new Error('Unknown theme.');
  commitSettings({ ...settings, theme });
}

export function setPullToCheckUpdates(enabled) {
  commitSettings({ ...settings, pullToCheckUpdates: Boolean(enabled) });
}

// --- Sends ---

/** No `gradeId` = no rating yet. `routeId` logs another day on a route that is already on the wall. */
export function addSend({ date, gradeId = null, holdId = null, wallId, x, y, result, routeId }) {
  const send = { id: uid('s'), date, gradeId, holdId, wallId, x, y, result, createdAt: Date.now(), ...(routeId ? { routeId } : {}) };
  commitSends([...sends, send]);
  return send;
}

export function updateSend(id, patch) {
  commitSends(sends.map((s) => (s.id === id ? { ...s, ...patch } : s)));
}

/**
 * Applies `patch` to every send of the given routes in one write (colour, position, gone).
 * Returns a function that puts the changed fields back.
 */
export function updateRoutes(keys, patch) {
  const wanted = new Set(keys);
  const before = new Map();
  commitSends(sends.map((s) => {
    if (!wanted.has(routeKey(s))) return s;
    before.set(s.id, Object.fromEntries(Object.keys(patch).map((k) => [k, s[k]])));
    return { ...s, ...patch };
  }));
  return () => commitSends(sends.map((s) => (before.has(s.id) ? { ...s, ...before.get(s.id) } : s)));
}

/** Deletes a route with its whole history (a mistake, not a reset). Returns an Undo function. */
export function removeRoute(key) {
  const removed = sends.filter((s) => routeKey(s) === key);
  commitSends(sends.filter((s) => routeKey(s) !== key));
  return () => commitSends([...sends, ...removed]);
}

/** Removes a send and returns it with its index so it can be restored by Undo. */
export function removeSend(id) {
  const index = sends.findIndex((s) => s.id === id);
  if (index === -1) return null;
  const removed = sends[index];
  commitSends(sends.filter((s) => s.id !== id));
  return { send: removed, index };
}

export function restoreSend(send, index) {
  const next = [...sends];
  next.splice(index, 0, send);
  commitSends(next);
}

// --- Walls ---
//
// A wall can carry two optional local dates. `removedOn` retires it: it leaves the current map,
// but its logged boulders keep their place and older days still show it. `addedOn` hides a wall
// on days before it existed; it is only set once the gym has retired walls (a new layout), so a
// first setup can still be used to log earlier days.

const isRetired = (w) => Boolean(w.removedOn);

/** Walls of the current layout. */
export function activeWalls() { return gym.walls.filter((w) => !isRetired(w)); }

/** True once a gym layout (walls or an outline) is loaded; false on a fresh install. */
export function hasGym() { return activeWalls().length > 0 || Boolean(gym.outline); }

const stoodOn = (w, date) => !(w.addedOn && w.addedOn > date) && !(w.removedOn && w.removedOn <= date);

/**
 * One gym's walls that stood on `date`, plus any of its walls with a boulder logged that day. Never walls of
 * two gyms: they stand on different floors.
 */
export function wallsOn(date, gymId = gymsOn(date)[0]) {
  const used = new Set(sendsOn(date).map((s) => s.wallId));
  // An earlier gym's walls were still there on the day it was left.
  const lastDay = (w) => w.gymId && w.removedOn === date && !(w.addedOn > date);
  return gym.walls.filter((w) => (w.gymId || currentId()) === gymId && (used.has(w.id) || stoodOn(w, date) || lastDay(w)));
}

function newWallDates() {
  return gym.walls.some(isRetired) ? { addedOn: localIso() } : {};
}

export function addWall(name, points) {
  const w = { id: uid('w'), name, points, ...newWallDates() };
  commitGym({ ...gym, walls: [...gym.walls, w] });
  return w;
}

export function renameWall(id, name) {
  commitGym({ ...gym, walls: gym.walls.map((w) => (w.id === id ? { ...w, name } : w)) });
}

export function wallSendCount(id) { return sends.filter((s) => s.wallId === id).length; }

/**
 * Removes a wall from the map. A wall with logged boulders is retired instead of deleted, so
 * its pins keep their place in the history. Returns the previous wall list for Undo.
 */
export function removeWall(id) {
  const previous = gym.walls;
  const walls = wallSendCount(id) > 0
    ? gym.walls.map((w) => (w.id === id ? { ...w, removedOn: localIso() } : w))
    : gym.walls.filter((w) => w.id !== id);
  commitGym({ ...gym, walls });
  return previous;
}

/** Replaces the wall list wholesale; used by Undo after a delete. */
export function restoreWalls(walls) {
  commitGym({ ...gym, walls });
}

// --- Gym name ---

export const MAX_GYM_NAME = 60;

export function setGymName(name) {
  const clean = String(name || '').trim().slice(0, MAX_GYM_NAME);
  commitGym({ ...gym, name: clean || null });
}

// --- Building outline: a closed polygon drawn under the walls; boulders cannot be logged on it ---

/** Sets (points, at least 3) or clears (null) the outline. Returns the previous one for Undo. */
export function setOutline(points) {
  const previous = gym.outline || null;
  commitGym({ ...gym, outline: points && points.length >= 3 ? points : null });
  return previous;
}

// --- Layout files: the grid and the current walls, to share with other climbers ---

export const LAYOUT_FORMAT = 'b-log-layout';
const MAX_LAYOUT_WALLS = 200;
const MAX_WALL_POINTS = 100;

/** The current layout as a shareable object (no ids, dates, colours or climbs). */
export function layoutFile() {
  return {
    format: LAYOUT_FORMAT,
    version: 1,
    ...(gym.name ? { name: gym.name } : {}),
    cols: gym.cols,
    rows: gym.rows,
    ...(gym.outline ? { outline: gym.outline } : {}),
    ...(gym.zones && gym.zones.length ? { zones: gym.zones } : {}),
    ...(usesNumbers()
      ? gradeStyle() === 'font' ? { gradeFont: gradeList().at(-1).name } : { gradeNumbers: gradeList().at(-1).number }
      : gradeList().length ? { grades: gradeList().map((g) => ({ name: g.name, color: g.color })) } : {}),
    walls: activeWalls().map((w) => ({
      ...(w.code ? { code: w.code } : {}),
      name: w.name,
      points: w.points,
      ...(w.color ? { color: w.color } : {}),
      ...(w.labelPos ? { labelPos: w.labelPos } : {})
    }))
  };
}

/**
 * Parses and validates a layout file. Also accepts a B-log `gym.json` (its current walls).
 * Throws an Error with a message for the user when the file cannot be used.
 */
export function parseLayout(text) {
  let v;
  try { v = JSON.parse(text); } catch { throw new Error('This file is not a B-log layout.'); }
  if (!v || typeof v !== 'object' || (v.format !== undefined && v.format !== LAYOUT_FORMAT)
    || !Array.isArray(v.walls)) {
    throw new Error('This file is not a B-log layout.');
  }
  const size = (n) => Number.isInteger(n) && n >= MIN_GRID && n <= MAX_GRID;
  if (!size(v.cols) || !size(v.rows)) {
    throw new Error(`The layout's grid must be between ${MIN_GRID} and ${MAX_GRID} units.`);
  }
  const walls = v.walls.filter((w) => w && !w.removedOn);
  const onGrid = (p) => Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1])
    && p[0] >= 0 && p[0] <= v.cols && p[1] >= 0 && p[1] <= v.rows;
  const inBounds = (p) => isPoint(p) && p[0] >= 0 && p[0] <= v.cols && p[1] >= 0 && p[1] <= v.rows;
  let outline = null;
  if (v.outline !== undefined && v.outline !== null) {
    if (!Array.isArray(v.outline) || v.outline.length < 3 || v.outline.length > MAX_WALL_POINTS || !v.outline.every(onGrid)) {
      throw new Error("The building outline in this layout is broken.");
    }
    outline = v.outline.map(([x, y]) => [x, y]);
  }
  let zones = null;
  if (v.zones !== undefined && v.zones !== null) {
    if (!Array.isArray(v.zones) || v.zones.length > 100 || !v.zones.every((z) => validZone(z)
      && z.points.length <= MAX_WALL_POINTS && z.points.every(inBounds)
      && (!z.labelPos || inBounds(z.labelPos)))) {
      throw new Error('The floor zones in this layout are broken.');
    }
    if (v.zones.length) {
      zones = v.zones.map((z) => ({
        kind: z.kind,
        points: z.points.map(([x, y]) => [x, y]),
        ...(typeof z.label === 'string' && z.label.trim() ? { label: z.label.trim().slice(0, 40) } : {}),
        ...(z.labelPos ? { labelPos: [z.labelPos[0], z.labelPos[1]] } : {}),
        ...(isNum(z.rotate) ? { rotate: z.rotate } : {}),
        ...(z.color ? { color: z.color } : {})
      }));
    }
  }
  let grades = null;
  if (v.grades !== undefined && v.grades !== null) {
    if (!Array.isArray(v.grades) || v.grades.length > 30 || !v.grades.every((g) => g && typeof g === 'object'
      && typeof g.name === 'string' && g.name.trim() && isColor(g.color))) {
      throw new Error('The difficulty colours in this layout are broken.');
    }
    if (v.grades.length) {
      grades = v.grades.map((g) => ({ name: g.name.trim().slice(0, 24), color: g.color }));
    }
  }
  const gradeNumbers = v.gradeNumbers ?? null;
  if (gradeNumbers !== null && (!Number.isInteger(gradeNumbers) || gradeNumbers < 1 || gradeNumbers > MAX_GRADE_NUMBER)) {
    throw new Error(`The number grades in this layout must go from 1 to at most ${MAX_GRADE_NUMBER}.`);
  }
  const gradeFont = v.gradeFont ?? null;
  if (gradeFont !== null && !FONT_GRADES.includes(gradeFont)) {
    throw new Error(`The hardest Font grade in this layout must be one from ${FONT_GRADES[0]} to ${FONT_GRADES.at(-1)}.`);
  }
  // A built-in gym that changed how it grades: since which revision, and the style it had.
  const regraded = Number.isInteger(v.regraded?.revision) && ['colour', 'number', 'font'].includes(v.regraded.from) ? { revision: v.regraded.revision, from: v.regraded.from } : null;
  if (!walls.length && !outline) throw new Error('This layout has no walls.');
  if (walls.length > MAX_LAYOUT_WALLS) throw new Error(`A layout can have at most ${MAX_LAYOUT_WALLS} walls.`);
  const name = typeof v.name === 'string' && v.name.trim() ? v.name.trim().slice(0, MAX_GYM_NAME) : null;
  // Built-in gyms carry an id and a revision so B-log can offer their updates.
  const source = validSource({ id: v.id, revision: v.revision }) ? { id: v.id, revision: v.revision } : null;
  // Earlier names of the same gym, so a renamed gym still matches a layout loaded under its old name.
  const formerNames = Array.isArray(v.formerNames)
    ? v.formerNames.filter((n) => typeof n === 'string' && n.trim()).map((n) => n.trim().slice(0, MAX_GYM_NAME)).slice(0, 10)
    : [];
  return {
    name,
    ...(source ? { source } : {}),
    ...(formerNames.length ? { formerNames } : {}),
    cols: v.cols,
    rows: v.rows,
    outline,
    ...(zones ? { zones } : {}),
    ...(gradeNumbers ? { gradeNumbers } : gradeFont ? { gradeFont } : grades ? { grades } : {}),
    ...(regraded ? { regraded } : {}),
    walls: walls.map((w, i) => {
      if (!Array.isArray(w.points) || !w.points.length || w.points.length > MAX_WALL_POINTS || !w.points.every(onGrid)
        || (w.code !== undefined && w.code !== null && typeof w.code !== 'string')
        || (w.color !== undefined && w.color !== null && !isColor(w.color))
        || (w.labelPos !== undefined && w.labelPos !== null && !inBounds(w.labelPos))) {
        throw new Error(`Wall ${i + 1} in this layout is broken.`);
      }
      const wName = typeof w.name === 'string' && w.name.trim() ? w.name.trim().slice(0, 40) : `Wall ${i + 1}`;
      const wCode = typeof w.code === 'string' && w.code.trim() ? w.code.trim().slice(0, 8) : null;
      return {
        ...(wCode ? { code: wCode } : {}),
        name: wName,
        points: w.points.map(([x, y]) => [x, y]),
        ...(w.color ? { color: w.color } : {}),
        ...(w.labelPos ? { labelPos: [w.labelPos[0], w.labelPos[1]] } : {})
      };
    })
  };
}

/** A wall's identity across layout versions: its code (e.g. "W5"), else its name. */
const wallKey = (w) => (w.code || w.name).trim().toLowerCase();

/** True when `name` is the layout's name or one of its former names (case-insensitive). */
function namedAs(layout, name) {
  if (!name) return false;
  const n = name.toLowerCase();
  return [layout.name, ...(layout.formerNames || [])].some((x) => x && x.toLowerCase() === n);
}

/** True when a layout is a new version of this gym (by default the current one) rather than a different gym. */
function sameGym(layout, g = gym) {
  if (layout.source && g.source) return layout.source.id === g.source.id;
  return namedAs(layout, g.name);
}

/** True when gym `g` was loaded from this built-in layout (by id, else by its current or a former name). */
const isFrom = (g, builtIn) => (g.source ? g.source.id === builtIn.id : namedAs(builtIn, g.name));

/** True when the current gym was loaded from this built-in layout (by id, else by current or former name). */
export function isFromBuiltIn(builtIn) {
  return isFrom(gym, builtIn);
}

/**
 * Replaces the current layout (name, grid, outline, zones, walls, and optional grades) with a parsed one.
 * When the layout is a new version of the same gym, walls are matched by code (else name): a matched
 * wall keeps its id and history and only takes the new shape. Unmatched walls with logged boulders are
 * retired (kept for the history); unused ones are dropped.
 * A different gym takes its place: the old one moves to `pastGyms` with its grades and floor plan if it has logged
 * boulders, and all its walls are retired. Loading a gym from there again brings its walls back, matched the
 * same way, with the boulders still on them.
 * When the layout includes grades, existing grade IDs matching by name are reused, and any unlisted
 * grades logged at the same gym are kept so history stays intact. The layout also sets colours or numbers,
 * except that a built-in gym climbed at before keeps the style chosen in Setup, unless the gym itself changed
 * its grading since (`regraded`). A layout that is the old one upside down turns the boulders with it. Returns the previous state for Undo.
 */
export function importLayout(layout) {
  const today = localIso();
  const same = sameGym(layout);
  const leaving = currentId();
  const past = same ? null : gym.pastGyms?.find((p) => sameGym(layout, p)) || null;
  const id = same ? leaving : past?.id || layout.source?.id || uid('gym');
  const previous = {
    id: gym.id,
    pastGyms: gym.pastGyms,
    name: gym.name || null,
    source: gym.source || null,
    cols: gym.cols,
    rows: gym.rows,
    walls: gym.walls,
    outline: gym.outline || null,
    zones: gym.zones || null,
    grades: gym.grades,
    gradeStyle: gym.gradeStyle
  };
  const before = same ? activeWalls() : past ? lastWalls(gym, past.id) : [];
  const turned = isTurned(layout, before);
  const current = new Map(before.map((w) => [wallKey(w), w]));
  const matched = new Set();
  let reshaped = 0;
  const pending = layout.walls.map((w) => {
    const match = current.get(wallKey(w));
    if (!match || matched.has(match.id)) return { w, match: null };
    matched.add(match.id);
    if (JSON.stringify(turned ? turnPoints(layout, match.points) : match.points) !== JSON.stringify(w.points)) reshaped++;
    return { w, match };
  });
  // A gym left behind keeps all its walls, so its map stays whole; an update only those with boulders.
  const logged = sends.some((s) => gymOf(s) === leaving);
  const retiring = activeWalls().filter((w) => !matched.has(w.id) && (same ? wallSendCount(w.id) > 0 : logged));
  const kept = gym.walls
    .filter((w) => (isRetired(w) && !matched.has(w.id)) || retiring.includes(w))
    .map((w) => (isRetired(w) ? w : { ...w, removedOn: today }))
    .map(({ gymId = leaving, ...w }) => (gymId !== id ? { ...w, gymId } : turned ? turnShape(layout, w) : w));
  const dates = kept.length ? { addedOn: today } : {};
  const stamp = uid('w');
  let added = 0;
  const walls = pending.map(({ w, match }, i) => {
    if (!match) added++;
    return {
      id: match ? match.id : `${stamp}${i}`,
      ...(w.code ? { code: w.code } : {}),
      name: w.name,
      points: w.points,
      ...(w.color ? { color: w.color } : {}),
      ...(w.labelPos ? { labelPos: w.labelPos } : {}),
      ...(match ? (match.addedOn ? { addedOn: match.addedOn } : {}) : dates)
    };
  });

  const known = past || gym;   // whose grades and style carry over
  let nextGrades = known.grades;
  let style = known.gradeStyle || 'colour';
  const wanted = layoutGrades(layout);
  if (wanted && wanted.length) {
    const { regraded } = layout;
    const newStyle = regraded && (known.source?.revision || 0) < regraded.revision && style === regraded.from;
    const keepStyle = Boolean(layout.source) && Boolean(same || past) && !newStyle;
    if (!keepStyle) style = layoutStyle(layout);
    const existingByName = new Map(known.grades.map((g) => [gradeKey(g), g]));
    const usedIds = new Set();
    const gStamp = uid('g');
    const mapped = wanted.map((g, i) => {
      const match = existingByName.get(gradeKey(g));
      if (match && !usedIds.has(match.id)) {
        usedIds.add(match.id);
        return { id: match.id, ...g };
      }
      return { id: `${gStamp}${i}`, ...g };
    });
    const usedGrades = new Set(sends.filter((s) => gymOf(s) === id).map((s) => s.gradeId));
    const preserved = known.grades.filter((g) => !usedIds.has(g.id)
      && (usedGrades.has(g.id) || (keepStyle && gradeKind(g) !== layoutStyle(layout))));
    nextGrades = [...mapped, ...preserved];
  }

  let pastGyms = gym.pastGyms;
  if (!same) {
    pastGyms = (gym.pastGyms || []).filter((p) => p.id !== id);
    if (logged) {
      pastGyms.push({ id: leaving, name: gym.name || null, source: gym.source || null, gradeStyle: gym.gradeStyle, grades: gym.grades, plan: planOf(gym), allWalls: true });
    }
  }

  const next = {
    ...gym,
    id,
    pastGyms,
    name: layout.name || null,
    source: layout.source || null,
    cols: layout.cols,
    rows: layout.rows,
    outline: layout.outline || null,
    zones: layout.zones || null,
    grades: nextGrades,
    ...styleKey(style),
    walls: [...kept, ...walls]
  };
  if (turned) {
    previous.turned = id;
    commitTurn(next, layout, (s) => gymOf(s) === id);
  } else commitGym(next);
  return { previous, added, reshaped, turned, kept: same ? matched.size : 0, retired: retiring.length };
}

/** Saves a layout that is the other way up together with its boulders: both files, or neither. */
function commitTurn(next, size, belongs) {
  const old = sends;
  const turnedSends = sends.map((s) => (belongs(s) ? turnSend(size, s) : s));
  if (turnedSends.some((s, i) => s !== old[i])) commitSends(turnedSends);
  try { commitGym(next); } catch (err) {
    if (sends !== old) commitSends(old);
    throw err;
  }
}

/**
 * The built-in gym the current layout came from, when it has a newer revision.
 * Returns { layout, added, reshaped, turned, removed } or null. A layout loaded before revisions existed
 * (no `source`) is matched by name (or a former name) and offered the update once.
 */
export function layoutUpdate(builtIns) {
  const src = builtIns.find(isFromBuiltIn);
  if (!src || !Number.isInteger(src.revision)) return null;
  if (gym.source && gym.source.revision >= src.revision) return null;
  const turned = isTurned(src, activeWalls());
  const current = new Map(activeWalls().map((w) => [wallKey(w), w]));
  const keys = new Set(src.walls.map(wallKey));
  let added = 0;
  let reshaped = 0;
  for (const w of src.walls) {
    const match = current.get(wallKey(w));
    if (!match) added++;
    else if (JSON.stringify(turned ? turnPoints(src, match.points) : match.points) !== JSON.stringify(w.points)) reshaped++;
  }
  const removed = [...current.keys()].filter((k) => !keys.has(k)).length;
  return { layout: src, added, reshaped, turned, removed };
}

/** Undo of importLayout. Refused once boulders were logged on the uploaded walls. */
export function restoreLayout(previous) {
  const ids = new Set(previous.walls.map((w) => w.id));
  if (sends.some((s) => !ids.has(s.wallId))) {
    throw new Error('Boulders were already logged on the new walls, so the upload cannot be undone.');
  }
  const next = {
    ...gym,
    id: previous.id,
    pastGyms: previous.pastGyms,
    name: previous.name,
    source: previous.source || null,
    cols: previous.cols,
    rows: previous.rows,
    walls: previous.walls,
    outline: previous.outline,
    zones: previous.zones || null,
    grades: previous.grades || gym.grades,
    gradeStyle: previous.gradeStyle
  };
  if (previous.turned) commitTurn(next, gym, (s) => gymOf(s) === previous.turned);
  else commitGym(next);
}

export function resizeGrid(cols, rows) {
  commitGym({ ...gym, cols, rows });
}

// --- Colour lists: 'grades' (the gym's, ordered easiest → hardest, in gym.json) and
// 'holds' (app-wide, in settings.json) ---

const SEND_KEY = { grades: 'gradeId', holds: 'holdId' };
const ID_PREFIX = { grades: 'g', holds: 'h' };

/** The current list of a kind: the gym's difficulty colours or the app's hold colours. */
export function colours(kind) {
  return kind === 'holds' ? settings.holds : gym.grades.filter((g) => !g.number);
}

function commitColours(kind, list) {
  if (kind === 'holds') commitSettings({ ...settings, holds: list });
  else commitGym({ ...gym, grades: [...list, ...gym.grades.filter((g) => g.number)] });
}

export function addColour(kind, name, color) {
  const c = { id: uid(ID_PREFIX[kind]), name, color };
  commitColours(kind, [...colours(kind), c]);
  return c;
}

export function updateColour(kind, id, patch) {
  commitColours(kind, colours(kind).map((c) => (c.id === id ? { ...c, ...patch } : c)));
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The name of the plain hold colour closest to `hex`, to name a two-colour hold after. */
function nearestHoldName(hex) {
  const to = rgb(hex);
  const distance = (c) => rgb(c.color).reduce((sum, v, i) => sum + (v - to[i]) ** 2, 0);
  const plain = settings.holds.filter((c) => !c.color2);
  return plain.length ? plain.reduce((a, b) => (distance(b) < distance(a) ? b : a)).name.toLowerCase() : 'two';
}

/**
 * Adds a two-colour copy of a hold colour right below it, with white (black for a light colour) as
 * the second. A copy, so that boulders already logged with the plain colour keep it.
 */
export function addTwoTone(id) {
  const i = settings.holds.findIndex((c) => c.id === id);
  if (i === -1) return null;
  const src = settings.holds[i];
  const [r, g, b] = rgb(src.color);
  const color2 = 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#111111' : '#f8fafc';
  const c = { id: uid('h'), name: `${src.name}/${nearestHoldName(color2)}`, color: src.color, color2 };
  commitColours('holds', [...settings.holds.slice(0, i + 1), c, ...settings.holds.slice(i + 1)]);
  return c;
}

/** Changes a hold's second colour; its name follows unless the user has renamed it. */
export function setSecondColour(id, color2) {
  const c = hold(id);
  if (!c?.color2) return;
  const old = `/${nearestHoldName(c.color2)}`;
  const name = c.name.endsWith(old) ? `${c.name.slice(0, -old.length)}/${nearestHoldName(color2)}` : c.name;
  updateColour('holds', id, { color2, name });
}

export function moveColour(kind, id, delta) {
  const list = [...colours(kind)];
  const i = list.findIndex((c) => c.id === id);
  const j = i + delta;
  if (i === -1 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  commitColours(kind, list);
}

/** Moves a colour to `index` in one write (drag to reorder). */
export function moveColourTo(kind, id, index) {
  const list = [...colours(kind)];
  const i = list.findIndex((c) => c.id === id);
  if (i === -1) return;
  const j = Math.max(0, Math.min(list.length - 1, index));
  if (i === j) return;
  const [c] = list.splice(i, 1);
  list.splice(j, 0, c);
  commitColours(kind, list);
}

/** Boulders logged with a colour: a grade counts at the current gym only, a hold colour everywhere. */
export function colourSendCount(kind, id) {
  return sends.filter((s) => s[SEND_KEY[kind]] === id && (kind === 'holds' || gymOf(s) === currentId())).length;
}

/** A colour used by logged boulders cannot be deleted; it can be renamed or recoloured. */
export function removeColour(kind, id) {
  if (colourSendCount(kind, id) > 0) throw new Error('This colour is used by logged boulders, so it cannot be deleted.');
  commitColours(kind, colours(kind).filter((c) => c.id !== id));
}
