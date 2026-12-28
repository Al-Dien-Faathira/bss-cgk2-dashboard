// Sign-in, page frame, navigation, session timer and data protection.
import { app, api, ask, html, $, $$, on, icon, toast, play, dialog, popover, closePopover, clearLayers, applyPrefs, setPref, transition, debounce, whenSignedOut, DEFAULT_PREFS, displayName, calm, day, time, today, stamp, plural, emptyState } from './core.js';
import { unpack, buildModel, scoped } from './model.js';
import { multiSelect, forgetTables } from './table.js';
import { timeline } from './timeline.js';
import * as pages from './pages.js';
import { settingsPage } from './settings.js';

const VERSION = 'V.1.0';
const CONFIDENTIAL = 'CONFIDENTIAL — For authorized project personnel only. Do not distribute.';
const admin = name => async el => (await import('./admin.js'))[name](el);
// three.js is large, so the 3D page loads only when it is opened.
const building = async (el, p) => (await import('./building3d.js')).building3d(el, p);

// key: [menu title, icon, page, needs published data]
const PAGES = {
  summary: ['Summary', 'summary', pages.summary, 1],
  'schedule/overview': ['Overview', 'overview', pages.overview, 1], 'schedule/timeline': ['Timeline', 'timeline', timeline, 1],
  daily: ['Daily activity', 'daily', pages.daily, 1], overall: ['Overall status', 'status', pages.overall, 1], vendors: ['Vendor status', 'vendor', pages.vendors, 1],
  scurve: ['S-curve', 'scurve', pages.scurve, 1], equipment: ['Equipment ID', 'equipment', pages.equipment, 1], issues: ['Issue log', 'issue', pages.issues, 0],
  building: ['3D Building', 'building', building, 0],
  settings: ['Settings', 'settings', settingsPage, 0],
  'admin/data': ['Data', 'file', admin('dataPage'), 0], 'admin/users': ['Users', 'user', admin('usersPage'), 0], 'admin/log': ['Activity log', 'clock', admin('logPage'), 0], 'admin/system': ['System settings', 'settings', admin('systemPage'), 0]
};
const GROUPS = { schedule: ['Cx schedule', 'schedule'], admin: ['Admin', 'admin'] };
// The commissioning reports sit together in one menu folder.
const PROGRESS = ['summary', 'schedule/overview', 'schedule/timeline', 'daily', 'overall', 'vendors', 'scurve', 'equipment', 'issues'];
// Equipment simulations are standalone pages in equipment-simulation/; they open in a new tab.
const SIMULATIONS = [
  ['mech', 'Mechanical', 'mech', [['Cooling Distribution Unit', 'equipment-simulation/mechanical/CDU-650kW-SoO.html'], ['Hybrid Cooling Tower', 'equipment-simulation/mechanical/HCT-HXV3-SoO.html'], ['Fan Wall Unit', 'equipment-simulation/mechanical/FWU-460kW-SoO.html']]],
  ['elec', 'Electrical', 'elec', [['Generator', 'equipment-simulation/electrical/GENSET-3512B-SoO.html']]],
  ['fire', 'Fire', 'fire', [['Pre Action System', 'equipment-simulation/fire/PreAction-SoO.html']]]
];
const allowed = key => Object.hasOwn(PAGES, key) && (!key.startsWith('admin/') || app.user.role === 'developer');
const logos = () => html`<span class="logos"><img class="de" src="assets/logo-de.png" alt="Digital Edge"><img class="on-light" src="assets/logo-cta.png" alt="Commtech Asia"><img class="on-dark" src="assets/logo-cta-white.png" alt="Commtech Asia"></span>`;
app.landingPages = () => Object.keys(PAGES).filter(k => !k.startsWith('admin/')).map(k => [k, (k.startsWith('schedule/') ? 'Cx schedule: ' : '') + PAGES[k][0]]);

/* ---------- Sign in ---------- */
/** Text that appears letter by letter. */
const letters = text => [...text].map((c, i) => html`<span aria-hidden="true" style="--i:${i}">${c}</span>`);

/** Loading screen between the sign-in button and the dashboard. */
let splash = null;
function openSplash() {
  splash = document.createElement('div');
  splash.className = 'login splash';
  splash.innerHTML = html`<div class="load-bars" aria-hidden="true">${[1, 2, 3, 4, 5].map(i => html`<i class="lv${i}"></i>`)}</div><p role="status">Signing in…</p>`;
  document.body.append(splash);
  $('#app').inert = true;
}
function greet() {
  if (!splash) return;
  splash.greeted = Date.now();
  $('p', splash).innerHTML = html`<span>Welcome, <b>${displayName()}</b></span>`;
}
async function closeSplash() {
  const s = splash;
  if (!s) return;
  // The greeting stays long enough to read, also when the data is ready at once.
  if (s.greeted) await new Promise(done => setTimeout(done, s.greeted + 1400 - Date.now()));
  splash = null;
  $('#app').inert = false;
  s.classList.add('leave');
  setTimeout(() => s.remove(), 350);
}

function loginPage(message = '') {
  document.title = 'GAIA1 CGK2 Data Center';
  $('#app').innerHTML = html`<main class="login"><form class="login-card">${logos()}
    <h1 class="letters" aria-label="GAIA1 CGK2">${letters('GAIA1 CGK2')}</h1><p class="soft"><b>Building Simulation System</b><br>Data Center Project Dashboard</p>
    ${message ? html`<p class="notice" role="status">${message}</p>` : ''}
    <label class="field">Username<input name="username" autocomplete="username" autocapitalize="none"></label>
    <label class="field">Password<input name="password" type="password" autocomplete="current-password"></label>
    <p class="form-error" role="alert"></p><button class="btn primary wide">Sign in</button>
    <p class="confidential">${CONFIDENTIAL}</p></form>
    <p class="credit"><span>Developed by</span><b>Dhiyaa Al Dien Faathira</b><span class="firm">Commtech Asia</span><small>${VERSION}</small></p></main>`;
  const form = $('form'), button = $('button', form), error = $('.form-error', form);
  form.username.focus();
  form.onsubmit = async e => {
    e.preventDefault();
    if (!form.username.value.trim() || !form.password.value) { error.textContent = 'Enter your username and password.'; return; }
    button.disabled = true; error.textContent = '';
    openSplash();
    try {
      const r = await api('login', { username: form.username.value.trim(), password: form.password.value });
      app.token = r.token;
      sessionStorage.setItem('bss-token', r.token);
      play('success');
      early = r.data ? Promise.resolve(r.data) : null;
      await start(r);
    } catch (err) { closeSplash(); error.textContent = err.message; play('error'); button.disabled = false; form.password.select(); }
  };
}

async function changePassword(forced) {
  const user = await dialog({
    title: forced ? 'Choose a new password' : 'Change password', locked: forced, actions: forced ? [['Save password', 'save', 'primary']] : [['Cancel', ''], ['Save password', 'save', 'primary']],
    body: html`${forced ? html`<p>You signed in with a temporary password. Choose your own to continue.</p>` : ''}<input type="hidden" autocomplete="username" value="${app.user.username}">
      <label class="field">Current password<input name="current" type="password" autocomplete="current-password"></label><label class="field">New password<input name="next" type="password" autocomplete="new-password"></label>
      <label class="field">Repeat new password<input name="again" type="password" autocomplete="new-password"></label><p class="note">At least ${app.settings.password_min} characters with upper case, lower case and a number.</p>`,
    onSubmit: d => { if (d.next !== d.again) throw new Error('The new passwords don’t match.'); return api('changePassword', { current: d.current, next: d.next }); }
  });
  if (user) { app.user = user; toast('Password changed'); }
  return user;
}
app.changePassword = changePassword;

async function start(r) {
  app.user = r.user; app.settings = r.settings;
  app.prefs = { ...DEFAULT_PREFS, ...r.preferences };
  app.disc = new Set(app.prefs.discipline ? [app.prefs.discipline] : []);
  app.vendor = new Set(app.prefs.vendor ? [app.prefs.vendor] : []);
  if (app.user.mustChangePassword) { closeSplash(); if (!await changePassword(true)) return; }
  greet();
  applyPrefs(); protect(); shell(); watchIdle();
  if (!allowed(location.hash.slice(2).split('?')[0])) history.replaceState(null, '', '#/' + (app.prefs.rememberPage && allowed(app.prefs.lastPage) ? app.prefs.lastPage : allowed(app.prefs.landing) ? app.prefs.landing : 'summary'));
  await load();
  await closeSplash();
  if (!app.user) return;
  if (!app.prefs.tourDone && app.model) tour();
}

async function signOut(message = '', tell = true, idle = false) {
  clearInterval(idleTimer);
  if (tell && app.token) await api('logout', { idle }).catch(() => {});
  app.user = null; app.token = ''; app.model = null; app.meta = null; app.kept = new Map();
  app.disc = new Set(); app.vendor = new Set();
  shownKey = '';
  clearLayers(); forgetTables();
  sessionStorage.removeItem('bss-token');
  loginPage(message);
}
whenSignedOut(message => { if (app.user) signOut(message, false); });

/* ---------- Data ---------- */
let early = null; // data request sent at a page refresh, while the session is still being checked
async function load(id) {
  const main = $('#page');
  main.innerHTML = html`<div class="cards three" role="status" aria-label="Loading data">${[1, 2, 3].map(() => html`<div class="card skeleton"></div>`)}</div><div class="card skeleton tall"></div>`;
  try {
    const first = !id && early;
    early = null;
    app.kept = new Map();
    const d = (first && await first) || await api('getData', id ? { id } : {});
    if (d.empty) { app.model = null; app.meta = null; } else {
      app.model = buildModel(await unpack(d.gz));
      const { gz, ...meta } = d;
      app.meta = meta;
      // Saved filters that no longer exist would hide everything.
      for (const [set, known] of [[app.disc, app.model.disciplines], [app.vendor, app.model.vendors]]) for (const v of set) if (!known.includes(v)) set.delete(v);
    }
    context(); banners(); render();
    // Prepare the slow parts now, so that every menu opens at once.
    ask('listSnapshotDates').catch(() => {});
    if (app.user.role === 'developer') import('./admin.js').then(a => a.warm()).catch(() => {});
  } catch (err) {
    if (!app.user) return;
    main.innerHTML = emptyState('Couldn’t load data', err.message, html`<button class="btn primary" id="retry">Try again</button>`);
    $('#retry').onclick = () => load(id);
  }
}
app.open = load;

/* ---------- Page frame ---------- */
function menu() {
  const keys = Object.keys(PAGES).filter(allowed);
  const link = k => html`<a href="#/${k}" data-page="${k}" data-tip="${PAGES[k][0]}">${icon(PAGES[k][1])}<span>${PAGES[k][0]}</span></a>`;
  const group = (g, title, ic, items) => html`<div class="nav-group" data-group="${g}"><button aria-expanded="false" data-tip="${title}">${icon(ic)}<span>${title}</span>${icon('down', 'caret')}</button><div class="sub"><div>${items}</div></div></div>`;
  const items = list => {
    const done = new Set();
    return list.map(k => {
      const [g, sub] = k.split('/');
      if (k === 'settings') return html`${group('links', 'Project links', 'links', '')}${link(k)}`;
      if (!sub) return link(k);
      if (done.has(g)) return '';
      done.add(g);
      return group(g, ...GROUPS[g], list.filter(x => x.startsWith(g + '/')).map(link));
    });
  };
  const sim = (name, url) => html`<a href="${url}" target="_blank" rel="noopener" data-tip="${name}: open in a new tab"><span>${name}</span></a>`;
  const sims = group('sim', 'Equipment Simulation', 'sim', SIMULATIONS.map(([g, title, ic, list]) => group('sim-' + g, title, ic,
    list.length ? list.map(([n, u]) => sim(n, u)) : html`<a aria-disabled="true" data-tip="${title}: no simulation yet"><span>No simulation yet</span></a>`)));
  return html`${group('progress', 'Cx Progress', 'progress', items(keys.filter(k => PROGRESS.includes(k))))}${sims}${items(keys.filter(k => !PROGRESS.includes(k)))}`;
}

/** Project links open directly from the menu, in a new tab. */
app.drawLinks = async () => {
  const list = await api('getLinks').catch(() => []), box = $('.nav-group[data-group=links] .sub > div');
  if (box) box.innerHTML = html`${list.map(l => l.url ? html`<a href="${l.url}" target="_blank" rel="noopener noreferrer" data-tip="${l.name}: open in a new tab">${icon('links')}<span>${l.name}</span></a>` : html`<a aria-disabled="true" data-tip="${l.name}: link not added yet">${icon('links')}<span>${l.name}</span></a>`)}`;
};

const brand = () => html`<div class="brand"><img class="app-logo" src="assets/icon.svg" alt=""><span class="app-text"><b>GAIA1 CGK2</b>Data Center Project</span>${logos()}</div>`;
function shell() {
  $('#app').innerHTML = html`<div class="shell ${app.prefs.collapsed ? 'collapsed' : ''}"><button class="skip" id="skip">Skip to content</button>
    <header class="top"><button class="btn icon" id="collapse" aria-label="Collapse or expand the menu" data-tip="Collapse or expand the menu">${icon('menu')}</button>${brand()}
      <div class="search"><label class="searchbox">${icon('search')}<input type="search" id="search" placeholder="Search equipment, vendor or activity" aria-label="Search the dashboard" autocomplete="off"><kbd>/</kbd></label><div class="results" hidden></div></div>
      <div class="place"><span>${icon('pin')}${app.settings.location}</span><span id="clock"></span></div>
      <button class="btn icon" id="theme"></button><button class="btn icon" id="sound"></button>
      <button class="btn" id="profile" aria-expanded="false" data-tip="Your account">${icon('user')}<span></span></button>
      <button class="btn icon" id="signout" aria-label="Sign out" data-tip="Sign out">${icon('out')}</button></header>
    <nav class="menu" aria-label="Main menu">${brand()}<div class="menu-list">${menu()}</div><p class="version">${VERSION}</p></nav>
    <div class="body"><div class="context"></div><div class="banners"></div><main id="page" tabindex="-1"></main>
      <footer><p class="made"><span>Developed by</span><b>Dhiyaa Al Dien Faathira</b><span>Commtech Asia</span></p><span>${CONFIDENTIAL}</span></footer></div>
    <nav class="bottom" aria-label="Quick menu">${[['summary', 'Summary'], ['schedule/overview', 'Schedule'], ['daily', 'Daily'], ['equipment', 'Equipment']].map(([k, t]) => html`<a href="#/${k}" data-page="${k}">${icon(PAGES[k][1])}<span>${t}</span></a>`)}<button id="more">${icon('menu')}<span>More</span></button></nav></div>`;
  headerToggles();
  $('#skip').onclick = () => { $('#page').focus({ preventScroll: true }); scrollTo(0, 0); };
  $('#collapse').onclick = () => setPref('collapsed', !app.prefs.collapsed);
  $('#more').onclick = () => $('.shell').classList.toggle('nav-open');
  $('#theme').onclick = () => { setPref('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); headerToggles(); };
  $('#sound').onclick = () => { setPref('sound', !app.prefs.sound); headerToggles(); };
  $('#signout').onclick = () => signOut();
  $('#profile').onclick = e => {
    const box = popover(e.currentTarget, html`<div class="who"><b>${displayName()}</b><span>${app.user.role === 'developer' ? 'Developer' : 'Viewer'}</span></div><button data-do="settings">${icon('settings')}Settings</button><button data-do="password">${icon('admin')}Change password</button><button data-do="tour">${icon('info')}Product tour</button>`, 'end');
    if (box) on(box, 'click', '[data-do]', (ev, b) => { closePopover(); ({ settings: () => app.go('settings'), password: () => changePassword(), tour })[b.dataset.do](); });
  };
  on($('.menu'), 'click', '.nav-group > button', (e, b) => {
    const open = b.parentNode.classList.toggle('open');
    b.setAttribute('aria-expanded', open);
    if (open) setTimeout(() => b.parentNode.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 210); // after the submenu has unfolded
  });
  on($('.menu'), 'click', 'a', () => $('.shell').classList.remove('nav-open'));
  searchBox();
  app.drawLinks();
  tick();
}
function headerToggles() {
  const dark = (app.prefs.theme === 'system' ? document.documentElement.dataset.theme : app.prefs.theme) !== 'light';
  const set = (id, i, t) => { const b = $(id); b.innerHTML = icon(i); b.dataset.tip = t; b.setAttribute('aria-label', t); };
  $('#profile span').textContent = app.prefs.displayName || app.user.name.split(' ')[0];
  set('#theme', dark ? 'sun' : 'moon', dark ? 'Use light theme' : 'Use dark theme');
  set('#sound', app.prefs.sound ? 'sound' : 'mute', app.prefs.sound ? 'Turn sound off' : 'Turn sound on');
}
app.headerToggles = headerToggles;
let clockTimer;
function tick() {
  clearTimeout(clockTimer);
  const c = $('#clock');
  if (!c) return;
  c.textContent = `${day(today())} ${time(Date.now())} WIB (UTC+7)`;
  protect();
  clockTimer = setTimeout(tick, 60000 - Date.now() % 60000 + 50);
}

/** Data date, and the discipline / vendor filter that applies to every menu. The filter sits in the page header. */
const filters = document.createElement('div');
filters.className = 'filters';
function context() {
  const box = $('.context'), m = app.model;
  if (!m) { box.innerHTML = ''; filters.innerHTML = ''; return; }
  const label = (set, one) => set.size ? `${one}: ${[...set].slice(0, 2).join(', ')}${set.size > 2 ? ' +' + (set.size - 2) : ''}` : 'All ' + one.toLowerCase() + 's';
  box.innerHTML = html`<button class="btn link" id="asof" aria-expanded="false" data-tip="View data as of another date">${icon('clock')}<span>Data as of <b>${day(m.date)}</b></span><span class="pub">Published ${stamp(app.meta.publishedAt)} by ${app.meta.publishedBy}</span>${icon('down')}</button>`;
  filters.innerHTML = html`<button class="btn ${app.disc.size ? 'on' : ''}" data-global="disc" aria-expanded="false" data-tip="Filter every menu by discipline">${icon('filter')}<span>${label(app.disc, 'Discipline')}</span></button>
    <button class="btn ${app.vendor.size ? 'on' : ''}" data-global="vendor" aria-expanded="false" data-tip="Filter every menu by vendor">${icon('filter')}<span>${label(app.vendor, 'Vendor')}</span></button>
    <button class="btn link" id="nofilter" ${app.disc.size + app.vendor.size ? '' : html`hidden`}>Clear</button>`;
  $$('[data-global]', filters).forEach(b => {
    b.onclick = () => {
      const k = b.dataset.global, chosen = app[k], counts = {};
      // The numbers follow every filter on the page except this one.
      app[k] = new Set();
      try { for (const e of (app.listed || scoped)()) counts[e[k]] = (counts[e[k]] || 0) + 1; } finally { app[k] = chosen; }
      multiSelect(b, (k === 'disc' ? m.disciplines : m.vendors).map(v => [v, v, counts[v] || 0]), chosen, set => {
        app[k] = set;
        b.classList.toggle('on', set.size > 0);
        $('span', b).textContent = label(set, k === 'disc' ? 'Discipline' : 'Vendor');
        $('#nofilter', filters).hidden = !(app.disc.size + app.vendor.size);
        render(true);
      });
    };
  });
  $('#nofilter', filters).onclick = () => { app.disc = new Set(); app.vendor = new Set(); context(); render(true); };
  $('#asof').onclick = async e => {
    const b = e.currentTarget;
    try {
      const list = await ask('listSnapshotDates');
      const p = popover(b, html`<p class="pop-title">View data as of</p>${list.map(s => html`<button data-id="${s.id}" aria-current="${s.id === app.meta.id}">${day(s.dataDate)}<small>${s.live ? 'Latest' : 'Published ' + stamp(s.publishedAt)}</small></button>`)}`);
      if (p) on(p, 'click', '[data-id]', (ev, x) => { closePopover(); if (x.dataset.id !== app.meta.id) load(x.dataset.id); });
    } catch (err) { toast(err.message, 'error'); }
  };
}

let fresh = false;
function banners() {
  const out = [], m = app.model;
  if (app.settings.announcement) out.push(['', app.settings.announcement]);
  if (m && !app.meta.live) out.push(['warn', `You are viewing data from ${day(m.date)}, not the latest data.`, 1]);
  else if (fresh) out.push(['', 'New data has been published', 1]);
  else if (m) { const age = today() - m.date; if (age > 1) out.push([age > 3 ? 'bad' : 'warn', `This data is ${plural(age, 'day')} old`]); }
  $('.banners').innerHTML = html`${out.map(([c, t, b]) => html`<p class="banner ${c}"><span>${t}</span>${b ? html`<button class="btn" data-latest>Show latest data</button>` : ''}</p>`)}`;
  $$('[data-latest]').forEach(b => { b.onclick = () => { fresh = false; load(); }; });
}

/* ---------- Navigation ---------- */
let params = null, shownKey = '';
app.go = (key, p) => { params = p || null; if (location.hash === '#/' + key) render(); else location.hash = '#/' + key; };
app.showEquipment = pages.equipmentPanel;
document.addEventListener('click', e => { const b = e.target.closest('[data-eq]'); if (b && app.model) pages.equipmentPanel(b.dataset.eq); });

function render(keep) {
  if (!app.user || !$('#page')) return;
  const [key, url] = location.hash.slice(2).split('?');
  if (!allowed(key)) { history.replaceState(null, '', '#/summary'); return render(); }
  const [title, , page, needsData] = PAGES[key], group = key.split('/')[0], p = { url, ...params };
  params = null;
  const draw = () => {
    const main = $('#page'), el = document.createElement('div'), tabs = GROUPS[group];
    el.className = 'page p-' + key.replace('/', '-');
    main.innerHTML = html`<div class="page-head"><h1>${tabs ? tabs[0] : title}</h1>${tabs ? html`<div class="tabs">${Object.keys(PAGES).filter(k => k.startsWith(group + '/')).map(k => html`<a href="#/${k}" ${k === key ? html`aria-current="page"` : ''}>${PAGES[k][0]}</a>`)}</div>` : ''}</div>`;
    main.append(el);
    $$('[data-page]').forEach(a => { if (a.dataset.page === key || (a.closest('.bottom') && a.dataset.page.split('/')[0] === group)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    // Open every folder that holds the current page.
    for (let g = $(`.menu a[data-page="${key}"]`)?.closest('.nav-group'); g; g = g.parentElement.closest('.nav-group')) { g.classList.add('open'); $('button', g).setAttribute('aria-expanded', 'true'); }
    if (needsData && !app.model) {
      const dev = app.user.role === 'developer';
      el.innerHTML = html`<section class="card">${emptyState('No data has been published yet', dev ? 'Upload the workbooks in Admin, Data. They are published at once.' : 'The dashboard fills in after the first data set is published.', dev ? html`<a class="btn primary" href="#/admin/data">Open Admin, Data</a>` : '')}</section>`;
      return;
    }
    const failed = err => {
      if (!app.user) return;
      console.error(err);
      el.innerHTML = html`<section class="card">${emptyState('Couldn’t load this page', err.message, html`<button class="btn primary" data-again>Try again</button>`)}</section>`;
      $('[data-again]', el).onclick = () => render();
    };
    app.listed = null; // a page with its own filters sets this: the items left after them, each with disc and vendor
    try { Promise.resolve(page(el, p)).catch(failed); } catch (err) { failed(err); }
    // The workbook has S-curves per discipline, not per vendor.
    main.classList.toggle('no-vendor', key === 'scurve');
    // Same place on every menu: these filters change the whole page, not one table.
    if (needsData) $('.page-head', main).append(filters);
  };
  if (shownKey === key) { const y = scrollY; draw(); if (keep === true) scrollTo(0, y); } else {
    clearLayers();
    const open = () => { draw(); scrollTo(0, 0); };
    splash ? open() : transition(open, 'page');
  }
  shownKey = key;
  if (app.prefs.rememberPage && app.prefs.lastPage !== key) setPref('lastPage', key);
}
addEventListener('hashchange', () => render());

/* ---------- Search ---------- */
function searchBox() {
  const input = $('#search'), box = $('.results');
  const find = () => {
    const q = input.value.trim().toLowerCase(), m = app.model;
    if (q.length < 2) { box.hidden = true; return; }
    const has = s => s.toLowerCase().includes(q), first = (list, f, n) => { const out = []; for (const x of list) if (f(x) && out.push(x) === n) break; return out; };
    const eq = m ? first(m.eq, e => has(e.id + ' ' + e.alias + ' ' + e.desc), 7) : [], ven = m ? first(m.vendors, has, 4) : [];
    const acts = m ? first(m.nodes, n => n.depth > 1 && !n.eq && n.start <= m.date + 182 && n.finish >= m.date && has(n.name), 4) : [];
    const menus = first(Object.keys(PAGES).filter(allowed), k => has(PAGES[k][0]), 3);
    const part = (title, list) => list.length ? html`<p>${title}</p>${list}` : '';
    box.innerHTML = html`${part('Equipment', eq.map(e => html`<button data-eq="${e.id}"><b>${e.id}</b><small>${e.desc}</small></button>`))}${part('Vendors', ven.map(v => html`<button data-v="${v}"><b>${v}</b></button>`))}
      ${part('Activities', acts.map(n => html`<button data-a="${n.i}"><b>${n.name}</b><small>${day(n.start)} to ${day(n.finish)}</small></button>`))}${part('Menus', menus.map(k => html`<button data-m="${k}"><b>${PAGES[k][0]}</b></button>`))}
      ${eq.length + ven.length + acts.length + menus.length ? '' : html`<p>No results for “${input.value}”</p>`}`;
    box.hidden = false;
  };
  input.addEventListener('input', debounce(find, 120));
  input.addEventListener('focus', find);
  $('.search').addEventListener('keydown', e => {
    const items = $$('button', box), i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { box.hidden = true; input.blur(); } else if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? items[i - 1] : input).focus(); } else if (e.key === 'Enter' && e.target === input) { e.preventDefault(); items[0]?.click(); }
  });
  on(box, 'click', 'button', (e, b) => {
    box.hidden = true;
    if (b.dataset.v) app.go('equipment', { filters: { vendor: [b.dataset.v] } });
    else if (b.dataset.m) app.go(b.dataset.m);
    else if (b.dataset.a) location.hash = '#/schedule/timeline?' + new URLSearchParams({ win: 6, by: 'name', q: app.model.nodes[b.dataset.a].name });
  });
}
document.addEventListener('pointerdown', e => { const r = $('.results'); if (r && !e.target.closest('.search')) r.hidden = true; });
document.addEventListener('keydown', e => { if (e.key === '/' && $('#search') && !e.target.closest('input, textarea, select, dialog')) { e.preventDefault(); $('#search').focus(); } });

/* ---------- Inactivity: shared between tabs through localStorage ---------- */
let idleTimer, warned = null, lastPing = 0;
const lastUsed = () => +localStorage.getItem('bss-active') || 0;
const used = () => { if (!warned && Date.now() - lastUsed() > 2000) localStorage.setItem('bss-active', Date.now()); };
['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'].forEach(t => addEventListener(t, used, { passive: true, capture: true }));
async function ping() {
  lastPing = Date.now();
  try {
    const r = await api('ping');
    app.settings = r.settings;
    fresh = !!(app.meta?.live && r.current !== app.meta.id);
    protect(); banners();
  } catch { /* the next action the user takes reports a lost connection */ }
}
function watchIdle() {
  clearInterval(idleTimer);
  localStorage.setItem('bss-active', Date.now());
  lastPing = Date.now();
  idleTimer = setInterval(() => {
    const idle = Date.now() - lastUsed(), left = app.settings.idle_minutes * 60000 - idle;
    if (left <= 0) return signOut(`You were signed out after ${app.settings.idle_minutes} minutes of inactivity.`, true, true);
    if (left <= 120000) {
      if (!warned) {
        warned = dialog({ title: 'Are you still there?', locked: true, body: html`<p>Your session will expire in <b id="left"></b> due to inactivity.</p>`, actions: [['Sign out', 'out'], ['Stay signed in', 'stay', 'primary']] });
        warned.then(r => { warned = null; if (!r) return; if (r.action === 'out') return signOut(); localStorage.setItem('bss-active', Date.now()); ping(); });
        play('notify');
      }
      const s = Math.ceil(left / 1000), t = $('#left');
      if (t) t.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    } else if (warned) $('#left')?.closest('dialog').finish(null); // another tab was used
    else if (Date.now() - lastPing > 300000 && idle < 300000) ping();
  }, 1000);
}

/* ---------- Copy protection ---------- */
function protect() {
  const s = app.settings;
  document.body.classList.toggle('no-copy', !!s.anti_copy);
  document.body.classList.toggle('no-print', !!s.block_print);
}
const mayCopy = e => !app.settings.anti_copy || e.target.closest?.('input, textarea, select, .can-copy');
// A file dropped outside the upload area would replace the page.
['dragover', 'drop'].forEach(t => document.addEventListener(t, e => { if (!e.target.closest?.('[data-drop]')) e.preventDefault(); }));
['contextmenu', 'copy', 'cut', 'dragstart'].forEach(t => document.addEventListener(t, e => { if (!mayCopy(e)) e.preventDefault(); }));
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if ((k === 'p' && app.settings.block_print) || (k === 's' && app.settings.anti_copy) || ((k === 'a' || k === 'c') && !mayCopy(e))) e.preventDefault();
});

/* ---------- Product tour ---------- */
async function tour() {
  const steps = [
    [innerWidth < 760 ? '.bottom' : '.menu', 'Menus', 'Cx Progress holds every commissioning report. Cx schedule inside it has two pages: Overview and Timeline. Equipment Simulation opens interactive equipment animations in a new tab. 3D Building shows the building and its equipment.'],
    ['.search', 'Search', 'Find equipment, vendors and activities from anywhere. Press / to start typing.'],
    ['.context', 'Data date', 'See which day the data is from, or open an earlier day.'],
    ['.filters', 'Filters', 'Show one discipline or vendor. The choice applies to every menu.'],
    ['#page .card', 'Open the details', 'Select a number to see the equipment behind it. Select an Equipment ID to see its schedule and history.']
  ].filter(s => $(s[0])?.getClientRects().length);
  for (let i = 0; i < steps.length; i++) {
    const [sel, title, text] = steps[i], target = $(sel);
    target?.classList.add('spot');
    const r = await dialog({ title, kind: 'tour', body: html`<p>${text}</p><p class="note">${i + 1} of ${steps.length}</p>`, actions: [['Skip tour', 'skip'], [i === steps.length - 1 ? 'Done' : 'Next', 'next', 'primary']] });
    target?.classList.remove('spot');
    if (r?.action !== 'next') break;
  }
  if (app.user) setPref('tourDone', true);
}

/* ---------- Start ---------- */
app.prefs = { ...DEFAULT_PREFS, theme: document.documentElement.dataset.theme };
applyPrefs();
if (app.token) early = api('getData').catch(() => null);
if (app.token) api('resume').then(start).catch(err => {
  if (app.user) return console.error(err);
  early = null;
  if (err.code === 'NETWORK') return loginPage(err.message);
  app.token = '';
  sessionStorage.removeItem('bss-token');
  loginPage();
});
else loginPage();
