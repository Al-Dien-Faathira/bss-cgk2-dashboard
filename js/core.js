// Shared building blocks: safe HTML, API calls, preferences, formatting, sound, tooltips, dialogs.
import { API_URL } from './config.js';

/* ---------- Safe HTML: every value is escaped unless it was itself made by html`` ---------- */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s).replace(/[&<>"']/g, c => ENT[c]);
const put = v => v === null || v === undefined || v === false ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : esc(v);
export const html = (parts, ...vals) => new Safe(parts.reduce((out, p, i) => out + put(vals[i - 1]) + p));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const on = (root, type, sel, fn) => root.addEventListener(type, e => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(e, t); });
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ---------- App state ---------- */
export const app = { token: sessionStorage.getItem('bss-token') || '', user: null, settings: {}, prefs: {}, model: null, meta: null, disc: new Set(), vendor: new Set(), kept: new Map() };

export const DEFAULT_PREFS = { theme: 'dark', textSize: 16, density: 'comfortable', reduceMotion: false, contrast: false, collapsed: false, sound: true, volume: 30, tooltips: true, landing: 'summary', rows: 50, rememberPage: false, lastPage: '', discipline: '', vendor: '', tourDone: false, broadcastTemplate: '', broadcastLevel: '' };

export const calm = () => app.prefs.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Runs a page change with a short cross-fade where the browser supports it. */
export function transition(change, kind) {
  if (!document.startViewTransition || calm() || document.hidden) return change();
  document.documentElement.dataset.change = kind;
  const t = document.startViewTransition(change);
  t.ready.catch(() => {}); // skipped by a newer transition
}
export function applyPrefs() {
  const p = app.prefs, root = document.documentElement;
  const theme = p.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : p.theme;
  const set = () => {
    root.dataset.theme = theme;
    root.dataset.density = p.density;
    root.dataset.contrast = p.contrast ? 'high' : '';
    root.dataset.motion = p.reduceMotion ? 'reduce' : '';
    root.style.fontSize = p.textSize + 'px';
    $('.shell')?.classList.toggle('collapsed', p.collapsed);
  };
  if (theme !== root.dataset.theme) transition(set, 'theme'); else set();
  localStorage.setItem('bss-theme', theme);
}

const pushPrefs = debounce(() => app.user && api('savePreferences', { preferences: app.prefs }).catch(() => toast('Couldn’t save your preferences', 'error')), 900);
/** The name the user chose to see; records keep the account name. */
export const displayName = () => app.prefs.displayName || app.user.name;
export function setPref(key, value) {
  app.prefs[key] = value;
  applyPrefs();
  pushPrefs();
}

/* ---------- API ---------- */
export class ApiError extends Error { constructor(m, code) { super(m); this.code = code; } }
let onSignedOut = () => {};
export const whenSignedOut = fn => { onSignedOut = fn; };

export async function api(action, payload = {}) {
  if (!API_URL) throw new ApiError('The API address is not set. Add it to js/config.js.', 'CONFIG');
  let out;
  try {
    const ua = navigator.userAgent;
    const device = (ua.match(/Edg|OPR|Firefox|Chrome|Safari/) || ['Browser'])[0].replace('Edg', 'Edge').replace('OPR', 'Opera') + ' on ' + (ua.match(/Windows|Android|iPhone|iPad|Mac OS|Linux/) || ['unknown device'])[0];
    const res = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: app.token, payload, client: { device, zone: Intl.DateTimeFormat().resolvedOptions().timeZone } }) });
    out = await res.json();
  } catch { throw new ApiError('Couldn’t reach the server. Check your connection and try again.', 'NETWORK'); }
  if (out.ok) return out.data;
  if (out.code === 'AUTH') onSignedOut(out.error);
  throw new ApiError(out.error, out.code);
}

/**
 * Reads something once and remembers the answer, because every request takes a few seconds.
 * again: ask the server anyway. Emptying app.kept (after a change, or at sign-out) forgets all answers.
 */
export function ask(action, payload = {}, again) {
  const key = action + JSON.stringify(payload), x = app.kept.get(key) || {};
  app.kept.set(key, x);
  if (x.data !== undefined && !again) return Promise.resolve(x.data);
  return x.busy ||= api(action, payload).then(d => x.data = d).finally(() => { x.busy = null; });
}
export const known = (action, payload = {}) => app.kept.get(action + JSON.stringify(payload))?.data;

/* ---------- Formatting. Dates are day numbers since 1970-01-01. ---------- */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = n => String(n).padStart(2, '0');
export const day = d => { if (d === null || d === undefined || d === '') return ''; const x = new Date(d * 864e5); return `${two(x.getUTCDate())}-${MON[x.getUTCMonth()]}-${x.getUTCFullYear()}`; };
export const dayShort = d => day(d).slice(0, 6);
export const monthName = d => { const x = new Date(d * 864e5); return MON[x.getUTCMonth()] + ' ' + x.getUTCFullYear(); };
const wib = ms => new Date(ms + 7 * 36e5);
export const time = ms => { const x = wib(ms); return two(x.getUTCHours()) + ':' + two(x.getUTCMinutes()); };
export const today = (ms = Date.now()) => Math.floor((ms + 7 * 36e5) / 864e5);
export const stamp = ms => ms ? day(today(ms)) + ' ' + time(ms) : '–';
export const pct = (f, sign) => f === null || f === undefined || isNaN(f) ? '–' : (sign && f > 0 ? '+' : '') + (f * 100).toFixed(1).replace('-', '−') + '%';
export const num = n => n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US');
export const plural = (n, word, many) => num(n) + ' ' + (n === 1 ? word : many || word + 's');

/* ---------- Icons (20px grid, drawn for this dashboard) ---------- */
const P = {
  summary: 'M3 16V9m5 7V4m5 12v-5m4 5V7', schedule: 'M3 5h9M6 10h8M9 15h8', overview: 'M3 4h6v5H3zM11 4h6v5h-6zM3 12h14v4H3z', timeline: 'M4 3v14M7 6h6M9 10h7M7 14h4',
  daily: 'M4 4h12v13H4zM4 8h12M7 2v4M13 2v4M7 12l2 2 4-4', status: 'M4 5h1M4 10h1M4 15h1M8 5h8M8 10h8M8 15h8', vendor: 'M3 17V8l5-3v12M8 17V3l9 4v10M2 17h16M12 10h1M12 13h1',
  scurve: 'M3 17c8 0 5-13 14-13', equipment: 'M4 3h12v14H4zM4 10h12M7 6.5h3M7 13.5h3M13 6.5h.1M13 13.5h.1', issue: 'M10 3l8 14H2zM10 8v4M10 14.6v.2',
  links: 'M8 12l4-4M9 6l2-2a3.5 3.5 0 015 5l-2 2M11 14l-2 2a3.5 3.5 0 01-5-5l2-2', settings: 'M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4',
  admin: 'M10 2l7 3v5c0 4-3 6.5-7 8-4-1.5-7-4-7-8V5zM7.5 10l2 2 3.5-4', search: 'M9 3a6 6 0 100 12A6 6 0 009 3zM13.5 13.5L18 18', menu: 'M3 5h14M3 10h14M3 15h14',
  sun: 'M10 6.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6L16 16M4 16l1.4-1.4M14.6 5.4L16 4', moon: 'M16.5 12A7 7 0 018 3.500a7 7 0 108.500 8.500z',
  sound: 'M3 8v4h3l4 3V5L6 8zM13 7.5a3.5 3.5 0 010 5M15 5a7 7 0 010 10', mute: 'M3 8v4h3l4 3V5L6 8zM13 8l4 4M17 8l-4 4', user: 'M10 3a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM3.5 17c.5-3.5 3-5 6.5-5s6 1.5 6.5 5',
  out: 'M8 3H4v14h4M9 10h8M14 7l3 3-3 3', down: 'M5 8l5 5 5-5', right: 'M8 5l5 5-5 5', left: 'M12 5l-5 5 5 5', close: 'M5 5l10 10M15 5L5 15', filter: 'M3 4h14l-5.5 6.5V16l-3 1v-6.5z',
  columns: 'M3 4h14v12H3zM8 4v12M12.5 4v12', file: 'M5 2h7l4 4v12H5zM12 2v4h4', upload: 'M10 13V3M6 7l4-4 4 4M4 13v4h12v-4', send: 'M3 10l14-7-5 14-2.5-5.5zM9.5 11.5L17 3', info: 'M10 2.5a7.5 7.5 0 100 15 7.5 7.5 0 000-15zM10 9v5M10 6.3v.2', check: 'M4 10.5l4 4 8-9',
  refresh: 'M16 6a7 7 0 10.8 6M16.5 2.5v4h-4', plus: 'M10 4v12M4 10h12', more: 'M5 10h.1M10 10h.1M15 10h.1', clock: 'M10 2.5a7.5 7.5 0 100 15 7.5 7.5 0 000-15zM10 6v4l3 2',
  pin: 'M10 18s-6-5.5-6-10a6 6 0 0112 0c0 4.5-6 10-6 10zM10 6a2 2 0 100 4 2 2 0 000-4z', target: 'M10 5a5 5 0 100 10 5 5 0 000-10zM10 2v5M10 13v5M2 10h5M13 10h5',
  progress: 'M3 5h5l2 2h7v9H3zM7 13l2-2 2 1.5L14 9', building: 'M10 2.5l7 3.5v8l-7 3.5-7-3.5v-8zM3 6l7 3.5L17 6M10 9.5v8', minus: 'M4 10h12',
  sim: 'M3 4h14v10H3zM7 17h6M10 14v3M8.5 6.5v5l4-2.5z', mech: 'M10 7a3 3 0 100 6 3 3 0 000-6zM10 2v3M10 15v3M2 10h3M15 10h3M4.3 4.3l2.1 2.1M13.6 13.6l2.1 2.1M4.3 15.7l2.1-2.1M13.6 6.4l2.1-2.1',
  elec: 'M11 2L4 11h5l-1 7 7-9h-5z', fire: 'M10 18a5 5 0 005-5c0-3-2-4.5-3-7-1 1.5-1.5 2.5-1.5 2.5S9.5 5 7 2.5C7 6 5 8.5 5 13a5 5 0 005 5zM10 18a2 2 0 002-2c0-1.5-1-2-2-3.5-1 1.5-2 2-2 3.5a2 2 0 002 2z',
  load: 'M3 3h6.500v14H3zM3 7.700h6.500M3 12.300h6.500M15.500 3l-3 7h5l-3 7', folder: 'M3 5h5l2 2h7v9H3z', edit: 'M4 16l.8-3.200L13 4.500l2.500 2.500-8.300 8.200zM11.500 6l2.500 2.500', eye: 'M2 10c2-3.500 4.600-5 8-5s6 1.500 8 5c-2 3.500-4.600 5-8 5s-6-1.500-8-5zM10 7.700a2.300 2.300 0 100 4.600 2.300 2.300 0 000-4.600z', hide: 'M2 10c2-3.500 4.600-5 8-5s6 1.500 8 5c-2 3.500-4.600 5-8 5s-6-1.500-8-5zM4 17L16 3',
  trash: 'M4 6h12M8 6V3.500h4V6M5.500 6l.7 11h7.600l.7-11', up: 'M5 12l5-5 5 5', grip: 'M7.500 5h.1M7.500 10h.1M7.500 15h.1M12.500 5h.1M12.500 10h.1M12.500 15h.1',
  fit: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4', shrink: 'M7 3v4H3M17 7h-4V3M13 17v-4h4M3 13h4v4', scan: 'M3 5h14v10H3zM7 5v10M13 5v10', list: 'M7 5.500h10M7 10h10M7 14.500h10M3.500 5.500h.1M3.500 10h.1M3.500 14.500h.1', download: 'M10 3v10M6 9l4 4 4-4M4 16h12', copy: 'M7 7h10v10H7zM13 7V3H3v10h4', top: 'M10 3l7 3.5-7 3.5-7-3.5zM3 10.5l7 3.5 7-3.5M3 14l7 3.5 7-3.5'
};
export const icon = (name, cls = '') => html`<svg class="ic ${cls}" viewBox="0 0 20 20" aria-hidden="true"><path d="${P[name] || ''}"/></svg>`;

/* ---------- Status badges: always icon + text ---------- */
const MARK = {
  empty: 'M6 1.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9z', half: 'M6 1.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9z', check: 'M2 6.5l2.8 2.8L10 3.5', alert: 'M6 1.5l5 9H1zM6 5v2.2M6 8.9v.1', none: 'M3 6h6'
};
const mark = k => html`<svg class="mk" viewBox="0 0 12 12" aria-hidden="true"><path d="${MARK[k]}"/>${k === 'half' ? html`<path class="f" d="M6 1.5a4.5 4.5 0 000 9z"/>` : ''}</svg>`;
const STATUS = { 0: ['idle', 'empty', 'Not started'], 1: ['active', 'half', 'In progress'], 2: ['done', 'check', 'Completed'], behind: ['active', 'half', 'In progress – behind schedule'], ontrack: ['good', 'half', 'In progress – on schedule'], overdue: ['bad', 'alert', 'Overdue'], none: ['idle', 'none', 'No Cx status'] };
export const statusText = s => STATUS[s][2];
export const statusMark = s => mark(STATUS[s][1]);
export const badge = (s, label) => html`<span class="badge ${STATUS[s][0]}">${statusMark(s)}${label || STATUS[s][2]}</span>`;
export const varianceTag = pts => pts === null || pts === undefined ? '–' : html`<span class="variance ${pts < 0 ? 'neg' : pts > 0 ? 'pos' : ''}">${pts > 0 ? '+' : ''}${Number(pts).toFixed(1).replace('-', '−')}%</span>`;
export const meter = (f, cls = '') => html`<span class="meter ${cls}"><i style="transform:scaleX(${Math.max(0, Math.min(1, f || 0))})"></i></span>`;

/* ---------- Sound: short tones, only after the first interaction ---------- */
let audio;
const TONES = { click: [[520, 0, .05]], toggle: [[420, 0, .05], [620, .05, .06]], success: [[523, 0, .07], [784, .07, .08]], error: [[240, 0, .08], [190, .07, .08]], notify: [[660, 0, .07], [660, .08, .07]] };
export function play(kind) {
  if (app.prefs.sound === false || !navigator.userActivation?.hasBeenActive) return;
  audio ||= new AudioContext();
  for (const [f, at, len] of TONES[kind]) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime((app.prefs.volume ?? 30) / 100 * .35, t + .008);
    g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + len);
  }
}
document.addEventListener('click', e => { const b = e.target.closest('button, a[href]'); if (b && !b.dataset.quiet) play(b.role === 'switch' ? 'toggle' : 'click'); });

/* ---------- Toast ---------- */
export function toast(message, kind = 'success') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.innerHTML = html`${icon(kind === 'error' ? 'issue' : 'check')}<span>${message}</span>`;
  $('#toasts').append(t);
  play(kind === 'error' ? 'error' : 'success');
  setTimeout(() => t.remove(), kind === 'error' ? 7000 : 4000);
}

/* ---------- Tooltip: hover 300ms, keyboard focus, long-press ---------- */
let tip, tipTimer;
function showTip(el) {
  if (!el.isConnected || (app.prefs.tooltips === false && !el.dataset.tipAlways)) return;
  hideTip();
  tip = document.createElement('div');
  tip.className = 'tip'; tip.setAttribute('role', 'tooltip');
  tip.textContent = el.dataset.tip;
  if (el.dataset.key) tip.append(Object.assign(document.createElement('kbd'), { textContent: el.dataset.key }));
  ($('dialog[open]') || document.body).append(tip);
  place(tip, el.getBoundingClientRect(), 8);
}
export function hideTip() { clearTimeout(tipTimer); tip?.remove(); tip = null; }
export function place(box, r, gap = 6, align = 'center') {
  const b = box.getBoundingClientRect();
  const x = align === 'center' ? r.left + r.width / 2 - b.width / 2 : align === 'end' ? r.right - b.width : r.left;
  const y = r.bottom + gap + b.height < innerHeight - 4 ? r.bottom + gap : Math.max(4, r.top - b.height - gap);
  box.style.left = Math.max(6, Math.min(innerWidth - b.width - 6, x)) + 'px';
  box.style.top = y + 'px';
}
document.addEventListener('pointerover', e => { const t = e.target.closest?.('[data-tip]'); clearTimeout(tipTimer); if (!t) return hideTip(); if (e.pointerType !== 'touch') tipTimer = setTimeout(() => showTip(t), 300); });
document.addEventListener('pointerdown', e => { hideTip(); const t = e.target.closest?.('[data-tip]'); if (t && e.pointerType === 'touch') tipTimer = setTimeout(() => showTip(t), 500); });
document.addEventListener('pointerup', () => clearTimeout(tipTimer));
document.addEventListener('focusin', e => { const t = e.target.closest?.('[data-tip]'); if (t && e.target.matches(':focus-visible')) showTip(t); });
document.addEventListener('focusout', hideTip);
addEventListener('scroll', hideTip, true);

/* ---------- Popover, dialog, side panel ---------- */
let popDone;
export function closePopover() { const f = popDone; popDone = null; f?.(); }
/** The button of the open popover was drawn again: find(old) returns the new one. */
export function reanchor(find) { const old = popDone?.anchor; if (old && !old.isConnected) { const b = find(old); if (b) popDone.move(b); } }
export function popover(anchor, content, align = 'start') {
  const again = popDone?.anchor === anchor;
  closePopover();
  if (again) return null;
  const box = document.createElement('div');
  box.className = 'popover'; box.innerHTML = content;
  $('#layer').append(box);
  // Stays at its button when the page behind it scrolls or is drawn again.
  const follow = () => { if (anchor.isConnected) place(box, anchor.getBoundingClientRect(), 6, align); };
  const scrolled = e => { if (!box.contains(e.target)) follow(); };
  follow();
  addEventListener('scroll', scrolled, true); addEventListener('resize', follow);
  box.addEventListener('input', () => requestAnimationFrame(follow));
  anchor.setAttribute('aria-expanded', 'true');
  const away = e => { if (!box.contains(e.target) && !anchor.contains(e.target)) closePopover(); };
  const key = e => { if (e.key === 'Escape') { closePopover(); anchor.focus(); } };
  setTimeout(() => document.addEventListener('pointerdown', away));
  document.addEventListener('keydown', key);
  popDone = () => { removeEventListener('scroll', scrolled, true); removeEventListener('resize', follow); box.remove(); anchor.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  popDone.anchor = anchor;
  popDone.move = b => { anchor = popDone.anchor = b; b.setAttribute('aria-expanded', 'true'); follow(); };
  $('input, button', box)?.focus({ preventScroll: true });
  return box;
}

/**
 * Opens a modal dialog and resolves with the form data, or null when it is cancelled.
 * actions: [label, value, class]; an empty value is a cancel button. onSubmit may throw to show an error.
 */
export function dialog({ title, body, actions = [['Close', '']], kind = '', onSubmit, locked }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'dialog ' + kind;
    d.innerHTML = html`<form method="dialog" novalidate><header><h2>${title}</h2>${locked ? '' : html`<button type="button" class="btn icon" data-x aria-label="Close">${icon('close')}</button>`}</header>
      <div class="dialog-body">${body}</div><p class="form-error" role="alert"></p>
      <footer>${actions.map(([label, value, cls]) => value ? html`<button class="btn ${cls || ''}" value="${value}">${label}</button>` : html`<button type="button" class="btn" data-x>${label}</button>`)}</footer></form>`;
    $('#layer').append(d);
    const done = v => { if (d.open) d.close(); d.remove(); resolve(v); };
    d.finish = done;
    d.addEventListener('cancel', e => { e.preventDefault(); if (!locked) done(null); });
    on(d, 'click', '[data-x]', () => done(null));
    $('form', d).addEventListener('submit', async e => {
      e.preventDefault();
      const data = { ...Object.fromEntries(new FormData(e.target)), action: e.submitter?.value || '' };
      if (!onSubmit) return done(data);
      const buttons = $$('footer button', d);
      buttons.forEach(b => { b.disabled = true; });
      try { done(await onSubmit(data) ?? data); } catch (err) { $('.form-error', d).textContent = err.message; play('error'); }
      buttons.forEach(b => { b.disabled = false; });
    });
    d.showModal();
    ($('input:not([type=hidden]), textarea, select', d) || $('footer button:last-child', d))?.focus();
  });
}
export const confirmBox = (title, text, label = 'Confirm', cls = 'primary') => dialog({ title, body: html`<p>${text}</p>`, actions: [['Cancel', ''], [label, 'yes', cls]] }).then(Boolean);

let closeSide = () => {};
export function sidePanel(title, body) {
  closeSide();
  const p = document.createElement('aside'), back = document.activeElement;
  p.className = 'side'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', title); p.tabIndex = -1;
  p.innerHTML = html`<header><h2>${title}</h2><button class="btn icon" data-x data-tip="Close" aria-label="Close">${icon('close')}</button></header><div class="side-body">${body}</div>`;
  $('#layer').append(p);
  p.focus();
  const key = e => { if (e.key === 'Escape' && !$('dialog[open]')) closeSide(); };
  const away = e => { if (!e.target.closest('.side, dialog, .popover, .tip, [data-eq]')) closeSide(); };
  closeSide = () => { closeSide = () => {}; p.remove(); document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', away); if (back?.isConnected) back.focus({ preventScroll: true }); };
  $('[data-x]', p).onclick = () => closeSide();
  document.addEventListener('keydown', key);
  document.addEventListener('pointerdown', away);
  return p;
}
export function clearLayers() { closePopover(); closeSide(); hideTip(); $$('#layer > *').forEach(x => x.finish ? x.finish(null) : x.remove()); }

/** Small (i) button that explains a term. */
export const info = text => html`<button type="button" class="info" data-quiet="1" data-tip-always="1" data-tip="${text}" aria-label="${text}">${icon('info')}</button>`;
/** On small screens each table row becomes a card, so every cell needs the name of its column. */
export function cardRows(root) {
  for (const t of $$('table:not(.data, .by-level)', root)) {
    const [top, sub] = t.tHead.rows, text = x => x.textContent.trim();
    const names = sub ? [text(top.cells[0]), ...[...top.cells].slice(1).flatMap(g => Array(g.colSpan).fill(text(g))).map((g, i) => g + ' ' + text(sub.cells[i]).replace(/^[A-Z][a-z]/, m => m.toLowerCase()))] : [...top.cells].map(text);
    for (const row of t.tBodies[0].rows) [...row.cells].forEach((x, i) => { x.dataset.label = names[i] || ''; });
    t.classList.add('flow');
  }
}
export const emptyState = (title, text, action) => html`<div class="empty"><h3>${title}</h3><p>${text}</p>${action}</div>`;
