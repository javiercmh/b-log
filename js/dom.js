// dom.js — small DOM helpers shared by the screens: element lookup, builders and the toast.

import { hostSettings } from './bridge.js';

export const $ = (id) => document.getElementById(id);

/** Creates an element with properties/attributes and children. Text goes through textContent. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style') node.setAttribute('style', v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined) node.append(c);
  return node;
}

/** Creates an SVG element with attributes, inside `parent` if given. */
export function svg(name, attrs = {}, parent = null) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

let toastTimer = null;

/** Replaces alert(): a short message with an optional Undo action. */
export function toast(message, actionLabel = null, onAction = null) {
  $('toast-text').textContent = message;
  const action = $('toast-action');
  action.hidden = !actionLabel;
  if (actionLabel) action.textContent = actionLabel;
  action.onclick = () => {
    clearTimeout(toastTimer);
    $('toast').hidden = true;
    if (onAction) onAction();
  };
  $('toast').hidden = false;
  // Whatever sits above the toast (the map's Whole gym button) needs its height.
  document.body.style.setProperty('--toast-h', `${$('toast').offsetHeight}px`);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, actionLabel ? 5000 : 2600);
}

/** Runs a store mutation and reports its error as a toast. Returns true on success. */
export function attempt(fn) {
  try {
    fn();
    return true;
  } catch (err) {
    console.error(err);
    toast(err.message);
    return false;
  }
}

/** CSS background of a colour: split diagonally for a two-colour hold. */
export const paint = (c) => (c.color2 ? `linear-gradient(135deg, ${c.color} 50%, ${c.color2} 50%)` : c.color);

/** A grade's (or hold colour's) name standing on its own: a number needs the word. */
export const gradeLabel = (g) => (g.number && /^\d+$/.test(g.name) ? `Grade ${g.name}` : g.name);

/** A colour as a dot with its name below, or a number or Font grade in a neutral circle, to choose it. */
export function namedSwatch(colour, checked, onClick) {
  return h('button', {
    type: 'button',
    class: colour.number ? 'nsw num' : 'nsw',
    role: 'radio',
    'aria-checked': String(checked),
    'aria-label': gradeLabel(colour),
    onclick: onClick
  }, ...swatchParts(colour, colour.number && colour.name));
}

/** The same to read only, with the number of tops as a badge. In a row of `numbers`, "No rating" is a dash. */
export function countSwatch(colour, count, numbers = false) {
  return h('div', { class: numbers ? 'nsw num' : 'nsw', role: 'img', 'aria-label': `${gradeLabel(colour)}, ${count} topped` },
    ...swatchParts(colour, numbers ? (colour.number ? colour.name : '–') : null, count));
}

/** `inside`: what a neutral circle shows instead of the colour and the name below it. */
function swatchParts(colour, inside, badge = 0) {
  return [
    h('span', { class: String(inside || '').length > 2 ? 'nsw-dot long' : 'nsw-dot', ...(inside ? { text: String(inside) } : { style: `background:${paint(colour)}` }) },
      badge ? h('span', { class: 'count-badge', 'aria-hidden': 'true', text: String(badge) }) : null),
    inside ? null : h('span', { class: 'nsw-name', 'aria-hidden': 'true', text: colour.name })
  ];
}

/** 'system' follows the phone's light/dark mode; 'light' and 'dark' force it (see style.css). */
const THEME_MEDIA = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;
let activeThemeMode = 'system';
let themeMediaListening = false;

export function resolvedTheme(theme = activeThemeMode) {
  if (theme === 'light' || theme === 'dark') return theme;
  return THEME_MEDIA?.matches ? 'dark' : 'light';
}

export function applyTheme(theme) {
  activeThemeMode = theme === 'light' || theme === 'dark' ? theme : 'system';
  if (activeThemeMode === 'light' || activeThemeMode === 'dark') document.documentElement.dataset.theme = activeThemeMode;
  else delete document.documentElement.dataset.theme;
  if (!themeMediaListening && THEME_MEDIA?.addEventListener) {
    themeMediaListening = true;
    THEME_MEDIA.addEventListener('change', () => {
      if (activeThemeMode === 'system') hostSettings.syncTheme(resolvedTheme('system'), true);
    });
  }
  hostSettings.syncTheme(resolvedTheme(activeThemeMode), activeThemeMode === 'system');
}

/** A decorative line icon from one SVG path on a 24-unit grid. */
export function lineIcon(d) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'line-icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.appendChild(document.createElementNS(svg.namespaceURI, 'path')).setAttribute('d', d);
  return svg;
}
