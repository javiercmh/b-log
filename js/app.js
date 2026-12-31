// app.js — entry point: loads data, wires the three screens and the tab bar.

import * as store from './store.js';
import * as climb from './climb.js';
import * as progress from './progress.js';
import * as setup from './setup.js';
import { $, applyTheme } from './dom.js';
import { installBack, openDialogs, cancelDialog } from './back.js';

const screens = { climb, progress, setup };
let current = 'climb';

function show(name) {
  current = name;
  if (name !== 'climb') climb.leave();
  for (const tab of document.querySelectorAll('.tab')) {
    const active = tab.dataset.pane === name;
    tab.classList.toggle('active', active);
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  for (const pane of document.querySelectorAll('.pane')) pane.classList.toggle('active', pane.id === `pane-${name}`);
  if (name === 'setup') setup.openPage(null);
  else screens[name].render();
  window.scrollTo(0, 0);
}

function showDamaged() {
  const files = [...store.corrupt];
  $('damaged').hidden = files.length === 0;
  $('damaged').textContent = files.length
    ? `Could not read ${files.join(', ')}. B-log will not overwrite ${files.length === 1 ? 'it' : 'them'}; reopen B-log, or fix or delete the file in the App² editor.`
    : '';
}

store.load();
applyTheme(store.settings.theme);
showDamaged();

climb.init();
progress.init();
setup.init();

for (const tab of document.querySelectorAll('.tab')) tab.onclick = () => show(tab.dataset.pane);

// The floating tab bar hides while the on-screen keyboard is open. App² reports the keyboard on Android;
// elsewhere a clearly lower viewport at the same width means it is open.
let hostReportsKeyboard = false;
let fullHeight = window.visualViewport?.height || window.innerHeight;
let fullWidth = window.innerWidth;
window.addEventListener('app2:insets', (e) => {
  if (typeof e.detail?.imeVisible !== 'boolean') return;
  hostReportsKeyboard = true;
  document.body.classList.toggle('kb', e.detail.imeVisible);
});
function checkKeyboard() {
  if (hostReportsKeyboard) return;
  const height = window.visualViewport?.height || window.innerHeight;
  const turned = Math.abs(window.innerWidth - fullWidth) > 80;
  const open = !turned && fullHeight - height > 120 && Boolean(document.activeElement?.matches('input, textarea'));
  document.body.classList.toggle('kb', open);
  if (!open) { fullHeight = height; fullWidth = window.innerWidth; }
}
window.visualViewport?.addEventListener('resize', checkKeyboard);
window.addEventListener('resize', checkKeyboard);

window.addEventListener('app2:open-settings', () => {
  show('setup');
  setup.openPage('app');
});
if (window.app2OpenSettingsRequested) {
  window.app2OpenSettingsRequested = false;
  show('setup');
  setup.openPage('app');
}
$('go-setup').onclick = () => { show('setup'); setup.openAddGym(); };

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  climb.refreshToday();
  if (current !== 'climb') screens[current].render();
});

// A fresh install has nothing to log on yet, so it opens on Setup, where the gym is added.
show(store.hasGym() ? 'climb' : 'setup');

// Android Back: dialogs, then what is selected on Climb or the Setup sub-page, then Climb. Before a gym is added,
// Setup is the start screen, so Back closes the app there. The route sheet (#sheet) belongs to the Climb screen.
const topDialog = () => openDialogs().filter((dialog) => dialog.id !== 'sheet').at(-1);
const onSetupSubPage = () => current === 'setup' && setup.onSubPage();
installBack({
  isOpen: () => Boolean(topDialog() || onSetupSubPage() ||
    (current === 'climb' ? climb.canGoBack() : current !== 'setup' || store.hasGym())),
  closeTop() {
    const dialog = topDialog();
    if (dialog) cancelDialog(dialog);
    else if (current === 'climb') climb.goBack();
    else if (onSetupSubPage()) setup.openPage(null);
    else show('climb');
  }
});

setup.render();   // shows the Setup tab's dot when a built-in gym has a newer layout
