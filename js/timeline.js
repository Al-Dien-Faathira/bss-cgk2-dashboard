// Cx schedule timeline: the Commissioning group of the Cx Schedule as a Gantt chart.
// Rows are drawn only while visible, so thousands of activities stay smooth.
import { app, html, $, $$, on, icon, day, dayShort, monthName, pct, num, plural, statusText, statusMark, debounce, info, emptyState, toast } from './core.js';
import { LEVELS } from './model.js';
import { multiSelect, sourceButton } from './table.js';

// Days shown after the data date. 'all' is the whole schedule, from its first start to its last finish; it is set when the page opens.
const WINDOWS = { 1: 30, 3: 91, 6: 182, all: 182 }, WIN_NAMES = { 1: '1M', 3: '3M', 6: '6M', all: 'All' }, STATES = [0, 'ontrack', 'behind', 'overdue', 2, 'none'], FIELDS = [['all', 'All fields'], ['id', 'Equipment ID'], ['system', 'System'], ['name', 'Activity name'], ['disc', 'Discipline']];
const ROW = 30, HEAD = 50;
const COLS = [['name', 'Activity or Equipment ID', 370], ['desc', 'Description', 150], ['system', 'System', 80], ['start', 'Start', 98], ['finish', 'Finish', 98], ['pct', '% Complete', 92], ['status', 'Status', 112]];

const nextMonth = d => { const x = new Date(d * 864e5); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 1) / 864e5; };

const inHeader = n => (!app.disc.size || app.disc.has(n.disc)) && (!app.vendor.size || (n.eq && app.vendor.has(n.eq.vendor)));

export function timeline(el, params) {
  const m = app.model, date = m.date, nodes = m.nodes, url = new URLSearchParams(params?.url || '');
  const first = nodes.reduce((a, n) => n.leaf && n.start !== null && n.start < a ? n.start : a, date);
  WINDOWS.all = Math.max(30, ...nodes.filter(n => n.leaf && n.finish !== null).map(n => n.finish - date + 1));
  if (!nodes.length) { el.innerHTML = html`<section class="card">${emptyState('No schedule published', 'Upload the Cx Schedule workbook to the Inbox, or in Admin, Data.')}</section>`; return; }
  const list = k => new Set((url.get(k) || '').split('|').filter(Boolean));
  const f = { level: new Set([...list('level')].map(Number)), system: list('system'), status: new Set([...list('status')].map(s => /^\d$/.test(s) ? +s : s)), win: WINDOWS[url.get('win')] ? url.get('win') : 'all', q: url.get('q') || '', by: url.get('by') || 'all' };
  // Starts with one bar per Cx level, so the whole schedule fits on the screen. A filter opens the levels it leaves.
  const open = new Set(), width = Object.fromEntries(COLS.map(c => [c[0], c[2]]));
  const unfold = () => { for (const n of nodes) if (!n.leaf && n.depth < 2 && (!f.level.size || f.level.has(n.level))) open.add(n.i); };
  if (f.level.size + f.system.size + f.status.size) unfold();
  const holidays = new Set((app.settings.holidays || '').split(/[\s,;]+/).map(s => Date.parse(s) / 864e5)), leaves = nodes.filter(n => n.leaf).length;
  const phone = () => innerWidth < 760;

  // Every group gets the statuses of its lines, inside the header filters.
  for (const n of nodes) n.mix = n.leaf ? null : {};
  for (const n of nodes) if (n.leaf && inHeader(n)) for (let p = n.up; p; p = p.up) p.mix[n.status] = (p.mix[n.status] || 0) + 1;
  const MIX = [2, 'ontrack', 'behind', 'overdue', 0, 'none'];
  for (const n of nodes) if (n.mix) {
    const has = MIX.filter(s => n.mix[s]), sum = has.reduce((a, s) => a + n.mix[s], 0);
    n.status = has.length === 1 ? has[0] : n.mix.overdue || n.mix.behind ? 'behind' : n.mix[2] || n.mix.ontrack ? 'ontrack' : 0;
    let at = 0;
    // Overdue also gets stripes, because red and green look alike to colour-blind users.
    const late = (n.mix.overdue || 0) / sum * 100, start = has.slice(0, Math.max(0, has.indexOf('overdue'))).reduce((a, s) => a + n.mix[s], 0) / sum * 100;
    n.hatch = late ? `repeating-linear-gradient(135deg,var(--hatch) 0 2px,transparent 2px 6px) ${late > 99.9 ? 0 : start / (100 - late) * 100}% 0/${late}% 100% no-repeat,` : '';
    n.fill = has.map(s => { const a = at; at += n.mix[s] / sum * 100; return `var(--s-${s}) ${a}% ${at}%`; }).join(',');
  }
  const top = LEVELS.map((_, i) => nodes.find(n => n.depth === 0 && n.level === i)?.status ?? 'none');
  const dot = (s, on, no) => html`<i class="dot s-${s ?? 'none'} ${on ? 'on' : ''} ${no ? 'no' : ''}">${no}</i>`;
  const steps = n => n.eq && !phone() ? n.eq.steps.map((s, i) => i > 2 ? top[i] : s) : null;
  const dots = n => { const s = steps(n); return html`<span class="dots" data-tip="${s ? s.map((x, i) => LEVELS[i] + ': ' + (x === null ? 'No line in the schedule' : statusText(x))).join(' · ') : statusText(n.status)}">${s ? s.map((x, i) => dot(x, i === n.level, i + 1)) : dot(n.status)}</span>`; };

  el.innerHTML = html`<div class="toolbar gantt-tools">
      <div class="level-chips" role="group" aria-label="Cx level">${LEVELS.map((l, i) => html`<button class="lv${i + 1}" data-level="${i}" aria-pressed="false" data-tip="${m.levels[i].name}: ${statusText(top[i])}">${dot(top[i])}${l}</button>`)}</div>
      <button class="btn" data-pick="system" aria-expanded="false">System${icon('down')}</button><button class="btn" data-pick="status" aria-expanded="false">Status${icon('down')}</button>
      <div class="seg" role="group" aria-label="Time window">${Object.keys(WINDOWS).map(w => html`<button data-win="${w}" data-tip="${w === 'all' ? 'The whole schedule, from the first start to the last finish' : `Next ${plural(+w, 'month')} from the data date`}">${WIN_NAMES[w]}</button>`)}</div>
      <button class="btn" data-cols></button>
      <label class="searchbox">${icon('search')}<select data-by aria-label="Search by">${FIELDS.map(([k, v]) => html`<option value="${k}" ${k === f.by ? html`selected` : ''}>${v}</option>`)}</select><input type="search" placeholder="Search activities" aria-label="Search activities" value="${f.q}"></label>
      <span class="tool-end"><button class="btn" data-exp="1">Expand all</button><button class="btn" data-exp="0">Collapse all</button>
      <button class="btn" data-jump data-tip="Scroll to the data date">${icon('target')}Data date</button>${sourceButton('schedule')}</span></div>
    <div class="chips"></div>
    <div class="legend gantt-legend"><span><b>Circles 1 to 5</b> CxL1 to CxL3 of that equipment, CxL4 and CxL5 of the whole level</span>${STATES.map(s => html`<span>${dot(s)}${statusText(s)}</span>`)}${info('The ring marks the level of that row. A group bar shows the share of each status. Filled part of a bar is complete. « means the activity started before the visible dates. No Cx status means no progress has been reported for that line. CxL1 to CxL3 dates come from the Daily Cx Work Summary, CxL4 and CxL5 dates from the Cx Schedule.')}</div>
    <div class="gantt" tabindex="0" role="region" aria-label="Cx schedule timeline"><div class="gantt-in"><div class="gantt-head"></div><div class="gantt-grid"></div><div class="gantt-rows"></div></div></div><p class="pager" id="count"></p>`;
  const box = $('.gantt', el), inner = $('.gantt-in', el), rowsEl = $('.gantt-rows', el);
  let shown = [], wide = innerWidth >= 1800, px = 24, from = date, days = 30, left = 0, hits = 0;

  const text = n => ({ all: [n.name, n.alias, n.eq?.desc, n.system, n.disc].join(' '), id: n.eq ? n.name + ' ' + n.alias : '', system: n.system, name: n.name, disc: n.disc })[f.by].toLowerCase();
  /** Activities left after every filter. */
  const matches = () => {
    const to = date + WINDOWS[f.win], q = f.q.trim().toLowerCase();
    return nodes.filter(n => n.leaf && n.start !== null
      && (!f.level.size || f.level.has(n.level)) && (!f.system.size || f.system.has(n.system)) && (!f.status.size || f.status.has(n.status))
      && inHeader(n) && n.start <= to && (f.win === 'all' || n.finish >= date || n.status === 'overdue' || n.level > 2) && (!q || text(n).includes(q)));
  };
  app.listed = () => matches().map(n => ({ disc: n.disc, vendor: n.eq?.vendor }));
  function compute() {
    from = f.win === 'all' ? first - 3 : date - Math.round(WINDOWS[f.win] * .12);
    const q = f.q.trim(), keep = new Uint8Array(nodes.length), list = matches();
    days = date + WINDOWS[f.win] - from + 1; hits = list.length;
    for (const n of list) for (let p = n; p && !keep[p.i]; p = p.up) keep[p.i] = 1;
    shown = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!keep[i]) { i = n.end; continue; }
      shown.push(n);
      if (!n.leaf && !q && !open.has(i)) i = n.end;
    }
  }

  const cols = () => phone() || !wide ? COLS.slice(0, 1) : COLS;
  function frame() {
    const c = cols();
    left = c.reduce((s, x) => s + (phone() ? 200 : width[x[0]]), 0);
    px = Math.max({ 1: 20, 3: 9, 6: 5, all: 2 }[f.win], (box.clientWidth - (f.win === 'all' ? left : Math.min(left, box.clientWidth * .6))) / days);
    const full = left + days * px, at = d => left + (d - from) * px, heads = [], cells = [], shade = [];
    for (let d = from; d < from + days; d++) {
      const wd = new Date(d * 864e5).getUTCDay(), dom = new Date(d * 864e5).getUTCDate();
      if ((d === from && (nextMonth(d) - d) * px > 75) || dom === 1) heads.push(html`<span style="left:${at(d)}px">${monthName(d)}</span>`);
      if (f.win === '1' || (wd === 1 && Math.floor((d - from) / 7) % Math.ceil(52 / (px * 7)) === 0)) cells.push(html`<span style="left:${at(d)}px" class="${d === date ? 'is-now' : ''}">${f.win === '1' ? dom : dayShort(d)}</span>`);
      if (holidays.has(d) || (wd === 0 && app.settings.workdays < 7) || (wd === 6 && app.settings.workdays < 6)) shade.push(html`<i style="left:${at(d)}px;width:${px}px"></i>`);
    }
    inner.style.width = full + 'px';
    inner.style.height = HEAD + shown.length * ROW + 'px';
    inner.style.setProperty('--left', left + 'px');
    $('.gantt-head', el).innerHTML = html`<div class="gantt-left" style="width:${left}px">${c.map(x => html`<b style="width:${phone() ? 200 : width[x[0]]}px">${x[1]}<i data-size="${x[0]}"></i></b>`)}</div><div class="months">${heads}</div><div class="days">${cells}</div>`;
    $('.gantt-grid', el).innerHTML = html`${shade}<u style="left:${at(date) + px / 2}px" data-label="Data date"></u>`;
  }

  function bar(n) {
    const end = from + days, s = Math.max(n.start, from), e = Math.min(n.finish + 1, end), cut = n.start < from, gone = n.finish < from;
    const x = left + (s - from) * px, w = gone ? 10 : Math.max(5, (e - s) * px);
    if (!n.leaf) return html`<span class="sum" style="left:${gone ? left : x}px;width:${w}px;background:${n.hatch || ''}linear-gradient(90deg,${n.fill || 'var(--s-none) 0 100%'})"></span>`;
    const late = n.status === 'overdue' ? html`<em>${statusMark('overdue')} +${plural(date - n.finish, 'day')}</em>` : '';
    return html`<span class="bar s-${n.status}" data-n="${n.i}" style="left:${gone ? left : x}px;width:${w}px"><i style="width:${n.rate * 100}%"></i><b>${cut ? '«' : ''}${w > 60 ? ' ' + LEVELS[n.level] : ''}${n.status === 'none' || late ? '' : html` ${statusMark(n.status)}`}</b></span>${late ? html`<span class="late" style="left:${(gone ? left : x) + w + 6}px">${late}</span>` : ''}`;
  }
  const hit = s => { const q = f.q.trim(); const i = q ? s.toLowerCase().indexOf(q.toLowerCase()) : -1; return i < 0 ? s : html`${s.slice(0, i)}<mark>${s.slice(i, i + q.length)}</mark>${s.slice(i + q.length)}`; };
  function draw() {
    const a = Math.max(0, Math.floor(box.scrollTop / ROW) - 8), z = Math.min(shown.length, a + Math.ceil(box.clientHeight / ROW) + 18), c = cols();
    rowsEl.innerHTML = html`${shown.slice(a, z).map((n, k) => {
      const v = { desc: n.eq ? hit(n.eq.desc) : '', system: n.depth > 2 ? hit(n.system) : '', start: day(n.start), finish: day(n.finish), pct: n.leaf ? (n.status === 'none' || n.level > 2 ? '–' : pct(n.rate)) : '', status: n.leaf ? html`${statusMark(n.status)} ${n.status === 'behind' ? 'Behind' : n.status === 'ontrack' ? 'On schedule' : statusText(n.status)}` : '' };
      v.name = n.eq ? html`<button class="leaf eq" data-eq="${n.eq.id}">${hit(n.name)}</button>` : n.leaf ? html`<span class="leaf">${hit(n.name)}</span>` : html`<button data-fold="${n.i}" aria-expanded="${open.has(n.i) || !!f.q}">${icon('right')}${dots(n)}<span>${hit(n.name)}</span></button>`;
      if (n.leaf) v.name = html`${dots(n)}${v.name}`;
      const date = k => k === 'start' || k === 'finish' ? 'date' : k === 'name' ? 'name' : '';
      return html`<div class="gr d${Math.min(n.depth, 4)}" style="top:${HEAD + (a + k) * ROW}px"><div class="gantt-left" style="width:${left}px">${c.map(x => html`<span class="${date(x[0])}" style="width:${phone() ? 200 : width[x[0]]}px;${x[0] === 'name' ? `padding-left:${8 + n.depth * (phone() ? 3 : 10)}px` : ''}">${v[x[0]]}</span>`)}</div>${bar(n)}</div>`;
    })}`;
  }
  const NAMES = { level: 'Cx level', system: 'System', status: 'Status' };
  function refresh(top) {
    compute(); frame();
    if (top) box.scrollTop = 0;
    draw();
    $$('[data-level]', el).forEach(b => b.setAttribute('aria-pressed', f.level.has(+b.dataset.level)));
    $('[data-cols]', el).textContent = wide ? 'Hide columns' : 'Show columns';
    $$('[data-win]', el).forEach(b => b.setAttribute('aria-pressed', b.dataset.win === f.win));
    const label = (k, v) => k === 'level' ? LEVELS[v] : k === 'status' ? statusText(v) : v;
    const active = Object.keys(NAMES).filter(k => f[k].size);
    $$('[data-pick]', el).forEach(b => b.classList.toggle('on', f[b.dataset.pick].size > 0));
    $('.chips', el).innerHTML = html`<span class="soft">Showing ${num(hits)} of ${num(leaves)} activities</span>${active.map(k => html`<button class="chip" data-drop="${k}" data-tip="Remove this filter">${NAMES[k]}: ${[...f[k]].slice(0, 2).map(v => label(k, v)).join(', ')}${f[k].size > 2 ? ' +' + (f[k].size - 2) : ''}${icon('close')}</button>`)}${active.length || f.q ? html`<button class="btn link" data-reset>Reset all</button>` : ''}`;
    const noVendor = app.vendor.size && (f.level.has(3) || f.level.has(4)) ? html` CxL4 and CxL5 are system tests without a vendor, so the vendor filter hides them.` : '';
    $('#count', el).innerHTML = shown.length ? html`${noVendor}` : html`<span>No activities match.${noVendor} Try a longer time window or <button class="btn link" data-reset>reset the filters</button>.</span>`;
    const u = new URLSearchParams();
    for (const k in NAMES) if (f[k].size) u.set(k, [...f[k]].join('|'));
    if (f.win !== 'all') u.set('win', f.win);
    if (f.q) u.set('q', f.q);
    if (f.by !== 'all') u.set('by', f.by);
    history.replaceState(null, '', '#/schedule/timeline' + (u.size ? '?' + u : ''));
  }

  let queued = false;
  box.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } });
  on(el, 'click', '[data-level]', (e, b) => {
    const l = +b.dataset.level, adding = !f.level.has(l);
    adding ? f.level.add(l) : f.level.delete(l);
    if (adding) unfold();
    // CxL4 and CxL5 start months after the data date: widen the window instead of showing an empty chart.
    const inLevel = () => matches().filter(n => n.level === l).length, was = f.win;
    let part = !inLevel();
    if (adding && l > 2 && !part) { const now = inLevel(); f.win = 'all'; part = inLevel() > now; f.win = was; } // system tests are shown in full
    if (adding && part) {
      const keys = Object.keys(WINDOWS).filter(w => WINDOWS[w] > WINDOWS[was]).sort((a, b) => WINDOWS[a] - WINDOWS[b]);
      f.win = 'all';
      const all = inLevel(), wider = keys.find(w => { f.win = w; return all && inLevel() === all; });
      f.win = wider || was;
      if (wider) toast(`Time window set to ${WIN_NAMES[wider]} to show ${LEVELS[l]}`);
    }
    refresh(true);
  });
  on(el, 'click', '[data-win]', (e, b) => { f.win = b.dataset.win; refresh(true); });
  on(el, 'click', '[data-exp]', (e, b) => { open.clear(); if (b.dataset.exp === '1') nodes.forEach(n => n.leaf || open.add(n.i)); refresh(true); });
  on(el, 'click', '[data-fold]', (e, b) => { const i = +b.dataset.fold; open.has(i) ? open.delete(i) : open.add(i); refresh(); });
  on(el, 'click', '[data-drop]', (e, b) => { f[b.dataset.drop].clear(); refresh(true); });
  on(el, 'click', '[data-reset]', () => { for (const k in NAMES) f[k].clear(); f.q = ''; $('.searchbox input', el).value = ''; refresh(true); });
  on(el, 'click', '[data-cols]', () => { wide = !wide; refresh(); });
  on(el, 'click', '[data-jump]', () => { box.scrollTo({ left: Math.max(0, (date - from) * px - 60), behavior: 'smooth' }); });
  on(el, 'click', '.bar', (e, b) => { const n = nodes[b.dataset.n]; if (n.eq) app.showEquipment(n.eq.id); });
  on(el, 'click', '[data-pick]', (e, b) => {
    const k = b.dataset.pick, leafs = nodes.filter(n => n.leaf);
    const opts = k === 'status' ? STATES.map(s => [s, statusText(s)]) : [...new Set(leafs.map(n => n.system).filter(Boolean))].sort().map(s => [s, s]);
    multiSelect(b, opts, f[k], set => { f[k] = set; if (set.size) unfold(); refresh(true); });
  });
  $('.searchbox input', el).addEventListener('input', debounce(e => { f.q = e.target.value; refresh(true); }, 200));
  $('[data-by]', el).addEventListener('change', e => { f.by = e.target.value; refresh(true); });

  // Column resizing
  on(el, 'pointerdown', '[data-size]', (e, h) => {
    e.preventDefault();
    const k = h.dataset.size, x0 = e.clientX, w0 = width[k];
    const move = ev => { width[k] = Math.max(60, Math.min(520, w0 + ev.clientX - x0)); frame(); draw(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });

  // Bar details
  const tip = document.createElement('div');
  tip.className = 'plot-tip bar-tip'; tip.hidden = true;
  el.append(tip);
  box.addEventListener('pointermove', e => {
    const b = e.target.closest('.bar');
    tip.hidden = !b;
    if (!b) return;
    const n = nodes[b.dataset.n], path = [];
    for (let p = n.up; p; p = p.up) path.unshift(p.depth ? p.name : LEVELS[p.level]);
    tip.innerHTML = html`<b>${n.name}</b><small>${path.join(' › ')}</small>${n.eq ? html`<span>${n.eq.desc}</span>` : ''}${n.alias ? html`<small>Name in Cx Schedule: ${n.alias}</small>` : ''}<span>${day(n.start)} to ${day(n.finish)} (${n.dur})</span>
      <span>${statusMark(n.status)} ${statusText(n.status)}${n.status === 'none' || n.level > 2 ? '' : ', ' + pct(n.rate)}</span><span>${n.status === 2 ? '' : n.finish < date ? (n.status === 'overdue' ? plural(date - n.finish, 'day') + ' late' : '') : plural(n.finish - date, 'day') + ' left'}</span>${n.pred ? html`<small>Predecessors: ${n.pred}</small>` : ''}`;
    const r = tip.getBoundingClientRect();
    tip.style.left = Math.min(innerWidth - r.width - 10, e.clientX + 14) + 'px';
    tip.style.top = (e.clientY + r.height + 24 > innerHeight ? e.clientY - r.height - 12 : e.clientY + 16) + 'px';
  });
  box.addEventListener('pointerleave', () => { tip.hidden = true; });
  const ro = new ResizeObserver(debounce(() => { if (box.isConnected) { frame(); draw(); } else ro.disconnect(); }, 60));
  ro.observe(box);
  refresh();
}
