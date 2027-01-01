import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// In-memory stand-in for the native bridge, installed before store.js loads bridge.js.
const files = new Map();
let failWrites = false;
globalThis.window = {
  AndroidStorage: {
    readFile: (name) => files.get(name) ?? '',
    writeFile: (name, text) => { if (failWrites) return false; files.set(name, text); return true; },
    listFiles: () => JSON.stringify([{ name: 'index.html', size: 1 },
      ...[...files].map(([name, text]) => ({ name, size: text.length }))])
  }
};
const store = await import('../js/store.js');
const { localIso, addDays } = await import('../js/stats.js');

beforeEach(() => { files.clear(); failWrites = false; store.load(); });

test('missing files load defaults without writing anything', () => {
  assert.equal(store.gym.cols, 12);
  assert.equal(store.gym.grades.length, 5);
  assert.deepEqual(store.sends, []);
  assert.equal(files.size, 0);
});

test('sends round-trip through the file and reload identically', () => {
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  store.addSend({ date: '2026-11-24', gradeId: 'g_red', wallId: w.id, x: 2, y: 0, result: 'flash' });
  const before = JSON.stringify(store.sends);
  store.load();
  assert.equal(JSON.stringify(store.sends), before);
  assert.equal(store.gym.walls[0].name, 'Slab');
  assert.equal(store.sendsOn('2026-11-24').length, 1);
});

test('a failed write leaves memory and file unchanged', () => {
  const w = store.addWall('Cave', [[0, 0], [0, 4]]);
  const saved = files.get(store.FILES.gym);
  failWrites = true;
  assert.throws(() => store.renameWall(w.id, 'Roof'));
  assert.equal(store.wall(w.id).name, 'Cave');
  assert.equal(files.get(store.FILES.gym), saved);
});

test('a corrupt file is reported and never overwritten', () => {
  files.set(store.FILES.sends, '{not json');
  store.load();
  assert.ok(store.corrupt.has(store.FILES.sends));
  assert.throws(() => store.addSend({ date: '2026-11-24', gradeId: 'g_red', wallId: 'x', x: 0, y: 0, result: 'sent' }));
  assert.equal(files.get(store.FILES.sends), '{not json');
});

test('a used wall is retired, an unused one deleted; colours in use cannot be deleted', () => {
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  const spare = store.addWall('Spare', [[0, 2], [4, 2]]);
  const yesterday = addDays(localIso(), -1);
  store.addSend({ date: yesterday, gradeId: 'g_blue', wallId: w.id, x: 1, y: 0, result: 'sent' });
  const before = store.removeWall(w.id);
  store.removeWall(spare.id);
  assert.equal(store.wall(spare.id), null);
  assert.equal(store.wall(w.id).removedOn, localIso());
  assert.deepEqual(store.activeWalls(), []);
  assert.deepEqual(store.wallsOn(yesterday).map((x) => x.id), [w.id]);
  assert.deepEqual(store.wallsOn(localIso()), []);
  store.restoreWalls(before);
  assert.equal(store.wall(w.id).removedOn, undefined);
  assert.throws(() => store.removeColour('grades', 'g_blue'));
  store.removeColour('grades', 'g_black');
  assert.ok(!store.gym.grades.some((g) => g.id === 'g_black'));
});

test('remove and restore keep the send position in the list', () => {
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  const a = store.addSend({ date: '2026-11-24', gradeId: 'g_red', wallId: w.id, x: 1, y: 0, result: 'sent' });
  const b = store.addSend({ date: '2026-11-24', gradeId: 'g_red', wallId: w.id, x: 2, y: 0, result: 'tried' });
  const removed = store.removeSend(a.id);
  store.restoreSend(removed.send, removed.index);
  assert.deepEqual(store.sends.map((s) => s.id), [a.id, b.id]);
});

test('grades reorder and the order persists', () => {
  store.moveColour('grades', 'g_red', -1);
  store.load();
  assert.deepEqual(store.gym.grades.map((g) => g.id).slice(2, 4), ['g_red', 'g_blue']);
});

test('a boulder without a rating is saved, can be rated later for its whole history, and cleared again', () => {
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  const base = { holdId: 'h_blue', wallId: w.id, x: 1, y: 0 };
  const a = store.addSend({ ...base, date: '2026-11-24', result: 'tried' });
  store.addSend({ ...base, date: '2026-11-25', gradeId: a.gradeId, result: 'sent', routeId: a.id });
  store.load();
  assert.equal(store.corrupt.size, 0);
  assert.deepEqual(store.sends.map((s) => s.gradeId), [null, null]);
  const undo = store.updateRoutes([a.id], { gradeId: 'g_red' });
  assert.deepEqual(store.sends.map((s) => s.gradeId), ['g_red', 'g_red']);
  undo();
  store.load();
  assert.deepEqual(store.sends.map((s) => s.gradeId), [null, null]);
});

test('hold colour is saved with the send, may be missing in older logs, and guarded against deletion', () => {
  assert.equal(store.colours('holds').length, 12);
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  const a = store.addSend({ date: '2026-11-24', gradeId: 'g_red', holdId: 'h_blue', wallId: w.id, x: 1, y: 0, result: 'sent' });
  const b = store.addSend({ date: '2026-11-24', gradeId: 'g_red', wallId: w.id, x: 2, y: 0, result: 'tried' });
  store.load();
  assert.equal(store.sends.find((s) => s.id === a.id).holdId, 'h_blue');
  assert.equal(store.sends.find((s) => s.id === b.id).holdId, null);
  assert.throws(() => store.removeColour('holds', 'h_blue'));
  store.removeColour('holds', 'h_brown');
  assert.equal(store.hold('h_brown'), null);
  const c = store.addColour('holds', 'Neon', '#a3e635');
  store.updateColour('holds', c.id, { name: 'Lime' });
  assert.equal(store.hold(c.id).name, 'Lime');
  // Hold colours are app-wide: saved in settings.json, never in the gym file.
  assert.equal(JSON.parse(files.get(store.FILES.settings)).holds.at(-1).name, 'Lime');
  assert.equal(JSON.parse(files.get(store.FILES.gym)).holds, undefined);
});

test('a gym file without hold colours loads with the default holds', () => {
  const old = { version: 1, cols: 8, rows: 8, walls: [], grades: [{ id: 'g_x', name: 'X', color: '#123456' }] };
  files.set(store.FILES.gym, JSON.stringify(old));
  files.set(store.FILES.sends, JSON.stringify([{ id: 's_1', date: '2026-11-20', gradeId: 'g_x', wallId: 'w', x: 0, y: 0, result: 'sent' }]));
  store.load();
  assert.equal(store.corrupt.size, 0);
  assert.equal(store.gym.cols, 8);
  assert.equal(store.colours('holds').length, 12);
  assert.equal(store.sends.length, 1);
});

test('hold colours saved in an older gym file move to settings once, keeping their ids', () => {
  const holds = [{ id: 'h_neon', name: 'Neon', color: '#a3e635' }, { id: 'h_red', name: 'Red', color: '#dc2626' }];
  files.set(store.FILES.gym, JSON.stringify({ version: 1, cols: 8, rows: 8, walls: [], grades: [], holds }));
  files.set(store.FILES.settings, JSON.stringify({ version: 1, selectedGradeId: null }));
  store.load();
  assert.deepEqual(store.colours('holds'), holds);
  assert.equal(store.hold('h_neon').name, 'Neon');
  assert.deepEqual(JSON.parse(files.get(store.FILES.settings)).holds, holds);
  assert.equal(JSON.parse(files.get(store.FILES.gym)).holds, undefined);
  // Loading a new gym layout never touches them.
  store.importLayout(store.parseLayout(JSON.stringify({ cols: 8, rows: 8, name: 'Other', walls: [{ name: 'Slab', points: [[1, 1], [5, 1]] }] })));
  assert.deepEqual(store.colours('holds'), holds);
});

test('hold colours stay in the gym file while a damaged settings file blocks the move', () => {
  const holds = [{ id: 'h_neon', name: 'Neon', color: '#a3e635' }];
  files.set(store.FILES.gym, JSON.stringify({ version: 1, cols: 8, rows: 8, walls: [], grades: [], holds }));
  files.set(store.FILES.settings, '{broken');
  store.load();
  assert.equal(store.hold('h_neon').name, 'Neon');
  store.setGymName('Kept');
  assert.deepEqual(JSON.parse(files.get(store.FILES.gym)).holds, holds);
});

test('saved green and turquoise holds from before 0.18.1 get the new colours, own choices stay', () => {
  const holds = [
    { id: 'h_green', name: 'Dark green', color: '#16a34a' }, { id: 'h_turquoise', name: 'Turquoise', color: '#14b8a6' },
    { id: 'h_two', name: 'Green/white', color: '#16a34a', color2: '#f8fafc' }, { id: 'h_own', name: 'Own', color: '#16a34a' },
    { id: 'h_mix', name: 'Turquoise/white', color: '#14b8a6', color2: '#f8fafc' }, { id: 'h_mix2', name: 'Red/turquoise', color: '#dc2626', color2: '#14b8a6' }
  ];
  files.set(store.FILES.settings, JSON.stringify({ version: 1, holds }));
  store.load();
  assert.equal(store.corrupt.size, 0);
  assert.deepEqual(store.colours('holds').map((c) => c.color), ['#15803d', '#22d3ee', '#15803d', '#16a34a', '#22d3ee', '#dc2626']);
  assert.equal(store.hold('h_mix2').color2, '#22d3ee');
  assert.deepEqual(store.colours('holds').map((c) => c.name), ['Dark green', 'Cyan', 'Green/white', 'Own', 'Cyan/white', 'Red/cyan']);
  store.updateColour('holds', 'h_green', { color: '#00ff00' });
  store.updateColour('holds', 'h_turquoise', { name: 'Turquoise' });
  store.load();
  assert.deepEqual(store.colours('holds').map((c) => c.color), ['#00ff00', '#22d3ee', '#15803d', '#16a34a', '#22d3ee', '#dc2626']);
  assert.equal(store.hold('h_turquoise').name, 'Turquoise');
});

test('a layout file round-trips and rejects broken files', () => {
  store.addWall('Slab', [[0, 0], [4, 0]]);
  const text = JSON.stringify(store.layoutFile());
  const parsed = store.parseLayout(text);
  assert.deepEqual(parsed, {
    name: null,
    cols: 12,
    rows: 16,
    outline: null,
    grades: store.gym.grades.map((g) => ({ name: g.name, color: g.color })),
    walls: [{ name: 'Slab', points: [[0, 0], [4, 0]] }]
  });
  assert.throws(() => store.parseLayout('nope'), /not a B-log layout/);
  assert.throws(() => store.parseLayout(JSON.stringify({ cols: 12, rows: 16, walls: [] })), /no walls/);
  assert.throws(() => store.parseLayout(JSON.stringify({ cols: 101, rows: 16, walls: [] })), /grid/);
  assert.throws(() => store.parseLayout(JSON.stringify({ cols: 4, rows: 4, walls: [{ name: 'X', points: [[0, 9]] }] })), /broken/);
  assert.throws(() => store.parseLayout(JSON.stringify({ cols: 4, rows: 4, grades: [{ name: 'Bad', color: 'red' }], walls: [{ name: 'X', points: [[0, 0]] }] })), /difficulty/);
  // A whole gym.json works too.
  assert.equal(store.parseLayout(files.get(store.FILES.gym)).walls.length, 1);
});

test('uploading another gym keeps all walls of the old one in the history and can be undone', () => {
  const used = store.addWall('Old slab', [[0, 0], [4, 0]]);
  store.addWall('Unused', [[0, 3], [4, 3]]);
  const yesterday = addDays(localIso(), -1);
  store.addSend({ date: yesterday, gradeId: 'g_red', wallId: used.id, x: 1, y: 0, result: 'sent' });
  const layout = store.parseLayout(JSON.stringify({ cols: 8, rows: 8, walls: [{ name: 'Cave', points: [[1, 1], [1, 5]] }] }));
  const r = store.importLayout(layout);
  assert.equal(r.added, 1);
  assert.equal(r.retired, 2);
  assert.equal(store.gym.cols, 8);
  assert.deepEqual(store.activeWalls().map((w) => w.name), ['Cave']);
  assert.deepEqual(store.wallsOn(yesterday).map((w) => w.name), ['Old slab', 'Unused']);
  assert.deepEqual(store.wallsOn(localIso()).map((w) => w.name), ['Cave']);
  store.load();
  assert.deepEqual(store.wallsOn(yesterday).map((w) => w.name), ['Old slab', 'Unused']);
  store.restoreLayout(r.previous);
  assert.deepEqual(store.activeWalls().map((w) => w.name), ['Old slab', 'Unused']);
  assert.equal(store.gym.cols, 12);
});

test('undoing an upload is refused once boulders are logged on the new walls', () => {
  const r = store.importLayout(store.parseLayout(JSON.stringify({ cols: 8, rows: 8, walls: [{ name: 'Cave', points: [[1, 1], [1, 5]] }] })));
  store.addSend({ date: localIso(), gradeId: 'g_red', wallId: store.activeWalls()[0].id, x: 1, y: 2, result: 'flash' });
  assert.throws(() => store.restoreLayout(r.previous), /cannot be undone/);
});

test('the outline is optional, round-trips through layout files and is replaced by an upload', () => {
  assert.throws(() => store.parseLayout(JSON.stringify({ cols: 8, rows: 8, outline: [[0, 0], [9, 0], [0, 8]], walls: [] })), /outline/);
  const prev = store.setOutline([[0, 0], [8, 0], [8, 8], [0, 8]]);
  assert.equal(prev, null);
  store.load();
  assert.equal(store.gym.outline.length, 4);
  const file = store.layoutFile();
  assert.equal(file.outline.length, 4);
  // An outline alone is a valid layout.
  const only = store.parseLayout(JSON.stringify({ cols: 10, rows: 10, outline: [[0, 0], [10, 0], [10, 10]], walls: [] }));
  const r = store.importLayout(only);
  assert.deepEqual(store.gym.outline, [[0, 0], [10, 0], [10, 10]]);
  store.restoreLayout(r.previous);
  assert.equal(store.gym.outline.length, 4);
  store.setOutline(null);
  assert.equal(store.layoutFile().outline, undefined);
});

test('the gym name is saved, travels with the layout and is restored by Undo', () => {
  store.setGymName('  Rocktown  ');
  store.load();
  assert.equal(store.gym.name, 'Rocktown');
  assert.equal(store.layoutFile().name, 'Rocktown');
  const r = store.importLayout(store.parseLayout(JSON.stringify({ name: 'Other gym', cols: 8, rows: 8, outline: [[0, 0], [8, 0], [8, 8]], walls: [] })));
  assert.equal(store.gym.name, 'Other gym');
  store.restoreLayout(r.previous);
  assert.equal(store.gym.name, 'Rocktown');
  store.setGymName('');
  assert.equal(store.gym.name, null);
  assert.equal(store.layoutFile().name, undefined);
});

test('every built-in gym is a valid layout', async () => {
  const { BUILT_IN_GYMS } = await import('../js/gyms.js');
  assert.ok(BUILT_IN_GYMS.length > 0);
  for (const g of BUILT_IN_GYMS) {
    const parsed = store.parseLayout(JSON.stringify(g));
    assert.equal(parsed.name, g.name);
    assert.equal(parsed.walls.length, g.walls.length);
    const r = store.importLayout(parsed);
    const exported = store.layoutFile();
    assert.equal(exported.walls[0].code, g.walls[0].code);
    assert.equal(exported.walls[0].color, g.walls[0].color);
    assert.equal(exported.zones.length, g.zones.length);
    assert.deepEqual(exported.grades, g.grades);
    assert.equal(exported.gradeNumbers, g.gradeNumbers);
    assert.equal(exported.gradeFont, g.gradeFont);
    store.restoreLayout(r.previous);
  }
});

test('importing a layout with grades reuses matching IDs, leaves the old gym its grades, and supports Undo', () => {
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  const extra = store.addColour('grades', 'Pink', '#ec4899');
  store.addSend({ date: localIso(), gradeId: extra.id, wallId: w.id, x: 1, y: 0, result: 'sent' });
  store.addSend({ date: localIso(), gradeId: 'g_blue', wallId: w.id, x: 2, y: 0, result: 'flash' });

  const layout = store.parseLayout(JSON.stringify({
    cols: 8,
    rows: 8,
    grades: [
      { name: 'Blue', color: '#2563eb' },
      { name: 'White', color: '#f8fafc' }
    ],
    walls: [{ name: 'Cave', points: [[1, 1], [1, 5]] }]
  }));
  const r = store.importLayout(layout);
  assert.deepEqual(store.gym.grades.map((g) => g.name), ['Blue', 'White']);
  assert.equal(store.gym.grades[0].id, 'g_blue');
  assert.equal(store.gym.grades[0].color, '#2563eb');
  // The gym left behind keeps its own list, so its boulders still read as they were logged.
  assert.deepEqual(store.sends.map((s) => store.gradeOf(s).name), ['Pink', 'Blue']);
  assert.equal(store.gradeOf(store.sends[1]).color, '#3b82f6');
  store.restoreLayout(r.previous);
  assert.ok(store.gym.grades.some((g) => g.id === 'g_yellow'));
});

// --- Layout revisions and wall identity ---

const rev = (revision, walls, extra = {}) => ({ format: 'b-log-layout', version: 1, id: 'testgym', revision,
  name: 'Test Gym', cols: 20, rows: 20, walls, ...extra });

test('a new revision of the same gym keeps reshaped walls, adds new ones and retires removed ones', () => {
  store.importLayout(store.parseLayout(JSON.stringify(rev(1, [
    { code: 'A', name: 'Slab', points: [[1, 1], [5, 1]] },
    { code: 'B', name: 'Cave', points: [[1, 5], [5, 5]] },
    { code: 'C', name: 'Roof', points: [[1, 9], [5, 9]] }
  ]))));
  assert.deepEqual(store.gym.source, { id: 'testgym', revision: 1 });
  const [a, b, c] = store.activeWalls();
  store.addSend({ date: localIso(), gradeId: 'g_red', wallId: a.id, x: 2, y: 1, result: 'sent' });
  store.addSend({ date: localIso(), gradeId: 'g_red', wallId: b.id, x: 2, y: 5, result: 'sent' });

  const next = rev(2, [
    { code: 'A', name: 'Slab', points: [[1, 1], [6, 2]] },   // reshaped
    { code: 'C', name: 'Big Roof', points: [[1, 9], [5, 9]] }, // renamed, same code
    { code: 'D', name: 'Prow', points: [[9, 9], [9, 14]] }     // new
  ]);
  assert.deepEqual(
    (({ added, reshaped, removed }) => ({ added, reshaped, removed }))(store.layoutUpdate([next])),
    { added: 1, reshaped: 1, removed: 1 });

  const r = store.importLayout(store.parseLayout(JSON.stringify(next)));
  assert.deepEqual({ added: r.added, reshaped: r.reshaped, retired: r.retired }, { added: 1, reshaped: 1, retired: 1 });
  assert.equal(store.wall(a.id).points[1][0], 6);
  assert.equal(store.wall(a.id).removedOn, undefined);
  assert.equal(store.wall(b.id).removedOn, localIso());
  assert.equal(store.wall(c.id).name, 'Big Roof');
  assert.equal(store.layoutUpdate([next]), null);
  store.restoreLayout(r.previous);
  assert.deepEqual(store.wall(a.id).points, [[1, 1], [5, 1]]);
  assert.deepEqual(store.gym.source, { id: 'testgym', revision: 1 });
});

test('a different gym never matches walls by code', () => {
  store.importLayout(store.parseLayout(JSON.stringify(rev(1, [{ code: 'W1', name: 'Slab', points: [[1, 1], [5, 1]] }]))));
  const w = store.activeWalls()[0];
  store.addSend({ date: localIso(), gradeId: 'g_red', wallId: w.id, x: 2, y: 1, result: 'sent' });
  const other = { cols: 20, rows: 20, name: 'Other Gym', walls: [{ code: 'W1', name: 'Slab', points: [[1, 1], [5, 1]] }] };
  const r = store.importLayout(store.parseLayout(JSON.stringify(other)));
  assert.equal(r.retired, 1);
  assert.equal(store.wall(w.id).removedOn, localIso());
  assert.equal(store.gym.source, null);
});

test('a layout loaded before revisions existed is offered the built-in update once', () => {
  store.importLayout(store.parseLayout(JSON.stringify({ cols: 20, rows: 20, name: 'Test Gym', walls: [{ code: 'A', name: 'Slab', points: [[1, 1], [5, 1]] }] })));
  assert.equal(store.gym.source, null);
  const next = rev(3, [{ code: 'A', name: 'Slab', points: [[1, 1], [5, 1]] }]);
  assert.ok(store.layoutUpdate([next]));
  store.importLayout(store.parseLayout(JSON.stringify(next)));
  assert.equal(store.layoutUpdate([next]), null);
});

test('a renamed built-in gym still matches a layout loaded under a former name', () => {
  store.importLayout(store.parseLayout(JSON.stringify({ cols: 20, rows: 20, name: 'Old Gym', walls: [{ code: 'A', name: 'Slab', points: [[1, 1], [5, 1]] }] })));
  const w = store.activeWalls()[0];
  store.addSend({ date: localIso(), gradeId: 'g_red', wallId: w.id, x: 2, y: 1, result: 'sent' });
  const next = rev(2, [{ code: 'A', name: 'Slab', points: [[1, 1], [5, 1]] }], { name: 'New Gym', formerNames: ['old gym'] });
  assert.ok(store.isFromBuiltIn(next));
  assert.ok(store.layoutUpdate([next]));
  const r = store.importLayout(store.parseLayout(JSON.stringify(next)));
  assert.equal(r.retired, 0);
  assert.equal(store.wall(w.id).removedOn, undefined);
  assert.equal(store.gym.name, 'New Gym');
  assert.equal(store.layoutUpdate([next]), null);
});

test('hasGym is false on a fresh install and true once a layout is loaded', () => {
  assert.equal(store.hasGym(), false);
  store.importLayout(store.parseLayout(JSON.stringify(rev(1, [{ code: 'A', name: 'Slab', points: [[1, 1], [5, 1]] }]))));
  assert.equal(store.hasGym(), true);
});

test('colours move to a position in one write', () => {
  store.moveColourTo('grades', 'g_yellow', 3);
  assert.deepEqual(store.gym.grades.map((g) => g.id), ['g_green', 'g_blue', 'g_red', 'g_yellow', 'g_black']);
  store.load();
  assert.equal(store.gym.grades[3].id, 'g_yellow');
  store.moveColourTo('holds', 'h_brown', 0);
  assert.equal(store.colours('holds')[0].id, 'h_brown');
});

test('the theme setting persists and rejects unknown values', () => {
  assert.equal(store.settings.theme, 'system');
  store.setTheme('dark');
  store.load();
  assert.equal(store.settings.theme, 'dark');
  assert.throws(() => store.setTheme('neon'));
  files.set(store.FILES.settings, JSON.stringify({ version: 1, theme: 'neon' }));
  store.load();
  assert.equal(store.settings.theme, 'system');
});

// --- Routes that stay on the wall ---

const { routesOn, gradeCounts, summary, isTop, firstTopIds } = await import('../js/stats.js');

function climbedRoute() {
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  const base = { gradeId: 'g_red', wallId: w.id, x: 1, y: 0 };
  const first = store.addSend({ ...base, date: '2026-11-24', result: 'tried' });
  store.addSend({ ...base, date: '2026-11-26', result: 'sent', routeId: first.id });
  store.addSend({ ...base, date: '2026-11-28', result: 'sent', routeId: first.id });
  return { w, first };
}

test('a route stays on its wall across days and every top counts', () => {
  const { first } = climbedRoute();
  store.load();
  const today = '2026-11-30';
  const [route] = routesOn(store.sends, today, today);
  assert.equal(route.key, first.id);
  assert.equal(route.logs.length, 3);
  assert.equal(route.best, 'sent');
  assert.equal(route.onDay, false);
  assert.equal(routesOn(store.sends, '2026-11-24', today)[0].best, 'tried');
  assert.equal(routesOn(store.sends, '2026-11-23', today).length, 0);

  assert.equal(gradeCounts(store.sends, store.gym.grades)[0].sent, 2);
  const total = summary(store.sends, store.gym.grades);
  assert.equal(total.tops, 2);
  assert.equal(total.firstTops, 1);
  // A range holding only the repeat has no first top, so it has no flash rate.
  const later = store.sends.filter(isTop).slice(-1);
  assert.equal(summary(later, store.gym.grades, firstTopIds(store.sends)).firstTops, 0);
  assert.equal(total.sessions, 3);
});

test('sends written before routes existed are each their own route', () => {
  files.set(store.FILES.sends, JSON.stringify([
    { id: 's_1', date: '2026-11-20', gradeId: 'g_red', wallId: 'w', x: 1, y: 0, result: 'sent' },
    { id: 's_2', date: '2026-11-21', gradeId: 'g_red', wallId: 'w', x: 1, y: 0, result: 'sent' }
  ]));
  store.load();
  assert.equal(store.corrupt.size, 0);
  assert.equal(routesOn(store.sends, '2026-11-30', '2026-11-30').length, 2);
});

test('gone takes a route off the wall, keeps its history and can be undone', () => {
  const { first } = climbedRoute();
  const today = '2026-11-30';
  const undo = store.updateRoutes([first.id], { goneOn: today });
  store.load();
  assert.equal(routesOn(store.sends, today, today).length, 0);
  assert.equal(routesOn(store.sends, '2026-11-29', today).length, 1);
  assert.equal(store.sends.length, 3);
  undo();
  assert.equal(routesOn(store.sends, today, today).length, 1);
  assert.equal(store.sends.some((s) => s.goneOn), false);
});

test('a past day keeps what was logged on it, even if the route went that day', () => {
  const { first } = climbedRoute();
  store.updateRoutes([first.id], { goneOn: '2026-11-28' });
  assert.equal(routesOn(store.sends, '2026-11-28', '2026-11-30').length, 1);
  assert.equal(routesOn(store.sends, '2026-11-29', '2026-11-30').length, 0);
  assert.equal(routesOn(store.sends, '2026-11-28', '2026-11-28').length, 0);
});

test('moving, recolouring and deleting act on the whole route', () => {
  const { first } = climbedRoute();
  const undoMove = store.updateRoutes([first.id], { x: 3 });
  assert.deepEqual(store.sends.map((s) => s.x), [3, 3, 3]);
  undoMove();
  assert.deepEqual(store.sends.map((s) => s.x), [1, 1, 1]);
  // Deleting the first entry keeps the others together.
  store.removeSend(first.id);
  assert.equal(routesOn(store.sends, '2026-11-30', '2026-11-30').length, 1);
  const undo = store.removeRoute(first.id);
  assert.equal(store.sends.length, 0);
  undo();
  assert.equal(store.sends.length, 2);
});

test('a two-colour hold is a copy, named after its second colour until renamed', () => {
  const added = store.addTwoTone('h_black');
  assert.equal(added.name, 'Black/white');
  assert.equal(store.hold('h_black').color2, undefined);
  assert.equal(store.colours('holds')[store.colours('holds').findIndex((c) => c.id === 'h_black') + 1].id, added.id);
  assert.equal(store.addTwoTone('h_white').color2, '#111111');
  store.setSecondColour(added.id, '#e11d28');
  assert.equal(store.hold(added.id).name, 'Black/red');
  store.updateColour('holds', added.id, { name: 'Zebra' });
  store.setSecondColour(added.id, '#facc15');
  assert.equal(store.hold(added.id).name, 'Zebra');
  store.load();
  assert.equal(store.hold(added.id).color2, '#facc15');
});

test('a failed read is not taken for a missing file, so nothing overwrites it', () => {
  const read = window.AndroidStorage.readFile;
  files.set(store.FILES.sends, '[]');
  window.AndroidStorage.readFile = () => '';
  try {
    store.load();
    assert.ok(store.corrupt.has(store.FILES.sends));
    assert.ok(!store.corrupt.has(store.FILES.gym));   // not listed: really missing
    assert.throws(() => store.addSend({ date: '2026-11-24', gradeId: 'g_red', wallId: 'w', x: 0, y: 0, result: 'sent' }));
    assert.equal(files.get(store.FILES.sends), '[]');
  } finally {
    window.AndroidStorage.readFile = read;
  }
});

test('an empty listing inside the host is a failed read', () => {
  const list = window.AndroidStorage.listFiles;
  window.AndroidStorage.listFiles = () => '[]';
  try {
    store.load();
    assert.equal(store.corrupt.size, 3);
  } finally {
    window.AndroidStorage.listFiles = list;
  }
});

test('the Chimera seed defaults match the seed files', async () => {
  const { readFile } = await import('node:fs/promises');
  const json = async (path) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url)));
  const { app2Update } = await json('manifest.json');
  assert.deepEqual(Object.keys(app2Update.seedDefaults), app2Update.seedFiles);
  for (const path of app2Update.seedFiles) assert.deepEqual(app2Update.seedDefaults[path], await json(path));
});

const numberGym = (over = {}) => store.parseLayout(JSON.stringify({
  name: 'Numbers', cols: 8, rows: 8, gradeNumbers: 3, walls: [{ name: 'Cave', points: [[1, 1], [1, 5]] }], ...over
}));
const names = (list) => list.map((g) => g.name);

test('switching to numbers and back keeps both lists and the logged grades', () => {
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  store.addSend({ date: localIso(), gradeId: 'g_red', wallId: w.id, x: 1, y: 0, result: 'sent' });
  const colours = structuredClone(store.gradeList());
  store.setGradeStyle('number');
  store.load();
  assert.ok(store.usesNumbers());
  assert.deepEqual(names(store.gradeList()), ['1', '2', '3', '4', '5']);
  assert.equal(store.gradeOf(store.sends[0]).name, 'Red');
  assert.equal(store.allGrades().at(-1).number, 5);
  const five = store.gradeList()[4].id;
  store.setGradeStyle('colour');
  assert.deepEqual(store.gradeList(), colours);
  store.setGradeStyle('number');
  assert.equal(store.gradeList()[4].id, five);
});

test('the hardest number can change, but never drops a logged grade', () => {
  store.setGradeStyle('number');
  store.setGradeNumbers(11);
  assert.deepEqual(names(store.gradeList()).slice(-2), ['10', '11']);
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  store.addSend({ date: localIso(), gradeId: store.gradeList()[9].id, wallId: w.id, x: 1, y: 0, result: 'sent' });
  store.setGradeNumbers(10);
  assert.throws(() => store.setGradeNumbers(9));
  assert.equal(store.gradeList().length, 10);
  store.setGradeNumbers(0);
  store.setGradeNumbers(store.MAX_GRADE_NUMBER + 1);
  assert.equal(store.gradeList().length, 10);
});

test('a layout with number grades loads, exports, undoes, and keeps logged colours out of the picker', () => {
  const w = store.addWall('Slab', [[0, 0], [4, 0]]);
  store.addSend({ date: localIso(), gradeId: 'g_blue', wallId: w.id, x: 1, y: 0, result: 'sent' });
  const r = store.importLayout(numberGym());
  store.load();
  assert.deepEqual(names(store.gradeList()), ['1', '2', '3']);
  assert.deepEqual(names(store.allGrades()), ['1', '2', '3']);
  assert.equal(store.gradeOf(store.sends[0]).name, 'Blue');
  assert.equal(store.layoutFile().gradeNumbers, 3);
  assert.equal(store.layoutFile().grades, undefined);
  store.restoreLayout(r.previous);
  store.load();
  assert.equal(store.usesNumbers(), false);
  assert.equal(store.gradeList().length, 5);
  for (const bad of [0, 21, 2.5, '9']) assert.throws(() => numberGym({ gradeNumbers: bad }));
});

test('an update of a built-in gym keeps the grade style chosen in Setup; another gym sets its own', () => {
  const colourGym = (revision, id = 'c') => store.parseLayout(JSON.stringify({
    id, revision, name: id, cols: 8, rows: 8, grades: [{ name: 'Blue', color: '#2563eb' }], walls: [{ code: 'A', name: 'A', points: [[1, 1], [1, 5]] }]
  }));
  store.importLayout(colourGym(1));
  store.setGradeStyle('number');
  store.setGradeNumbers(6);
  store.importLayout(colourGym(2));
  assert.ok(store.usesNumbers());
  assert.equal(store.gradeList().length, 6);
  store.importLayout(colourGym(1, 'd'));
  assert.equal(store.usesNumbers(), false);
  assert.deepEqual(names(store.gradeList()), ['Blue']);
});

test('Font grades: load, export, a hardest grade, and apart from numbers', () => {
  const fontGym = (gradeFont) => store.parseLayout(JSON.stringify({
    name: 'Font', cols: 8, rows: 8, gradeFont, walls: [{ name: 'Cave', points: [[1, 1], [1, 5]] }]
  }));
  store.importLayout(fontGym('6B+'));
  store.load();
  assert.equal(store.gradeStyle(), 'font');
  assert.deepEqual(names(store.gradeList()), ['4', '5A', '5B', '5C', '6A', '6A+', '6B', '6B+']);
  assert.equal(store.layoutFile().gradeFont, '6B+');
  store.setGradeNumbers(9);
  assert.equal(store.gradeList().at(-1).name, '6C');
  store.setGradeNumbers(19);   // past 8A+
  assert.equal(store.gradeList().length, 9);
  const ids = store.gradeList().map((g) => g.id);
  store.setGradeStyle('number');
  assert.ok(store.gradeList().every((g) => !g.font));
  store.setGradeStyle('font');
  assert.deepEqual(store.gradeList().map((g) => g.id), ids);
  for (const bad of ['6D', '9A', 7]) assert.throws(() => fontGym(bad));
});

// --- Several gyms ---

const { BUILT_IN_GYMS } = await import('../js/gyms.js');
const builtIn = (id) => store.parseLayout(JSON.stringify(BUILT_IN_GYMS.find((g) => g.id === id)));
const colourHall = (name) => store.parseLayout(JSON.stringify({
  name, cols: 8, rows: 8, grades: [{ name: 'Red', color: '#ff0000' }, { name: 'Blue', color: '#0000ff' }], walls: [{ name: 'A', points: [[1, 1], [1, 5]] }]
}));
const log = (grade, date = localIso()) => {
  const g = store.gradeList().find((x) => x.name === grade);
  assert.ok(g, grade);
  return store.addSend({ date, gradeId: g.id, wallId: store.activeWalls()[0].id, x: 1, y: 1, result: 'sent' });
};
const gymOn = (date) => store.gymsOn(date)[0];
const planOn = (date) => store.gymPlan(gymOn(date));
const gymNames = () => store.gyms().map((g) => `${g.name} ${g.count}`);

test('each gym keeps its own grades, and going back continues its history', () => {
  store.importLayout(builtIn('rocktown'));
  const yellow = log('Yellow');
  store.importLayout(builtIn('boulder-monkeys'));
  const sixA = log('6A');
  store.load();
  assert.deepEqual(gymNames(), ['Boulder Monkeys Wien 1', 'RockTown Kaiserslautern 1']);
  assert.equal(store.gymOf(yellow), 'rocktown');
  assert.equal(store.gradeOf(yellow).name, 'Yellow');
  assert.equal(store.gradeOf(sixA).name, '6A');
  assert.deepEqual(names(store.gradeList('rocktown')), ['Blue', 'Green', 'Red', 'Yellow', 'Black', 'White']);
  assert.equal(store.usesNumbers('rocktown'), false);

  const back = store.importLayout(builtIn('rocktown'));
  const again = log('Yellow');
  store.load();
  assert.equal(again.gradeId, yellow.gradeId);
  assert.deepEqual(gymNames(), ['RockTown Kaiserslautern 2', 'Boulder Monkeys Wien 1']);
  assert.equal(store.gym.pastGyms.length, 1);
  store.removeSend(again.id);
  store.restoreLayout(back.previous);
  store.load();
  assert.deepEqual(gymNames(), ['Boulder Monkeys Wien 1', 'RockTown Kaiserslautern 1']);
});

test('the same colour at two gyms stays two difficulties', () => {
  store.importLayout(colourHall('One'));
  const one = log('Red');
  store.importLayout(colourHall('Two'));
  const red = store.gradeList()[0];
  assert.equal(store.colourSendCount('grades', red.id), 0);
  store.updateColour('grades', red.id, { name: 'Crimson' });
  assert.equal(store.gradeOf(one).name, 'Red');
  store.moveColourTo('grades', red.id, 1);
  assert.deepEqual(names(store.gradeList(store.gymOf(one))), ['Red', 'Blue']);
});

test('a gym left without a logged boulder leaves nothing behind', () => {
  store.importLayout(builtIn('rocktown'));
  store.importLayout(builtIn('boulder-monkeys'));
  assert.deepEqual(gymNames(), ['Boulder Monkeys Wien 0']);
});

/** What 0.16 wrote: no gym ids, and the used colours of earlier gyms in the current list. */
function asBefore017() {
  const { id, pastGyms = [], ...g } = JSON.parse(files.get(store.FILES.gym));
  const used = new Set(store.sends.map((s) => s.gradeId));
  g.grades = [...g.grades, ...pastGyms.flatMap((p) => p.grades.filter((x) => used.has(x.id)))];
  g.walls = g.walls.map(({ gymId, ...w }) => w);
  files.set(store.FILES.gym, JSON.stringify(g));
}

test('older files: walls of an earlier built-in gym are recognised, without writing anything', () => {
  store.importLayout(builtIn('rocktown'));
  const yellow = log('Yellow', '2026-12-01');
  store.importLayout(builtIn('boulder-monkeys'));
  log('6A');
  asBefore017();
  const text = files.get(store.FILES.gym);
  store.load();
  assert.equal(files.get(store.FILES.gym), text);
  assert.deepEqual(gymNames(), ['Boulder Monkeys Wien 1', 'RockTown Kaiserslautern 1']);
  assert.equal(store.gradeOf(yellow).name, 'Yellow');
  assert.equal(names(store.gradeList('rocktown')).indexOf('Yellow'), 3);
  assert.equal(store.gradeList('rocktown').length, 6);
  store.setGymName('My hall');   // the next change saves it
  store.load();
  assert.deepEqual(gymNames(), ['My hall 1', 'RockTown Kaiserslautern 1']);
});

test('older files: an unknown earlier gym is kept apart, and a gym that never changed stays whole', () => {
  store.importLayout(colourHall('Home'));
  const red = log('Red');
  store.importLayout(builtIn('boulder-monkeys'));
  asBefore017();
  store.load();
  assert.deepEqual(gymNames(), ['Boulder Monkeys Wien 0', 'Earlier gym 1']);
  assert.equal(store.gradeOf(red).name, 'Red');

  files.clear();
  store.load();
  store.importLayout(builtIn('rocktown'));
  log('Yellow');
  store.removeWall(store.activeWalls()[0].id);
  asBefore017();
  store.load();
  assert.deepEqual(gymNames(), ['RockTown Kaiserslautern 1']);
});

test('a day is read with the grades of the gym climbed at', () => {
  store.importLayout(builtIn('rocktown'));
  const yesterday = addDays(localIso(), -1);
  log('Yellow', yesterday);
  store.importLayout(builtIn('boulder-monkeys'));
  assert.equal(gymOn(yesterday), 'rocktown');
  assert.equal(gymOn(localIso()), 'boulder-monkeys');
  assert.equal(gymOn('2020-01-01'), 'rocktown');   // nothing logged: the gym whose walls that day shows
});

test('a gym can be left out of Progress and brought back', () => {
  assert.ok(store.isTracked('rocktown'));
  store.setTracked('rocktown', false);
  store.load();
  assert.equal(store.isTracked('rocktown'), false);
  assert.ok(store.isTracked('boulder-monkeys'));
  store.setTracked('rocktown', true);
  assert.ok(store.isTracked('rocktown'));
  files.set(store.FILES.settings, JSON.stringify({ version: 1, untracked: 'x' }));
  store.load();
  assert.ok(store.isTracked('rocktown'));
});

test('a past day is drawn on the floor plan of the gym climbed at', () => {
  const rocktown = BUILT_IN_GYMS.find((g) => g.id === 'rocktown');
  const monkeys = BUILT_IN_GYMS.find((g) => g.id === 'boulder-monkeys');
  const yesterday = addDays(localIso(), -1);
  store.importLayout(builtIn('rocktown'));
  log('Yellow', yesterday);
  store.importLayout(builtIn('boulder-monkeys'));
  store.load();
  assert.deepEqual(planOn(yesterday).outline, rocktown.outline);
  assert.equal(planOn(yesterday).rows, rocktown.rows);
  assert.equal(planOn(yesterday).name, rocktown.name);
  assert.deepEqual(planOn(localIso()).outline, monkeys.outline);

  // Kept by 0.17.0, without a plan: the built-in one steps in.
  const g = JSON.parse(files.get(store.FILES.gym));
  delete g.pastGyms[0].plan;
  files.set(store.FILES.gym, JSON.stringify(g));
  store.load();
  assert.deepEqual(planOn(yesterday).outline, rocktown.outline);
});

test('an uploaded gym keeps its plan, and the day of the change shows only the gym climbed at', () => {
  const changed = addDays(localIso(), -3);
  store.importLayout(store.parseLayout(JSON.stringify({
    name: 'Home', cols: 9, rows: 9, outline: [[0, 0], [9, 0], [9, 9]], walls: [{ name: 'A', points: [[1, 1], [1, 5]] }]
  })));
  const s = store.addSend({ date: changed, gradeId: null, wallId: store.activeWalls()[0].id, x: 1, y: 1, result: 'sent' });
  store.importLayout(builtIn('boulder-monkeys'));
  // As if the gym had been changed on that day, and climbed at the new one since.
  const g = JSON.parse(files.get(store.FILES.gym));
  g.walls = g.walls.map((w) => (w.id === s.wallId ? { ...w, removedOn: changed } : { ...w, addedOn: changed }));
  files.set(store.FILES.gym, JSON.stringify(g));
  store.load();
  assert.deepEqual(store.wallsOn(changed).map((w) => w.name), ['A']);
  assert.deepEqual(planOn(changed).outline, [[0, 0], [9, 0], [9, 9]]);
  // Days without boulders show the gym that was loaded then.
  assert.equal(planOn(addDays(changed, -1)).name, 'Home');
  assert.equal(planOn(addDays(changed, 1)).name, 'Boulder Monkeys Wien');
  assert.equal(store.wallsOn(addDays(changed, 1)).length, 11);
});

test('a day at two gyms can be shown with either, never with both', () => {
  const yesterday = addDays(localIso(), -1);
  store.importLayout(builtIn('rocktown'));
  log('Yellow', yesterday);
  log('Red');
  store.importLayout(builtIn('boulder-monkeys'));
  assert.deepEqual(store.gymsOn(yesterday), ['rocktown']);
  assert.deepEqual(store.gymsOn(localIso()), ['boulder-monkeys', 'rocktown']);
  assert.equal(store.wallsOn(localIso()).length, 11);
  assert.equal(store.wallsOn(localIso(), 'rocktown').length, 10);
  log('6A', yesterday);
  assert.deepEqual(store.gymsOn(yesterday), ['boulder-monkeys', 'rocktown']);
  assert.ok(store.wallsOn(yesterday).every((w) => !w.gymId));
  assert.ok(store.wallsOn(yesterday, 'rocktown').every((w) => w.gymId === 'rocktown'));
  assert.equal(store.gymName('rocktown'), 'RockTown Kaiserslautern');
});

const codes = (walls) => walls.map((w) => w.code).sort();
const allCodes = (id) => codes(BUILT_IN_GYMS.find((g) => g.id === id).walls);

test('an earlier gym keeps all its walls, and going back brings them and their boulders back', () => {
  store.importLayout(builtIn('rocktown'));
  const yellow = log('Yellow', addDays(localIso(), -1));
  const before = store.activeWalls().map((w) => w.id);
  store.importLayout(builtIn('boulder-monkeys'));
  assert.deepEqual(codes(store.wallsOn(yellow.date)), allCodes('rocktown'));
  log('6A');
  for (let i = 0; i < 3; i++) {
    const r = store.importLayout(builtIn('rocktown'));
    assert.equal(r.added, 0);
    store.load();
    assert.deepEqual(store.activeWalls().map((w) => w.id), before);
    assert.ok(store.wallsOn(localIso()).some((w) => w.id === yellow.wallId));
    assert.deepEqual(codes(store.wallsOn(localIso())), allCodes('rocktown'));
    assert.deepEqual(codes(store.wallsOn(localIso(), 'boulder-monkeys')), allCodes('boulder-monkeys'));
    store.importLayout(builtIn('boulder-monkeys'));
    assert.deepEqual(codes(store.wallsOn(localIso())), allCodes('boulder-monkeys'));
  }
  assert.equal(store.gym.walls.length, 21);
});

test('files from before 0.17.3: a built-in gym gets its dropped walls back, the same on every load', () => {
  store.importLayout(builtIn('rocktown'));
  const yellow = log('Yellow', addDays(localIso(), -1));
  store.importLayout(builtIn('boulder-monkeys'));
  const g = JSON.parse(files.get(store.FILES.gym));
  delete g.pastGyms[0].allWalls;
  g.walls = g.walls.filter((w) => !w.gymId || w.id === yellow.wallId);
  const text = JSON.stringify(g);
  files.set(store.FILES.gym, text);
  store.load();
  assert.equal(files.get(store.FILES.gym), text);
  assert.deepEqual(codes(store.wallsOn(yellow.date)), allCodes('rocktown'));
  const other = store.wallsOn(yellow.date).find((w) => w.id !== yellow.wallId);
  store.removeSend(store.addSend({ ...yellow, result: 'sent' }).id);
  assert.equal(files.get(store.FILES.gym), text);
  // Logging on a wall that came back saves it: a later layout may not have it.
  const late = store.addSend({ date: yellow.date, gradeId: yellow.gradeId, wallId: other.id, x: 1, y: 1, result: 'sent' });
  assert.ok(JSON.parse(files.get(store.FILES.gym)).walls.some((w) => w.id === other.id && w.gymId === 'rocktown'));
  store.load();
  assert.equal(store.gymOf(late), 'rocktown');
  store.setGymName('Mine');   // saved now, so nothing is added twice
  store.load();
  store.load();
  assert.deepEqual(codes(store.wallsOn(yellow.date)), allCodes('rocktown'));
});

test('a day without boulders shows the gym loaded then, also after going back', () => {
  const day = (n) => addDays(localIso(), -n);
  store.importLayout(builtIn('rocktown'));
  log('Yellow', day(20));
  store.importLayout(builtIn('boulder-monkeys'));
  log('6A', day(8));
  store.importLayout(builtIn('rocktown'));
  // As if Boulder Monkeys had been loaded from 10 to 5 days ago.
  const g = JSON.parse(files.get(store.FILES.gym));
  g.walls = g.walls.map((w) => (w.gymId ? { ...w, addedOn: day(10), removedOn: day(5) } : w));
  files.set(store.FILES.gym, JSON.stringify(g));
  store.load();
  assert.deepEqual([15, 7, 3].map((n) => gymOn(day(n))), ['rocktown', 'boulder-monkeys', 'rocktown']);
});

// --- Boulder Monkeys revision 3: the map upside down, Font grades instead of 1–9 ---

/** The layout as revision 2 had it. */
function monkeys2() {
  const { gradeFont, regraded, ...g } = structuredClone(BUILT_IN_GYMS.find((x) => x.id === 'boulder-monkeys'));
  const turn = ([x, y]) => [g.cols - x, g.rows - y];
  const shape = (s) => ({ ...s, points: s.points.map(turn), ...(s.labelPos ? { labelPos: turn(s.labelPos) } : {}) });
  return store.parseLayout(JSON.stringify({
    ...g, revision: 2, gradeNumbers: 9, outline: g.outline.map(turn), zones: g.zones.map(shape), walls: g.walls.map(shape)
  }));
}
const at = (id) => { const s = store.sends.find((x) => x.id === id); return [s.x, s.y]; };
/** A boulder on King Louie, graded 5, where revision 2 had it. */
const logOld = () => store.addSend({
  date: localIso(), gradeId: store.gradeList()[4].id, wallId: store.activeWalls().find((w) => w.code === 'KL').id, x: 28.03, y: 8.5, result: 'sent'
});

test('the turned map takes its boulders along, and Undo turns them back', () => {
  store.importLayout(monkeys2());
  const s = logOld();
  assert.deepEqual((({ added, reshaped, turned, removed }) => ({ added, reshaped, turned, removed }))(store.layoutUpdate(BUILT_IN_GYMS)),
    { added: 0, reshaped: 0, turned: true, removed: 0 });
  const r = store.importLayout(builtIn('boulder-monkeys'));
  store.load();
  assert.deepEqual(at(s.id), [15.97, 72.5]);
  assert.equal(r.reshaped, 0);
  assert.equal(store.layoutUpdate(BUILT_IN_GYMS), null);
  assert.equal(store.gradeStyle(), 'font');
  assert.equal(store.gradeOf(s).name, '5');   // keeps the grade it was logged with
  assert.equal(store.gradeList().length, 18);
  store.restoreLayout(r.previous);
  store.load();
  assert.deepEqual(at(s.id), [28.03, 8.5]);
  assert.equal(store.gradeStyle(), 'number');
  assert.equal(store.gradeList().length, 9);
});

test('going back to the turned gym turns its boulders, not those of the gym left', () => {
  store.importLayout(monkeys2());
  const s = logOld();
  store.importLayout(builtIn('rocktown'));
  const yellow = log('Yellow');
  const r = store.importLayout(builtIn('boulder-monkeys'));
  assert.deepEqual(at(s.id), [15.97, 72.5]);
  assert.deepEqual(at(yellow.id), [1, 1]);
  assert.equal(store.gradeStyle(), 'font');
  store.restoreLayout(r.previous);
  assert.deepEqual(at(s.id), [28.03, 8.5]);
});

test('a style chosen in Setup survives the change to Font grades, and later updates', () => {
  store.importLayout(monkeys2());
  store.setGradeStyle('colour');
  store.importLayout(builtIn('boulder-monkeys'));
  assert.equal(store.gradeStyle(), 'colour');
  store.setGradeStyle('number');
  store.importLayout(builtIn('boulder-monkeys'));
  assert.equal(store.gradeStyle(), 'number');
});
