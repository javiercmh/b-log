// setup.js — the Setup screen: a list of rows (this gym, all gyms, app) that each open a sub-page.
// Sub-pages: map & walls, difficulty (colours, numbers or Font grades), changing/uploading gyms, hold colours, app settings.
// With no gym loaded, "Your gym" is a single "Add your gym" card that opens the gym picker sheet.

import * as store from './store.js';
import { createMap, renderMapLegend, mapThumb } from './map.js';
import { $, h, toast, attempt, applyTheme, resolvedTheme, paint } from './dom.js';
import { save, share, hostSettings, updates } from './bridge.js';
import { BUILT_IN_GYMS } from './gyms.js';
import { createBackupDialog } from './backup.js';
import { createUpdates } from './updates.js';

const PAGES = {
  walls: { title: 'Map & walls', context: 'gym' },
  grades: { title: 'Difficulty', context: 'gym' },
  gyms: { title: 'Change gym', context: 'gym' },
  holds: { title: 'Hold colours', context: 'All gyms' },
  tracked: { title: 'Tracked gyms', context: 'All gyms' },
  app: { title: 'App settings', context: '' }
};
const THEME_LABEL = { system: 'System', light: 'Light', dark: 'Dark' };

let map = null;
let page = null;   // null = the list
let hasAvailableUpdate = false;
// Whether the host supplies only the file pickers, leaving the backup screen to this app.
let ownsBackup = false;

function themeOptions() {
  return { theme: resolvedTheme(store.settings.theme), followSystem: store.settings.theme === 'system' };
}

export function init() {
  map = createMap($('setup-map'), null);

  for (const row of document.querySelectorAll('#setup-home .set-row')) row.onclick = () => openPage(row.dataset.page);
  $('setup-back').onclick = () => openPage(null);
  $('gym-thumb').onclick = () => openPage('walls');

  $('gym-add').onclick = openAddGym;
  const sheet = $('gym-sheet');
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
  $('gym-sheet-upload').onclick = () => { sheet.close(); chooseLayoutFile(); };

  $('gym-name').onchange = (e) => {
    if (attempt(() => store.setGymName(e.target.value))) render();
  };
  $('gym-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

  $('layout-upload').onclick = chooseLayoutFile;
  $('layout-file').onchange = uploadLayout;
  $('layout-save').onclick = saveLayout;
  $('layout-share').onclick = shareLayout;
  $('layout-share').hidden = !share.available;

  for (const btn of document.querySelectorAll('[data-grade-style]')) {
    btn.onclick = () => { if (attempt(() => store.setGradeStyle(btn.dataset.gradeStyle))) render(); };
  }
  const step = (by) => () => { if (attempt(() => store.setGradeNumbers(store.gradeList().at(-1).number + by))) render(); };
  $('grade-less').onclick = step(-1);
  $('grade-more').onclick = step(1);

  for (const kind of Object.keys(LISTS)) {
    $(LISTS[kind].add).onclick = () => {
      let c = null;
      if (!attempt(() => { c = store.addColour(kind, 'New colour', '#a855f7'); })) return;
      renderColours(kind);
      const input = document.querySelector(`[data-colour-name="${c.id}"]`);
      if (input) { input.focus(); input.select(); }
    };
  }

  for (const btn of document.querySelectorAll('[data-theme-choice]')) {
    btn.onclick = () => {
      if (!attempt(() => store.setTheme(btn.dataset.themeChoice))) return;
      applyTheme(store.settings.theme);
      render();
    };
  }

  const backup = createBackupDialog({
    hostSettings, toast,
    classes: {
      sheet: 'sheet backup-sheet', sheetBody: 'sheet-body',
      dialog: 'sheet', body: 'sheet-body', actions: 'row', secondary: 'btn ghost', danger: 'btn danger'
    }
  });
  if (hostSettings.available) backup.report();
  $('btn-host-backup')?.addEventListener('click', () => {
    if (ownsBackup) backup.open();
    else hostSettings.openBackup(themeOptions()).catch((err) => toast(err.message));
  });
  const updateScreens = createUpdates({ updates, name: 'B-log', toast });
  updateScreens.start();
  updateScreens.attachPull({
    target: $('pane-climb'),
    enabled: () => store.settings.pullToCheckUpdates !== false && !store.corrupt.size,
    ignore: (node) => Boolean(node?.closest?.('.map-host'))
  });
  $('btn-host-updates')?.addEventListener('click', () => {
    updateScreens.open().catch((err) => toast(err.message));
  });
  $('pull-to-check-updates')?.addEventListener('change', (e) => {
    if (!attempt(() => store.setPullToCheckUpdates(e.target.checked))) {
      e.target.checked = store.settings.pullToCheckUpdates !== false;
    }
  });

  window.addEventListener('app2:settings', refreshHostControls);
  window.addEventListener('chimera:settings', refreshHostControls);
  window.addEventListener('app2:updates', refreshHostControls);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshHostControls();
  });
  refreshHostControls();
}

/** Opens a sub-page by name, or the list with null. Opening the Setup tab always shows the list. */
export function openPage(name) {
  page = name && PAGES[name] ? name : null;
  $('setup-home').hidden = page !== null;
  $('setup-page').hidden = page === null;
  for (const card of document.querySelectorAll('#setup-page [data-page]')) card.hidden = card.dataset.page !== page;
  if (page) {
    $('sub-title').textContent = PAGES[page].title;
    const ctx = PAGES[page].context;
    $('sub-context').textContent = ctx === 'gym' ? (store.gym.name || 'Your gym') : ctx;
  }
  render();
  if (page === 'app') refreshHostControls();
  window.scrollTo(0, 0);
}

/** Whether a sub-page is shown rather than the list. */
export function onSubPage() {
  return page !== null;
}

export async function refreshHostControls() {
  const section = $('host-app-section');
  const backupBtn = $('btn-host-backup');
  const updatesBtn = $('btn-host-updates');
  const updatesSub = $('host-updates-sub');
  const pullRow = $('pull-to-check-updates-row');
  const pullToggle = $('pull-to-check-updates');
  if (!section) return;

  let status = null;
  if (hostSettings.available) {
    status = await hostSettings.status().catch(() => null);
  }
  const showBackup = Boolean(status?.backup);
  ownsBackup = status?.dataBackup === true;
  const showUpdates = Boolean(updates.available);

  if (backupBtn) backupBtn.hidden = !showBackup;
  if (updatesBtn) updatesBtn.hidden = !showUpdates;
  if (pullRow) pullRow.hidden = !showUpdates;
  if (pullToggle) pullToggle.checked = store.settings.pullToCheckUpdates !== false;

  let updateInfo = null;
  if (showUpdates) {
    updateInfo = await updates.status().catch(() => null);
    if (updatesSub) {
      if (updateInfo?.availableVersion) updatesSub.textContent = `App update v${updateInfo.availableVersion} available`;
      else if (updateInfo?.hostAvailableVersion) updatesSub.textContent = `App² v${updateInfo.hostAvailableVersion} available`;
      else if (updateInfo?.version) updatesSub.textContent = `Version ${updateInfo.version}`;
      else updatesSub.textContent = 'Check for subapp or App² updates';
    }
  }

  hasAvailableUpdate = Boolean(updateInfo?.availableVersion || updateInfo?.hostAvailableVersion);
  const visibleRows = [backupBtn, updatesBtn, pullRow].filter((el) => el && !el.hidden);
  visibleRows.forEach((el, index) => { el.style.borderTop = index === 0 ? 'none' : ''; });
  section.hidden = visibleRows.length === 0;
  renderRowApp();
}

function renderRowApp() {
  const rowApp = $('row-app');
  if (!rowApp) return;
  const base = `Appearance: ${THEME_LABEL[store.settings.theme]}`;
  rowApp.textContent = hasAvailableUpdate ? `${base} · Update available` : base;
}

/** Opens the "Add a gym" sheet: the built-in gyms, plus uploading a layout file. */
export function openAddGym() {
  $('gym-picks').replaceChildren(...BUILT_IN_GYMS.map((g) => h('li', { class: 'gym-pick' },
    h('span', { class: 'gp-thumb' }, mapThumb(g)),
    h('span', { class: 'gp-main' },
      h('span', { class: 'gp-name', text: g.name }),
      h('span', { class: 'gp-sub', text: gymSummary(g) })),
    h('button', {
      class: 'btn primary sm', text: 'Add', 'aria-label': `Add ${g.name}`,
      onclick: () => { $('gym-sheet').close(); loadLayout(JSON.stringify(g)); }
    }))));
  $('gym-sheet').showModal();
}

/** "10 walls · 6 colours" for a built-in layout. */
function gymSummary(g) {
  const parts = [g.walls.length ? `${g.walls.length} wall${g.walls.length === 1 ? '' : 's'}` : 'Outline only'];
  if (g.gradeNumbers) parts.push(`grades 1–${g.gradeNumbers}`);
  else if (g.gradeFont) parts.push(`grades ${store.FONT_GRADES[0]}–${g.gradeFont}`);
  else if (g.grades?.length) parts.push(`${g.grades.length} colours`);
  return parts.join(' · ');
}

function chooseLayoutFile() {
  const input = $('layout-file');
  input.value = '';   // choosing the same file again must still fire `change`
  input.click();
}

// --- Layout updates ---

/** A newer revision of the built-in gym in use, or null. */
export function pendingUpdate() {
  return store.layoutUpdate(BUILT_IN_GYMS);
}

function updateText(u) {
  const parts = [];
  if (u.added) parts.push(`${u.added} new wall${u.added === 1 ? '' : 's'}`);
  if (u.reshaped) parts.push(`${u.reshaped} reshaped`);
  if (u.turned) parts.push('map turned');
  if (u.removed) parts.push(`${u.removed} removed`);
  return parts.length ? parts.join(' · ') : 'Your walls and history are kept';
}

function renderUpdate() {
  const u = pendingUpdate();
  $('update-slot').replaceChildren(...(u ? [h('div', { class: 'update-banner' },
    h('span', { class: 'ub-icon', 'aria-hidden': 'true', text: '↻' }),
    h('span', { class: 'ub-text' }, h('b', { text: `New ${u.layout.name} layout` }), h('span', { text: updateText(u) })),
    h('button', { class: 'btn primary sm', text: 'Update', onclick: () => loadLayout(JSON.stringify(u.layout)) }))] : []));
  document.querySelector('.tab[data-pane="setup"]').classList.toggle('has-dot', Boolean(u));
}

// --- Layout files ---

/** File name from the gym name: "RockTown Kaiserslautern" → rocktown-kaiserslautern-b-log-layout.json. */
function layoutName() {
  const slug = (store.gym.name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${slug ? `${slug}-` : ''}b-log-layout.json`;
}

function layoutText() {
  return JSON.stringify(store.layoutFile(), null, 2);
}

function checkHasLayout() {
  if (store.activeWalls().length || store.gym.outline) return true;
  toast('Load or upload a gym layout first.');
  return false;
}

async function saveLayout() {
  if (!checkHasLayout()) return;
  if (!save.available) {
    const url = URL.createObjectURL(new Blob([layoutText()], { type: 'application/json' }));
    h('a', { href: url, download: layoutName() }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  try {
    const r = await save.text({ name: layoutName(), mimeType: 'application/json', content: layoutText() });
    if (r && r.saved) toast(`Saved ${r.name || layoutName()}`);
  } catch (err) {
    console.error(err);
    toast(err.code === 'busy' || err.code === 'not_foreground' ? 'App² is busy. Try again in a moment.' : 'Could not save the file.');
  }
}

async function shareLayout() {
  if (!checkHasLayout()) return;
  try {
    await share.file({ name: layoutName(), mimeType: 'application/json', content: layoutText() });
  } catch (err) {
    console.error(err);
    toast(err.code === 'busy' || err.code === 'not_foreground' ? 'App² is busy. Try again in a moment.' : 'Could not share the file.');
  }
}

async function uploadLayout() {
  const file = $('layout-file').files?.[0];
  if (!file) return;
  if (file.size > 1024 * 1024) { toast('This file is too large for a layout.'); return; }
  let text;
  try { text = await file.text(); } catch { toast('Could not read the file.'); return; }
  loadLayout(text);
}

/** Validates a layout file's text and replaces the current layout with it, offering Undo. */
function loadLayout(text) {
  let layout;
  try { layout = store.parseLayout(text); } catch (err) { toast(err.message); return; }
  let r = null;
  if (!attempt(() => { r = store.importLayout(layout); })) return;
  render();
  const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const parts = [];
  if (r.kept) {
    if (r.added) parts.push(`${n(r.added, 'new wall')}`);
    if (r.reshaped) parts.push(`${r.reshaped} reshaped`);
    if (r.turned) parts.push('map turned');
  } else if (r.added) {
    parts.push(n(r.added, 'wall'));
  }
  if (r.retired) parts.push(`${n(r.retired, 'old wall')} kept for your history`);
  const name = layout.name || 'Layout';
  toast(`${r.kept ? `${name} updated` : `${name} loaded`}${parts.length ? ` · ${parts.join(' · ')}` : ''}`, 'Undo', () => {
    if (attempt(() => store.restoreLayout(r.previous))) render();
  });
}

// --- Rendering ---

const strip = (list) => h('span', { class: 'strip', 'aria-hidden': 'true' },
  ...list.map((c) => h('i', { style: `background:${paint(c)}` })));

export function render() {
  const walls = store.activeWalls();
  const grades = store.gradeList();
  const numbers = store.usesNumbers();
  const range = numbers ? `${grades[0].name}–${grades.at(-1).name}` : '';
  const hasGym = store.hasGym();
  $('gym-add').hidden = hasGym;
  $('gym-card').hidden = !hasGym;
  if (hasGym) {
    $('gym-thumb').replaceChildren(mapThumb({
      cols: store.gym.cols, rows: store.gym.rows, outline: store.gym.outline, zones: store.gym.zones, walls
    }));
  }
  if (document.activeElement !== $('gym-name')) $('gym-name').value = store.gym.name || '';
  $('gym-meta').textContent = `${walls.length} wall${walls.length === 1 ? '' : 's'} · ${
    numbers ? `grades ${range}` : `${grades.length} difficulty colours`}`;
  $('row-grades').replaceChildren(numbers ? `${store.gradeStyle() === 'font' ? 'Font' : 'Numbers'} ${range}` : h('span', { class: 'strip-scale' },
    h('span', { text: 'Easy' }), strip(grades), h('span', { text: 'Hard' })));
  $('row-grades').setAttribute('aria-label', `Easiest to hardest: ${grades.map((g) => g.name).join(', ')}`);
  $('row-holds').replaceChildren(strip(store.colours('holds')));
  $('row-holds').setAttribute('aria-label', store.colours('holds').map((c) => c.name).join(', '));
  const gyms = store.gyms();
  const on = gyms.filter((g) => store.isTracked(g.id)).length;
  // With one gym there is nothing to choose, unless it was turned off.
  $('row-tracked').hidden = gyms.length < 2 && on === gyms.length;
  $('row-tracked-sub').textContent = on === gyms.length ? 'All count in Progress' : `${on} of ${gyms.length} count in Progress`;
  renderRowApp();
  renderUpdate();

  if (page === 'walls') {
    map.render({
      cols: store.gym.cols, rows: store.gym.rows, outline: store.gym.outline, zones: store.gym.zones,
      walls, pins: [], label: 'Gym map preview'
    });
    renderMapLegend($('setup-legend'), { walls, zones: store.gym.zones });
  }
  if (page === 'gyms') renderBuiltIns();
  if (page === 'grades') renderDifficulty(grades, numbers);
  if (page === 'holds') renderColours('holds');
  if (page === 'tracked') renderTracked(gyms);
  if (page === 'app') {
    for (const btn of document.querySelectorAll('[data-theme-choice]')) {
      const on = btn.dataset.themeChoice === store.settings.theme;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    }
    const pullToggle = $('pull-to-check-updates');
    if (pullToggle) pullToggle.checked = store.settings.pullToCheckUpdates !== false;
  }
}

/** Colours, numbers or Font grades, and the list or the hardest grade that goes with it. */
function renderDifficulty(grades, numbers) {
  for (const btn of document.querySelectorAll('[data-grade-style]')) {
    const on = btn.dataset.gradeStyle === store.gradeStyle();
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-checked', String(on));
  }
  $('grade-numbers').hidden = !numbers;
  $('grade-colours').hidden = numbers;
  if (!numbers) { renderColours('grades'); return; }
  const top = grades.at(-1);
  const used = store.colourSendCount('grades', top.id) > 0;
  $('grade-top').textContent = top.name;
  $('grade-numbers-hint').textContent = top.font
    ? `For gyms that mark each boulder with its Font grade. ${grades[0].name} is the easiest.`
    : 'For gyms that mark each boulder with a number. 1 is the easiest.';
  $('grade-less').disabled = used || top.number === 1;
  $('grade-more').disabled = top.number >= store.hardestRank();
  $('grade-top-used').hidden = !used;
}

/** Which gyms count in Progress. */
function renderTracked(gyms) {
  const focused = document.activeElement?.dataset?.tracked;
  $('tracked-list').replaceChildren(...gyms.map((g) => h('li', {}, h('label', { class: 'switch-row' },
    h('span', { class: 'set-main' }, h('span', { class: 'name', text: g.name }),
      h('span', { class: 'set-sub', text: `${g.count} logged${g.current ? ' · current gym' : ''}` })),
    h('input', {
      type: 'checkbox', class: 'switch', role: 'switch', 'data-tracked': g.id, checked: store.isTracked(g.id),
      onchange: (e) => { attempt(() => store.setTracked(g.id, e.target.checked)); render(); }
    })))));
  if (focused) $('tracked-list').querySelector(`[data-tracked="${CSS.escape(focused)}"]`)?.focus();
}

function renderBuiltIns() {
  const update = pendingUpdate();
  $('builtin-gyms').replaceChildren(...BUILT_IN_GYMS.map((g) => {
    const inUse = store.hasGym() && store.isFromBuiltIn(g);
    const outdated = inUse && update && update.layout.id === g.id;
    return h('li', {},
      h('span', {}, h('span', { class: 'name', text: g.name }), ' ',
        h('span', { class: 'muted', text: `${g.walls.length ? `${g.walls.length} walls` : 'outline'}` })),
      inUse && !outdated
        ? h('span', { class: 'chip chip-ok', text: '✓ In use' })
        : h('button', {
          class: outdated ? 'btn primary' : 'btn ghost',
          text: outdated ? 'Update' : 'Load',
          'aria-label': `${outdated ? 'Update' : 'Load'} ${g.name}`,
          onclick: () => loadLayout(JSON.stringify(g))
        }));
  }));
}

// --- Colour lists (drag to reorder) ---

const LISTS = {
  // Grades are stored easiest → hardest in store.js, but shown hardest → easiest in Setup
  // (hardest at the top, like most gym boards).
  grades: { list: 'grade-list', add: 'grade-add', reverse: true },
  holds: { list: 'hold-list', add: 'hold-add', reverse: false }
};

/** Moves a colour shown at display position `from` to display position `to`. */
function moveShown(kind, id, to) {
  const n = store.colours(kind).length;
  const index = LISTS[kind].reverse ? n - 1 - to : to;
  return attempt(() => store.moveColourTo(kind, id, index));
}

function renderColours(kind) {
  const { list, reverse } = LISTS[kind];
  const items = reverse ? [...store.colours(kind)].reverse() : store.colours(kind);
  $(list).replaceChildren(...items.map((c, i) => {
    const used = store.colourSendCount(kind, c.id);
    const handle = h('button', {
      type: 'button',
      class: 'drag-handle',
      'aria-label': `Reorder ${c.name}. Drag, or use the arrow keys.`,
      onkeydown: (e) => {
        const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : null;
        if (to === null || to < 0 || to >= items.length) return;
        e.preventDefault();
        if (moveShown(kind, c.id, to)) {
          renderColours(kind);
          $(list).children[to]?.querySelector('.drag-handle')?.focus();
        }
      }
    }, ...Array.from({ length: 6 }, () => h('i')));
    const li = h('li', { class: 'drag-item' },
      handle,
      h('input', {
        type: 'color',
        value: c.color,
        'aria-label': `${c.name} colour`,
        onchange: (e) => { if (attempt(() => store.updateColour(kind, c.id, { color: e.target.value }))) render(); }
      }),
      secondColour(kind, c),
      h('input', {
        class: 'field',
        value: c.name,
        maxlength: '24',
        'data-colour-name': c.id,
        'aria-label': 'Colour name',
        onchange: (e) => {
          const name = e.target.value.trim();
          if (!name) { e.target.value = c.name; return; }
          attempt(() => store.updateColour(kind, c.id, { name }));
        }
      }),
      h('button', {
        class: 'icon-btn',
        'aria-label': `Delete ${c.name}`,
        title: used ? 'Used by logged boulders' : 'Delete',
        disabled: used > 0,
        text: '✕',
        onclick: () => { if (attempt(() => store.removeColour(kind, c.id))) renderColours(kind); }
      }));
    handle.addEventListener('pointerdown', (e) => startDrag(e, kind, li, c.id));
    return li;
  }));
}

/** A hold row's second colour: its picker, or "+" to add a two-colour copy of this one. */
function secondColour(kind, c) {
  if (kind !== 'holds') return null;
  if (c.color2) {
    return h('input', {
      type: 'color',
      value: c.color2,
      'data-second-of': c.id,
      'aria-label': `${c.name} second colour`,
      onchange: (e) => { if (attempt(() => store.setSecondColour(c.id, e.target.value))) render(); }
    });
  }
  return h('button', {
    type: 'button',
    class: 'add2',
    'aria-label': `Add a two-colour hold based on ${c.name}`,
    text: '+',
    onclick: () => {
      let added = null;
      if (!attempt(() => { added = store.addTwoTone(c.id); })) return;
      render();
      const input = $('hold-list').querySelector(`[data-second-of="${added.id}"]`);
      input.scrollIntoView({ block: 'center' });   // 'nearest' can leave it under the tab bar
      input.focus({ preventScroll: true });
    }
  });
}

/** Drags a row by its handle; the other rows slide out of the way and the order is saved on release. */
function startDrag(e, kind, li, id) {
  if (e.button !== undefined && e.button !== 0) return;
  e.preventDefault();
  const rows = [...li.parentElement.children];
  const from = rows.indexOf(li);
  const step = li.getBoundingClientRect().height + 4;
  const y0 = e.clientY;
  let to = from;
  li.classList.add('dragging');
  li.setPointerCapture(e.pointerId);
  const move = (ev) => {
    const dy = ev.clientY - y0;
    li.style.transform = `translateY(${dy}px)`;
    to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / step)));
    rows.forEach((r, i) => {
      if (r === li) return;
      const shift = from < to && i > from && i <= to ? -step : from > to && i < from && i >= to ? step : 0;
      r.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  };
  const end = () => {
    li.removeEventListener('pointermove', move);
    li.removeEventListener('pointerup', end);
    li.removeEventListener('pointercancel', end);
    if (to !== from) moveShown(kind, id, to);
    renderColours(kind);
    render();
  };
  li.addEventListener('pointermove', move);
  li.addEventListener('pointerup', end);
  li.addEventListener('pointercancel', end);
}
