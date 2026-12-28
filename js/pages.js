// Data menus: Summary, Schedule overview, Daily activity, Overall status, Vendor status, S-curve,
// Equipment and Issue log. Each page is a function that fills the element it receives.
import { app, ask, html, $, $$, on, icon, badge, statusText, statusMark, varianceTag, meter, info, cardRows, emptyState, sidePanel, num, pct, day, dayShort, plural, calm, dialog, toast } from './core.js';
import { LEVELS, levelTotals, totals, statusOf, scoped, isScoped, inScope, laterItems } from './model.js';
import { table, sourceButton } from './table.js';
import { openBroadcast } from './broadcast.js';

export const EV = 'Actual is earned value: completed counts 100%, in progress counts 50%. Plan is the progress the schedule expected by the data date. Variance is actual minus plan.';
const CX_INFO = ['CxL1: Equipment Positioning & Verification', 'CxL2: QA/QC & Static Testing', 'CxL3: Startup & Pre-Functional Testing', 'CxL4: Functional Performance Testing', 'CxL5: Heat Load Test & Integrated System Test'];
const eqLink = e => html`<button class="eq" data-eq="${e.id}">${e.id}</button>`;
const toEquipment = filters => app.go('equipment', { filters });
const levelKey = i => 's' + (i + 1);
const STATES = [2, 1, 0], counts = t => [[2, t.done], [1, t.active], [0, t.idle]];
const legend = () => html`<div class="legend">${STATES.map(s => html`<span><i class="sw st${s}"></i>${statusText(s)}</span>`)}</div>`;
/**
 * Progress bar: completed and in progress are filled, not started stays an empty track. Each part opens the equipment behind it.
 * labels: 'pct' or 'num'.
 */
const stack = (t, i, name, vendor = '', labels = '', tip = '') => html`<div class="stack ${tip ? 'full' : ''}">${counts(t).filter(x => x[1]).map(([s, n]) => {
  const share = n / t.total, text = labels === 'num' ? (s ? num(n) : html`${num(n)}<u> not started</u>`) : s ? pct(share) : share === 1 ? pct(0) : '';
  return html`<button class="st${s}" data-go="${i}" data-s="${s}" data-v="${vendor}" style="flex-grow:${n}" data-tip="${tip || `${name}: ${num(n)} ${statusText(s).toLowerCase()} (${pct(share)})`}" aria-label="${name}: ${num(n)} ${statusText(s)}">${labels && text ? html`<span>${text}</span>` : ''}</button>`;
})}</div>`;
const under = text => html`<small class="under">${text}</small>`;
const countList = (t, i) => html`<ul class="counts">${counts(t).map(([s, n]) => html`<li><button data-go="${i}" data-s="${s}">${badge(s)}<b>${num(n)}</b><span>${pct(t.total ? n / t.total : 0)}</span></button></li>`)}</ul>`;

/** Level numbers exactly as printed on the Summary sheet; recalculated only while a header filter is on. */
function levelNumbers(i) {
  const t = levelTotals(i), s = app.model.levels[i];
  if (isScoped() || i > 2) return t;
  return { ...t, total: s.total, done: s.done, active: s.active, idle: s.idle, actual: s.actual, plan: s.plan, variance: s.variance };
}

/* ---------- Summary ---------- */
/** Date in the file name of the Daily Cx Work Summary (YYYYMMDD). Without one: the data date. */
function fileDate() {
  const d = app.meta.sources.find(s => s.type === 'progress')?.name.match(/(20\d\d)(0[1-9]|1[0-2])([0-2]\d|3[01])/);
  return d ? Date.UTC(d[1], d[2] - 1, d[3]) / 864e5 : app.model.date;
}
export function summary(el) {
  const list = scoped(), date = app.model.date;
  const lv = [0, 1, 2].map(levelNumbers), moves = [0, 1, 2].map(i => {
    let done = 0, begun = 0;
    for (const e of list) { const c = e.lv[i]; if (c && c.now !== c.before) c.now === 2 ? done++ : c.now === 1 && begun++; }
    return { done, begun };
  });
  const before = app.model.snap.summary.find(t => t.head.some(h => /^actual \(ev\)/i.test(h)) && !t.head.includes('Carry-over'));
  const was = i => { const r = before?.rows.find(r => String(r[0]).startsWith(LEVELS[i])); return r ? r[before.head.findIndex(h => /^variance/i.test(h))] : null; };
  const changes = [];
  moves.forEach((m, i) => {
    if (m.done) changes.push(html`<button data-new="${i}-2"><b>+${num(m.done)}</b> completed at ${LEVELS[i]}</button>`);
    if (m.begun) changes.push(html`<button data-new="${i}-1"><b>+${num(m.begun)}</b> started at ${LEVELS[i]}</button>`);
    const w = was(i), d = w === null || isScoped() ? 0 : lv[i].variance - w;
    if (Math.abs(d) >= .05) changes.push(html`<a href="#/scurve"><b>${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} pts</b> ${LEVELS[i]} variance</a>`);
  });

  el.innerHTML = html`
    <section class="hero"><div class="section-head"><h2>Cx progress</h2>${info(EV)}</div>
      <div class="changes"><h3>Changes since ${day(fileDate())}</h3>${changes.length ? changes : html`<span>No status changes reported</span>`}</div>
      <div class="cards three">${lv.map((t, i) => html`<article class="card level lv${i + 1}">
        <header><h3>${LEVELS[i]}</h3><p>${app.model.levels[i].name}</p></header>
        <div class="figure"><strong data-count="${t.actual * 100}">${pct(t.actual)}</strong><span>actual</span></div>
        <div class="bullet" data-tip="Actual ${pct(t.actual)}, planned ${pct(t.plan)}">${meter(t.actual)}<i class="plan" style="left:${Math.min(100, t.plan * 100)}%"></i></div>
        <dl class="pair"><div><dt>Planned</dt><dd>${pct(t.plan)}</dd></div><div><dt>Variance</dt><dd>${varianceTag(t.variance)}</dd></div></dl>
        ${countList(t, i)}
      </article>`)}</div>
      <section class="card"><div class="section-head"><h2>Progress against schedule</h2><span class="grow"></span>${legend()}</div>
      <div class="bars">${lv.map((t, i) => html`<div class="bar-row"><span>${LEVELS[i]}</span>${stack(t, i, LEVELS[i], '', 'pct')}${varianceTag(t.variance)}</div>`)}</div></section></section>
    <section class="card"><div class="section-head"><h2>Activity by vendor</h2>${info('Select a number to see the equipment.')}<span class="grow"></span><div class="legend">${STATES.map(s => html`<span>${statusMark(s)} ${statusText(s)}</span>`)}</div></div><div id="vendors"></div></section>
    <section class="card"><div class="section-head"><h2>Daily summary sheet</h2><span class="grow"></span>${sourceButton('progress')}</div>
      <div class="tabs" role="tablist">${app.model.snap.summary.map((t, i) => html`<button role="tab" aria-selected="${!i}" data-tab="${i}">${tabName(t.title)}</button>`)}</div><div id="sheet"></div></section>`;

  const groups = app.model.vendors.map(v => list.filter(e => e.vendor === v)).filter(x => x.length);
  $('#vendors', el).innerHTML = html`<div class="table-wrap"><table class="by-level"><thead><tr><th scope="col">Vendor</th><th class="n" scope="col">Equipment</th>${[0, 1, 2].map(i => html`<th class="n lv${i + 1}" scope="col" data-tip="${CX_INFO[i]}">${LEVELS[i]}</th>`)}</tr></thead>
    <tbody>${groups.map(g => html`<tr><th scope="row"><button class="eq" data-vendor="${g[0].vendor}">${g[0].vendor}</button></th><td class="n">${num(g.length)}</td>${[0, 1, 2].map(i => { const t = totals(i, g), v = g[0].vendor; return html`<td>${stack(t, i, v, v)}<div class="trio">${counts(t).map(([s, n]) => html`<button class="${['idle', 'active', 'done'][s]}" data-go="${i}" data-s="${s}" data-v="${v}" data-tip="${statusText(s)}" ${n ? '' : html`disabled`}>${statusMark(s)} ${num(n)}</button>`)}</div></td>`; })}</tr>`)}</tbody></table></div>`;

  const sheet = i => { $('#sheet', el).innerHTML = sheetTable(app.model.snap.summary[i]); cardRows($('#sheet', el)); $$('[data-tab]', el).forEach(b => b.setAttribute('aria-selected', b.dataset.tab === String(i))); };
  if (app.model.snap.summary.length) sheet(0);
  on(el, 'click', '[data-tab]', (e, t) => sheet(+t.dataset.tab));
  on(el, 'click', '[data-new]', (e, t) => app.go('equipment', { filters: {}, updates: t.dataset.new }));
  on(el, 'click', '[data-go]', (e, t) => toEquipment({ [levelKey(+t.dataset.go)]: [+t.dataset.s], ...(t.dataset.v ? { vendor: [t.dataset.v] } : {}) }));
  on(el, 'click', '[data-vendor]', (e, t) => toEquipment({ vendor: [t.dataset.vendor] }));
  countUp(el);
  return date;
}

const tabName = t => t.replace(/^[A-C]\.\s*/, '').replace(/\s*[—(,].*$/, '').toLowerCase().replace(/^./, c => c.toUpperCase()).replace(/\beod\b/gi, 'EOD').replace(/\bcx\b/gi, 'Cx').replace(/(\d+) (\w{3}) (\d{4})/, (_, d, m, y) => `${d.padStart(2, '0')}-${m[0].toUpperCase() + m.slice(1)}-${y}`);

function countUp(el) {
  if (calm()) return;
  $$('[data-count]', el).forEach(x => {
    const to = +x.dataset.count, t0 = performance.now();
    const step = t => { const k = Math.min(1, (t - t0) / 500); x.textContent = (to * (1 - (1 - k) ** 3)).toFixed(1) + '%'; if (k < 1 && x.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

/** A report table with the same columns and order as the Excel sheet. */
function sheetTable(t) {
  const value = (h, v) => {
    if (typeof v !== 'number') return v;
    return /pts/i.test(h) ? varianceTag(v) : /^%|\(EV\)/i.test(h) ? pct(v) : num(v);
  };
  return html`<div class="table-wrap"><table class="matrix"><thead>${t.groups ? html`<tr><th rowspan="2" scope="col">${t.head[0]}</th>${t.groups.map(g => html`<th colspan="${g.span}" scope="colgroup">${g.label}</th>`)}</tr>` : ''}
    <tr>${(t.groups ? t.head.slice(1) : t.head).map((h, i) => html`<th scope="col" class="${t.groups || i ? 'n' : ''}">${h || 'Total'}</th>`)}</tr></thead>
    <tbody>${t.rows.map(r => html`<tr class="${/^total/i.test(r[0]) ? 'total' : ''}">${r.map((v, i) => i ? html`<td class="n">${value(t.head[i] || '', v)}</td>` : html`<th scope="row">${v}</th>`)}</tr>`)}</tbody></table></div>${t.legend ? html`<p class="note">${t.legend}</p>` : ''}`;
}

/* ---------- Cx schedule: overview ---------- */
let overviewLevel = -1, overviewOnly = ''; // stay as chosen while the filters change
export function overview(el) {
  const m = app.model;
  let level = overviewLevel, only = overviewOnly;
  const lv = [0, 1, 2, 3, 4].map(levelNumbers);
  const discs = m.disciplines.filter(d => !app.disc.size || app.disc.has(d));
  const cellOf = (d, i) => i < 3 ? totals(i, scoped().filter(e => e.disc === d)) : totals(i, laterItems(i).filter(n => n.disc === d));
  const split = t => html`<span class="split">${counts(t).filter(x => x[0] && x[1] || !x[0]).map(([s, n]) => html`<i class="st${s}" style="flex-grow:${n}"></i>`)}</span>`;
  const rate = t => t.total ? (t.reported ? html`${split(t)}<b>${pct(t.actual)}</b>` : html`<span class="zero">Not reported</span>`) : html`<span class="zero">–</span>`;

  el.innerHTML = html`${legend()}<div class="cards five">${lv.map((t, i) => html`<button class="card level lv${i + 1}" data-level="${i}" aria-pressed="${i === level}" data-tip="Show ${LEVELS[i]} in the tables below">
      <header><h3>${LEVELS[i]}</h3><p>${m.levels[i].name}</p></header>
      ${t.reported ? html`<div class="figure"><strong>${pct(t.actual)}</strong><span>actual</span></div>` : html`<div class="figure"><strong class="soft">Not started</strong></div>`}${split(t)}
      <dl class="pair"><div><dt>Planned</dt><dd>${pct(t.plan)}</dd></div><div><dt>Variance</dt><dd>${t.reported ? varianceTag(t.variance) : '–'}</dd></div></dl>
      <p class="when">${day((i < 3 ? t : m.levels[i]).start)} to ${day((i < 3 ? t : m.levels[i]).finish)}</p>
      <dl class="rows"><div><dt>Total items</dt><dd>${num(t.total)}</dd></div><div><dt>Completed</dt><dd>${num(t.done)}</dd></div><div><dt>Overdue</dt><dd class="${t.overdue ? 'warn' : ''}">${num(t.overdue)}</dd></div><div><dt>Due by EOD ${dayShort(m.date)}</dt><dd>${num(t.due)}</dd></div></dl>
      ${badge(t.status)}</button>`)}</div>
    <p class="note">CxL1 to CxL3 progress comes from the Daily Cx Work Summary. CxL4 and CxL5 show the Cx Schedule; no progress has been reported for them yet. They are system tests, so they are listed by activity, not by Equipment ID.</p>
    <section class="card"><div class="section-head"><h2>Progress by discipline</h2>${info(EV)}</div><div class="table-wrap"><table class="matrix disc"><thead><tr><th scope="col">Discipline</th>${LEVELS.map((l, i) => html`<th scope="col" data-tip="${CX_INFO[i]}">${l}</th>`)}<th class="n" scope="col">Overall</th><th class="n" scope="col">Overdue</th><th scope="col">Status</th></tr></thead>
      <tbody>${discs.map(d => { const c = [0, 1, 2, 3, 4].map(i => cellOf(d, i)), all = join(c); return html`<tr><th scope="row"><button class="eq" data-disc="${d}" data-level="-1">${d}</button></th>${c.map((t, i) => html`<td>${t.total ? html`<button class="cell" data-disc="${d}" data-level="${i}">${rate(t)}</button>` : rate(t)}</td>`)}<td class="n">${split(all)}<b>${pct(all.actual)}</b></td><td class="n ${all.overdue ? 'warn' : ''}">${num(all.overdue)}</td><td>${badge(all.status)}</td></tr>`; })}</tbody></table></div></section>
    <section class="card"><div class="section-head"><h2>Progress by system and equipment</h2><span id="level-name" class="soft">${level < 0 ? '' : LEVELS[level] + ' only'}</span></div><div id="systems"></div></section>`;

  cardRows(el);
  const picked = () => level < 0 ? [0, 1, 2, 3, 4] : [level];
  const one = e => {
    const cs = picked().map(i => e.lv[i]).filter(Boolean), open = cs.filter(c => c.now !== 2 && c.finish !== null);
    return { total: cs.length, done: cs.filter(c => c.now === 2).length, actual: cs.reduce((s, c) => s + c.rate, 0) / (cs.length || 1), plan: cs.reduce((s, c) => s + c.plan, 0) / (cs.length || 1), overdue: cs.filter(c => c.overdue).length, due: cs.filter(c => c.due).length, next: open.length ? Math.min(...open.map(c => c.finish)) : null };
  };
  const cache = new WeakMap(), get = e => { const k = level; let x = cache.get(e); if (!x || x.k !== k) cache.set(e, x = { k, ...one(e) }); return x; };
  const rows = () => {
    let list = level > 2 ? laterItems(level).map(n => ({ id: n.name, desc: n.up.name, type: level === 3 && n.system || n.up.name, vendor: '', disc: n.disc || 'All disciplines', plain: true, lv: LEVELS.map((_, i) => i === level ? { start: n.start, finish: n.finish, now: null, rate: 0, plan: 0 } : null) })) : scoped().filter(e => level < 0 || e.lv[level]);
    if (level > 2) return list;
    if (only) list = list.filter(e => get(e)[only]);
    return m.disciplines.flatMap(d => list.filter(e => e.disc === d));
  };
  const tone = c => c.now === 2 ? 's-2' : c.overdue ? 's-overdue' : c.rate < c.plan ? 's-behind' : 's-ontrack';
  const mini = (e, i) => e.lv[i] ? (i < 3 ? html`${meter(e.lv[i].rate, tone(e.lv[i]))}<b>${pct(e.lv[i].rate)}</b>` : html`<span class="zero">Not reported</span>`) : html`<span class="zero">–</span>`;
  const t = table($('#systems', el), {
    id: 'overview', rows, unit: 'equipment', source: 'schedule', label: 'Progress by system and equipment', groups: [e => e.disc, e => e.type], search: e => [e.id, e.desc, e.vendor, e.type].join(' '), placeholder: 'Search ID, system or vendor',
    tools: html`<button class="btn toggle" data-only="overdue" aria-pressed="${only === 'overdue'}">Overdue only</button><button class="btn toggle" data-only="due" aria-pressed="${only === 'due'}">Due by EOD only</button>`,
    columns: [
      { k: 'id', label: 'Equipment ID and Description', w: 15, get: e => e.id, cell: e => html`${e.plain ? e.id : eqLink(e)}${under(e.desc)}` }, { k: 'vendor', label: 'Vendor', w: 6.6, get: e => e.vendor },
      ...LEVELS.map((l, i) => ({ k: 'l' + i, label: l, type: 'pct', w: i < 3 ? 4.7 : 5.2, get: e => e.lv[i] ? e.lv[i].rate : null, cell: e => mini(e, i) })),
      { k: 'all', label: 'Overall', w: 4.4, type: 'pct', get: e => get(e).actual }, { k: 'next', label: 'Next due', w: 7.2, type: 'date', get: e => get(e).next }, { k: 'overdue', label: 'Overdue', w: 4.9, type: 'num', get: e => get(e).overdue },
      { k: 'status', label: 'Status', w: 7.6, get: e => statusText(statusOf(get(e))), cell: e => badge(statusOf(get(e))) },
      { k: 'disc', label: 'Discipline', w: 6.6, get: e => e.disc, hide: true }, { k: 'type', label: 'System', w: 9, get: e => e.type, hide: true }
    ],
    group: list => {
      const out = {}, sum = { total: 0, done: 0, actual: 0, plan: 0, overdue: 0 }, next = [];
      for (const e of list) { const x = get(e); sum.total += x.total; sum.done += x.done; sum.actual += x.actual * x.total; sum.plan += x.plan * x.total; sum.overdue += x.overdue; if (x.next !== null) next.push(x.next); }
      if (sum.total) { sum.actual /= sum.total; sum.plan /= sum.total; }
      LEVELS.forEach((_, i) => { const c = list.map(e => e.lv[i]).filter(Boolean); out['l' + i] = c.length ? (i < 3 ? html`${split({ done: c.filter(x => x.now === 2).length, active: c.filter(x => x.now === 1).length, idle: c.filter(x => x.now === 0).length })}<b>${pct(c.reduce((s, x) => s + x.rate, 0) / c.length)}</b>` : html`<span class="zero">Not reported</span>`) : html`<span class="zero">–</span>`; });
      return { ...out, all: pct(sum.actual), next: next.length ? day(next.reduce((a, b) => Math.min(a, b))) : '', overdue: num(sum.overdue), status: badge(statusOf(sum)), vendor: [...new Set(list.map(e => e.vendor))].slice(0, 3).join(', ') };
    }
  });
  const choose = (n, d) => {
    level = overviewLevel = n;
    $$('.card[data-level]', el).forEach(b => b.setAttribute('aria-pressed', +b.dataset.level === n));
    $('#level-name', el).textContent = n < 0 ? '' : LEVELS[n] + ' only';
    if (d !== undefined) t.set('disc', d ? [d] : null); else t.refresh();
  };
  on(el, 'click', '[data-level]', (e, b) => {
    const n = +b.dataset.level, card = b.classList.contains('card');
    choose(card && n === level ? -1 : n, card ? undefined : b.dataset.disc);
    if (!card) $('#systems', el).scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  });
  on(el, 'click', '[data-only]', (e, b) => { only = overviewOnly = only === b.dataset.only ? '' : b.dataset.only; $$('[data-only]', el).forEach(x => x.setAttribute('aria-pressed', x.dataset.only === only)); t.refresh(); });
  app.listed = () => t.matches();
}

function join(list) {
  const t = { total: 0, done: 0, active: 0, idle: 0, actual: 0, plan: 0, overdue: 0 };
  for (const x of list) { t.total += x.total; t.done += x.done; t.active += x.active; t.idle += x.idle; t.actual += x.actual * x.total; t.plan += x.plan * x.total; t.overdue += x.overdue; }
  if (t.total) { t.actual /= t.total; t.plan /= t.total; }
  t.status = statusOf(t);
  return t;
}

/** First or last date of a group. Empty if none of its rows has a date. */
const edge = (pick, dates) => { const list = dates.filter(d => d !== null && d !== undefined); return list.length ? day(pick(...list)) : ''; };

/** Buttons that show one Cx level of a table. -1 is all levels. has: the levels with rows; the others are disabled. */
const levelButtons = (now, has) => html`<div class="seg" role="group" aria-label="Cx level">${[-1, 0, 1, 2].map(l => { const none = l >= 0 && has && !has.has(l); return html`<button ${l < 0 ? '' : html`class="lv${l + 1}"`} data-level="${l}" aria-pressed="${l === now}" ${none ? html`disabled` : ''} data-tip="${none ? `No ${LEVELS[l]} activities in this plan` : CX_INFO[l] || 'All Cx levels'}">${LEVELS[l] || 'All'}</button>`; })}</div>`;

/* ---------- Daily plan per vendor ---------- */
const PLAN_CATS = [['Carry-over', 'carry over'], ['Planned Today', 'planned today']];

/** Planned activities of the newest daily plan, per vendor and Cx level. Plan total is carry over plus planned today. */
export async function openVendorPlan() {
  if (app.meta && !app.meta.live) { await app.open(); if (!app.model || !app.meta.live) return; } // an earlier day is open: load the newest data first
  const m = app.model, date = m.snap.planDate || m.date;
  const rows = m.snap.daily.map(r => ({ l: r[0], e: m.eq[r[1]], cat: r[3] })).filter(r => inScope(r.e));
  const levels = [0, 1, 2].filter(l => rows.some(r => r.l === l));
  const part = list => ({ n: list.length, cats: PLAN_CATS.map(([c]) => list.filter(r => r.cat === c).length) });
  const line = (name, list) => ({ name, by: levels.map(l => part(list.filter(r => r.l === l))), all: list.length });
  const lines = m.vendors.map(v => line(v, rows.filter(r => r.e.vendor === v))).filter(x => x.all), sum = line('All vendors', rows);
  const breakdown = p => PLAN_CATS.map(([, k], i) => `${num(p.cats[i])} ${k}`).join(', ');
  const cell = p => p.n ? html`<td class="n" data-tip="${breakdown(p)}"><b>${num(p.n)}</b><small>${num(p.cats[0])} + ${num(p.cats[1])}</small></td>` : html`<td class="n"><span class="zero">0</span></td>`;
  const row = (x, cls = '') => html`<tr class="${cls}"><th scope="row">${x.name}</th>${x.by.map(cell)}<td class="n"><b>${num(x.all)}</b></td></tr>`;
  const scope = [...app.disc, ...app.vendor].join(', ');
  const d = day(date).replaceAll('-', ' ');
  const text = () => [`Cx daily plan ${d}${scope ? ' (' + scope + ')' : ''}`, 'Plan total = carry over + planned today', '',
    ...[...lines, sum].flatMap(x => [`*${x.name}*`, ...levels.filter((l, i) => x.by[i].n).map(l => { const p = x.by[levels.indexOf(l)]; return `${LEVELS[l]}: ${p.n} (${breakdown(p)})`; }), `Total: ${x.all}`, ''])].join('\n').trim();
  const csv = () => [['Vendor', ...levels.flatMap(l => [`${LEVELS[l]} plan total`, `${LEVELS[l]} carry over`, `${LEVELS[l]} planned today`]), 'Plan total'],
    ...[...lines, sum].map(x => [x.name, ...x.by.flatMap(p => [p.n, ...p.cats]), x.all])].map(r => r.map(v => /[",\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : v).join(',')).join('\r\n');
  const body = rows.length ? html`<p class="note">Activities that should run on ${day(date)}, from the newest daily plan${scope ? ', for ' + scope : ''}. Plan total is carry over plus planned today.${levels.length < 3 ? ` This plan has no ${[0, 1, 2].filter(l => !levels.includes(l)).map(l => LEVELS[l]).join(' or ')} activities.` : ''}</p>
    <div class="table-wrap"><table class="matrix vendor-plan"><thead><tr><th scope="col">Vendor</th>${levels.map(l => html`<th class="n lv${l + 1}" scope="col" data-tip="${CX_INFO[l]}">${LEVELS[l]}<small>carry over + today</small></th>`)}<th class="n" scope="col">Plan total</th></tr></thead>
    <tbody>${lines.map(x => row(x))}${row(sum, 'total')}</tbody></table></div>`
    : emptyState('No activities planned', 'The newest daily plan has no rows for this selection. Clear the discipline or vendor filter to see every vendor.');
  const actions = [['Close', ''], ...(rows.length ? [...(app.settings.anti_copy ? [] : [[html`${icon('download')}Download CSV`, 'csv']]), [html`${icon('copy')}Copy text`, 'copy', 'primary']] : [])];
  return dialog({
    title: `Daily plan per vendor, ${day(date)}`, kind: 'wide', body, actions,
    onSubmit: async ({ action }) => {
      if (action === 'csv') {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['\ufeff' + csv()], { type: 'text/csv' }));
        a.download = `CGK2 daily plan per vendor ${day(date)}.csv`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        toast('CSV downloaded');
      } else {
        try { await navigator.clipboard.writeText(text()); } catch { throw new Error('Copying is blocked by the browser. Use Download CSV instead.'); }
        toast('Copied. Paste it in the chat.');
      }
    }
  });
}

/* ---------- Daily activity: everything here comes from the "Daily Plan" sheet of the Activity Plan ---------- */
let dailyLevel = -1; // stays on the chosen level while the filters change
export function daily(el) {
  const m = app.model;
  const date = m.snap.planDate || m.date;
  const rows = m.snap.daily.map(r => { const e = m.eq[r[1]], c = e.lv[r[0]]; return { l: r[0], e, c: r.length > 7 ? { before: r[7], start: r[8], finish: r[9] } : c, late: r[2], cat: r[3], eod: r[4] }; });
  const has = new Set(rows.map(r => r.l));
  if (!has.has(dailyLevel)) dailyLevel = -1;
  const due = r => r.c.finish === date, byLevel = r => `${LEVELS[r.l]} - ${m.levels[r.l].name}`, groups = [];
  const show = l => { dailyLevel = l; groups.splice(0, 2, ...(l < 0 ? [byLevel] : []), r => `${r.e.vendor} · ${r.e.type}`); $$('[data-level]', el).forEach(b => b.setAttribute('aria-pressed', +b.dataset.level === l)); };
  /** The tiles count the rows that are left after every filter of the table. */
  const tiles = list => {
    const count = f => list.filter(f).length;
    $('.tiles', el).innerHTML =html`${[['Plan today', list.length], ['Carry over', count(r => r.cat === 'Carry-over')], ['Planned today', count(r => r.cat === 'Planned Today')], ['Due today', count(due)], ['EOD completed', count(r => r.eod === 'Completed')], ['EOD in progress', count(r => r.eod === 'In Progress')], ['EOD not updated', count(r => !r.eod)]].map(([k, v]) => html`<div><dt>${k}</dt><dd>${num(v)}</dd></div>`)}`;
  };
  show(dailyLevel);
  el.innerHTML = html`<div class="day-nav"><button class="btn" data-day="1">${icon('left')}Previous</button><h2>${day(date)}</h2><button class="btn" data-day="-1">Next${icon('right')}</button><span class="grow"></span>
      <button class="btn primary" data-vendor-plan data-tip="Planned CxL1 to CxL3 activities per vendor for the newest day, ready to copy or download">${icon('vendor')}Plan per vendor</button></div>
    <dl class="tiles"></dl><section class="card" id="t"></section>`;
  const t = table($('#t', el), {
    id: 'daily', rows: () => rows.filter(r => inScope(r.e) && (dailyLevel < 0 || r.l === dailyLevel)), onRows: tiles, tools: levelButtons(dailyLevel, has), unit: 'activities', source: 'activity', label: 'Daily activity',
    emptyTitle: 'No activities planned', emptyText: 'The daily plan has no rows for this selection.', groups, search: r => [r.e.id, r.e.desc, r.e.vendor, r.e.type].join(' '),
    legend: html`<span><b>Carry over</b> planned finish has passed</span><span><b>Planned today</b> the plan window includes this day</span><span><b>Due today</b> planned finish is this day</span><span><b>EOD</b> status reported at end of day</span>`,
    groupClass: list => 'lv' + (list[0].l + 1) + (dailyLevel < 0 ? '' : ' tint'),
    columns: [
      { k: 'id', label: 'Equipment ID', w: 15, get: r => r.e.id, cell: r => html`${eqLink(r.e)}${under(r.e.desc)}` }, { k: 'vendor', label: 'Vendor', w: 6.6, get: r => r.e.vendor },
      { k: 'start', label: 'Plan Start', w: 7.4, type: 'date', get: r => r.c.start }, { k: 'finish', label: 'Plan Finish', w: 7.4, type: 'date', get: r => r.c.finish },
      { k: 'late', label: 'Days Late', w: 4.6, type: 'num', get: r => r.late }, { k: 'cat', label: 'Plan Category', w: 7.8, get: r => r.cat.replace('-', ' '), cell: r => html`${r.cat.replace('-', ' ')}${due(r) ? under('Due today') : ''}` }, { k: 'before', label: 'Status @ ' + (m.snap.planLabel || m.snap.previousLabel), w: 8.2, get: r => r.c.before, text: statusText, cell: r => badge(r.c.before) },
      { k: 'eod', label: 'EOD Status', w: 8.2, get: r => r.eod, cell: r => r.eod ? badge(r.eod === 'Completed' ? 2 : r.eod === 'In Progress' ? 1 : 0) : html`<span class="zero">Not updated</span>` }
    ],
    group: list => ({ start: edge(Math.min, list.map(r => r.c.start)), finish: edge(Math.max, list.map(r => r.c.finish)), cat: html`${['Carry-over', 'Planned Today'].map(c => [c, list.filter(r => r.cat === c).length]).filter(x => x[1]).map(([c, n]) => html`<div>${num(n)} ${c.replace('-', ' ').toLowerCase()}</div>`)}<div>${num(list.filter(due).length)} due today</div>`, eod: num(list.filter(r => r.eod).length) + '/' + num(list.length) + ' updated' })
  });
  on(el, 'click', '[data-level]', (e, b) => { show(+b.dataset.level); t.refresh(); });
  on(el, 'click', '[data-vendor-plan]', () => openVendorPlan());
  app.listed = () => t.matches().map(r => r.e);
  ask('listSnapshotDates').then(list => {
    // One entry per day: a day that was published twice shows its latest version.
    const all = [...list].sort((a, b) => b.planDate - a.planDate || b.publishedAt - a.publishedAt);
    const days = all.filter((s, k) => all.findIndex(x => x.planDate === s.planDate) === k), i = days.findIndex(s => s.planDate === date);
    $$('[data-day]', el).forEach(b => { const s = days[i + +b.dataset.day]; b.disabled = !s; b.dataset.tip = s ? 'Open ' + day(s.planDate) : 'No other data is stored in this direction'; b.onclick = () => app.open(s.id); });
  }).catch(() => $$('[data-day]', el).forEach(b => { b.disabled = true; }));
}

/* ---------- Overall status ---------- */
let overallLevel = -1; // stays on the chosen level while the filters change
export function overall(el) {
  const m = app.model, rows = m.snap.order.flatMap((list, l) => list.map(i => ({ l, e: m.eq[i], c: m.eq[i].lv[l] })));
  const eod = dayShort(m.date).replace(/^0/, '').replace('-', ' ');
  el.innerHTML = '<section class="card" id="t"></section>';
  const is = s => list => list.filter(r => r.c.now === s).length;
  const byLevel = r => `${LEVELS[r.l]} - ${m.levels[r.l].name}`, rest = [r => r.e.disc, r => `${r.e.vendor} · ${r.e.type}`], groups = [];
  const show = l => { overallLevel = l; groups.splice(0, 3, ...(l < 0 ? [byLevel] : []), ...rest); $$('[data-level]', el).forEach(b => b.setAttribute('aria-pressed', +b.dataset.level === l)); };
  show(overallLevel);
  const t = table($('#t', el), {
    id: 'overall', groupClass: list => overallLevel < 0 ? 'lv' + (list[0].l + 1) : '', rows: () => rows.filter(r => inScope(r.e) && (overallLevel < 0 || r.l === overallLevel)),
    tools: levelButtons(overallLevel), unit: 'equipment rows', source: 'progress', label: 'Overall status',
    groups, search: r => [r.e.id, r.e.desc, r.e.vendor, r.e.type].join(' '),
    columns: [
      { k: 'id', label: 'Equipment ID', w: 15, get: r => r.e.id, cell: r => html`${eqLink(r.e)}${under(r.e.disc + ' · ' + r.e.vendor)}` }, { k: 'start', label: 'Plan Start', w: 7.4, type: 'date', get: r => r.c.start }, { k: 'finish', label: 'Plan Finish', w: 7.4, type: 'date', get: r => r.c.finish },
      { k: 'before', label: 'Status @ ' + m.snap.previousLabel, w: 7.4, get: r => r.c.before, text: statusText, cell: r => badge(r.c.before) }, { k: 'now', label: 'Status EOD ' + eod, w: 7.4, get: r => r.c.now, text: statusText, cell: r => badge(r.c.now) },
      { k: 'rate', label: '% Completed', w: 5.6, type: 'pct', get: () => null, filter: false },
      { k: 'total', label: 'Total', w: 3.8, type: 'num', get: () => null, filter: false }, { k: 'done', label: 'Completed', w: 5.5, type: 'num', get: () => null, filter: false }, { k: 'active', label: 'In Progress', w: 4.9, type: 'num', get: () => null, filter: false }, { k: 'idle', label: 'Not Started', w: 4.8, type: 'num', get: () => null, filter: false },
      { k: 'remark', label: 'Remark / EOD Update', w: 6.8, get: r => r.c.remark }
    ],
    group: list => ({ start: edge(Math.min, list.map(r => r.c.start)), finish: edge(Math.max, list.map(r => r.c.finish)), total: num(list.length), done: num(is(2)(list)), active: num(is(1)(list)), idle: num(is(0)(list)), rate: html`<span class="rate">${meter(is(2)(list) / list.length, 's-2')}${pct(is(2)(list) / list.length)}</span>` })
  });
  on(el, 'click', '[data-level]', (e, b) => { show(+b.dataset.level); t.refresh(); });
  app.listed = () => t.matches().map(r => r.e);
}

/* ---------- Vendor status ---------- */
export function vendors(el) {
  const all = scoped(), groups = app.model.vendors.map(v => [v, all.filter(e => e.vendor === v)]).filter(g => g[1].length);
  /** One bar per vendor and level: parts in the bar, numbers below it, all three statuses on hover. */
  const cell = (name, list, i, vendor) => {
    const t = totals(i, list), parts = counts(t);
    if (!t.total) return html`<td><span class="zero">–</span></td>`;
    return html`<td>${stack(t, i, name, vendor, 'pct', `${name}, ${LEVELS[i]}: ${num(t.total)} equipment\n` + parts.map(([s, n]) => `${statusText(s)}: ${num(n)} (${pct(n / t.total)})`).join('\n'))}
      <div class="share">${parts.filter(x => x[1]).map(([s, n]) => html`<span><b>${num(n)}/${num(t.total)}</b> ${statusText(s).toLowerCase()}</span>`)}</div></td>`;
  };
  el.innerHTML = html`<div class="toolbar">${legend()}${info(EV)}<span class="grow"></span><button class="btn primary" data-broadcast data-tip="Text with the latest numbers of one vendor, ready to send">${icon('send')}Create broadcast</button>${sourceButton('progress')}</div>
    <div class="cards three">${[0, 1, 2].map(i => html`<section class="card level lv${i + 1}"><header><h3>${LEVELS[i]} status per vendor</h3><p>${app.model.levels[i].name}</p></header>
      <ul class="by-vendor">${groups.map(([v, list]) => [v, totals(i, list)]).filter(x => x[1].total).sort((a, b) => b[1].actual - a[1].actual).map(([v, t]) => html`<li><button class="eq" data-vendor="${v}">${v}</button><small>${num(t.total)} equipment</small><b data-tip="Actual progress">${pct(t.actual)}</b>${stack(t, i, v, v, 'num')}</li>`)}</ul></section>`)}</div>
    <section class="card"><div class="section-head"><h2>All levels</h2><span class="grow"></span>${legend()}</div>
      <div class="table-wrap"><table class="by-level"><thead><tr><th scope="col">Vendor</th>${[0, 1, 2].map(i => html`<th class="n lv${i + 1}" scope="col" data-tip="${CX_INFO[i]}">${LEVELS[i]}</th>`)}</tr></thead>
      <tbody>${groups.map(([v, list]) => html`<tr><th scope="row"><button class="eq" data-vendor="${v}">${v}</button></th>${[0, 1, 2].map(i => cell(v, list, i, v))}</tr>`)}
      <tr class="total"><th scope="row">All vendors</th>${[0, 1, 2].map(i => cell('All vendors', all, i, ''))}</tr></tbody></table></div></section>`;
  on(el, 'click', '[data-vendor]', (e, t) => toEquipment({ vendor: [t.dataset.vendor] }));
  on(el, 'click', '[data-broadcast]', () => openBroadcast(app.vendor.size === 1 ? [...app.vendor][0] : ''));
  on(el, 'click', '[data-go]', (e, t) => toEquipment({ [levelKey(+t.dataset.go)]: [+t.dataset.s], ...(t.dataset.v ? { vendor: [t.dataset.v] } : {}) }));
}

/* ---------- S-curve ---------- */
let curveLevel = -1; // stays on the chosen level while the filter changes
export function scurve(el) {
  const m = app.model, all = m.snap.scurve, byDisc = [...new Set(all.filter(s => s.discipline).map(s => s.level))].sort(), hidden = new Set();
  let view = app.disc.size && byDisc.length ? 'disc' : 'level', level = byDisc.includes(curveLevel) ? curveLevel : byDisc[0];
  const shown = () => view === 'level' ? all.filter(s => !s.discipline).sort((a, b) => a.level - b.level)
    : m.disciplines.filter(d => !app.disc.size || app.disc.has(d)).map(d => all.find(s => s.level === level && s.discipline === d)).filter(Boolean);
  /** [planned, actual] on the data date, also when the curve starts later or ended earlier. */
  const now = s => { const p = s.points, hit = s.byDay.get(m.date); return hit ? [hit[1], hit[2] ?? 0] : m.date < p[0][0] ? [0, 0] : [p[p.length - 1][1], p.filter(q => q[2] !== null).pop()?.[2] ?? 0]; };
  el.innerHTML = html`<div class="toolbar"><div class="tabs" role="tablist"><button role="tab" data-view="level">By overall</button>${byDisc.length ? html`<button role="tab" data-view="disc">By discipline</button>` : ''}</div>
    <div class="seg" role="group" aria-label="Cx level">${byDisc.map(l => html`<button class="lv${l + 1}" data-level="${l}" data-tip="${CX_INFO[l]}">${LEVELS[l]}</button>`)}</div>
    <div class="legend"><button class="key plan" data-hide="1">Planned</button><button class="key actual" data-hide="2">Actual</button></div>${info(EV)}<span class="grow"></span>${sourceButton('progress')}</div>
    <div id="curves" class="cards three"></div><section class="card" id="numbers"></section>`;

  const plots = () => $$('.plot', el).forEach((host, i) => curve(host, shown()[i].points, m.date, hidden));
  function draw() {
    const list = shown(), name = s => s.discipline || LEVELS[s.level];
    $$('[data-view]', el).forEach(b => b.setAttribute('aria-selected', b.dataset.view === view));
    $$('[data-level]', el).forEach(b => b.setAttribute('aria-pressed', +b.dataset.level === level));
    $$('[data-hide]', el).forEach(b => b.setAttribute('aria-pressed', !hidden.has(b.dataset.hide)));
    $('.seg', el).hidden = view === 'level';
    $('#curves', el).innerHTML = html`${list.map(s => html`<section class="card level lv${s.level + 1}"><header><h3>${name(s)}</h3><p>${s.discipline ? LEVELS[s.level] : m.levels[s.level].name}</p></header><div class="plot"></div></section>`)}`;
    plots();
    $('#numbers', el).innerHTML = html`<h2>${view === 'level' ? 'Progress per Cx level' : LEVELS[level] + ' progress per discipline'} on ${day(m.date)}</h2>
      <div class="table-wrap"><table class="matrix"><thead><tr><th scope="col">${view === 'level' ? 'Cx level' : 'Discipline'}</th>${['Items', 'Completed', 'In progress', 'Not started', 'Planned', 'Actual', 'Variance'].map(h => html`<th class="n" scope="col">${h}</th>`)}</tr></thead>
      <tbody>${list.map(s => { const t = totals(s.level, m.eq.filter(e => !s.discipline || e.disc === s.discipline)), [p, a] = now(s); return html`<tr><th scope="row">${name(s)}</th><td class="n">${num(t.total)}</td><td class="n">${num(t.done)}</td><td class="n">${num(t.active)}</td><td class="n">${num(t.idle)}</td><td class="n">${pct(p)}</td><td class="n">${pct(a)}</td><td class="n">${varianceTag((a - p) * 100)}</td></tr>`; })}</tbody></table></div>`;
    cardRows($('#numbers', el));
  }
  app.listed = () => view === 'level' ? m.eq : m.eq.filter(e => e.lv[level]);
  on(el, 'click', '[data-view]', (e, b) => { view = b.dataset.view; draw(); });
  on(el, 'click', '[data-level]', (e, b) => { level = curveLevel = +b.dataset.level; draw(); });
  on(el, 'click', '[data-hide]', (e, b) => { const k = b.dataset.hide; hidden.has(k) ? hidden.delete(k) : hidden.add(k); draw(); });
  draw();
  const ro = new ResizeObserver(() => { if (el.isConnected) plots(); else ro.disconnect(); });
  ro.observe(el);
}

function curve(host, pts, date, hidden) {
  if (!pts.length) { host.innerHTML = emptyState('No S-curve for this selection', 'The workbook has no data series for it.'); return; }
  const W = Math.max(320, host.clientWidth), H = Math.max(280, Math.min(440, W * .42)), L = 46, R = 16, T = 22, B = 30;
  const a = pts[0][0], z = Math.max(pts[pts.length - 1][0], a + 1), x = d => L + (d - a) / (z - a) * (W - L - R), y = v => T + (1 - v) * (H - T - B);
  const path = (k, list = pts) => list.filter(p => p[k] !== null).map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[k]).toFixed(1)).join('');
  // Ahead / behind shading between the two lines, one strip per run of the same sign.
  const known = pts.filter(p => p[2] !== null), areas = [];
  for (let i = 1; i < known.length; i++) {
    const s = known[i][2] >= known[i][1] ? 'ahead' : 'behind', lastA = areas[areas.length - 1];
    if (lastA?.s === s) lastA.p.push(known[i]); else areas.push({ s, p: [known[i - 1], known[i]] });
  }
  const area = p => path(1, p) + [...p].reverse().map(q => 'L' + x(q[0]).toFixed(1) + ' ' + y(q[2]).toFixed(1)).join('') + 'Z';
  const ticks = [], step = Math.max(1, Math.ceil((z - a) / (W / 95)));
  for (let d = a; d <= z; d += step) ticks.push(d);
  host.innerHTML = html`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Planned and actual progress over time">
    ${[0, .25, .5, .75, 1].map(v => html`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`)}
    ${ticks.map(d => html`<text x="${x(d)}" y="${H - 8}" text-anchor="${d === a ? 'start' : x(d) > W - 34 ? 'end' : 'middle'}">${dayShort(d)}</text>`)}
    ${hidden.size ? '' : areas.map(r => html`<path class="${r.s}" d="${area(r.p)}"/>`)}
    ${date >= a && date <= z ? html`<line class="now" x1="${x(date)}" x2="${x(date)}" y1="${T - 6}" y2="${H - B}"/><text class="now-text" x="${x(date)}" y="${T - 10}" text-anchor="${x(date) > W - 80 ? 'end' : 'middle'}">Data date</text>` : ''}
    ${hidden.has('1') ? '' : html`<path class="line plan" d="${path(1)}"/>`}${hidden.has('2') ? '' : html`<path class="line actual" d="${path(2)}"/>`}
    <g class="cross" hidden><line y1="${T}" y2="${H - B}"/><circle class="plan" r="4.5"/><circle class="actual" r="4.5"/></g></svg><div class="plot-tip" hidden></div>`;
  const svg = $('svg', host), cross = $('.cross', host), box = $('.plot-tip', host);
  svg.onpointermove = e => {
    const px = e.clientX - svg.getBoundingClientRect().left, p = pts[Math.max(0, Math.min(pts.length - 1, Math.round((px - L) / (W - L - R) * (pts.length - 1))))], cx = x(p[0]);
    cross.removeAttribute('hidden');
    $('line', cross).setAttribute('x1', cx); $('line', cross).setAttribute('x2', cx);
    [['.plan', 1], ['.actual', 2]].forEach(([s, k]) => { const c = $(s, cross), off = p[k] === null || hidden.has(String(k)); c.style.display = off ? 'none' : ''; if (!off) { c.setAttribute('cx', cx); c.setAttribute('cy', y(p[k])); } });
    box.hidden = false;
    box.innerHTML = html`<b>${day(p[0])}</b><span>Planned <b>${pct(p[1])}</b></span><span>Actual <b>${pct(p[2])}</b></span>${p[2] === null ? '' : html`<span>Variance ${varianceTag((p[2] - p[1]) * 100)}</span>`}`;
    box.style.left = Math.min(W - 170, cx + 14) + 'px';
  };
  svg.onpointerleave = () => { cross.setAttribute('hidden', ''); box.hidden = true; };
}

/* ---------- Equipment ---------- */
let updates = ''; // which new data is shown: '' none, 'all', or level-status such as '0-2'. Stays while the filters change
export function equipment(el, params) {
  if (params?.filters) updates = params.updates || '';
  el.innerHTML = html`<section class="card updates" role="group" aria-label="New data"></section><div id="totals" class="cards three"></div><section class="card" id="t"></section>`;
  /** Level-status of every status that changed in the latest Daily Cx Work Summary. */
  const news = e => [0, 1, 2].filter(i => e.lv[i] && e.lv[i].now !== e.lv[i].before).map(i => i + '-' + e.lv[i].now);
  const isNew = (e, i) => updates && e.lv[i].now !== e.lv[i].before;
  let t = null;
  /** The numbers follow every other filter of the table. */
  const drawUpdates = () => {
    const list = t.matches('', scoped()).map(news).filter(x => x.length), count = {};
    for (const k of list.flat()) count[k] = (count[k] || 0) + 1;
    if (updates && updates !== 'all') count[updates] ||= 0;
    const button = (k, n, text, level = '') => html`<button class="btn ${level}" data-new="${k}" aria-pressed="${updates === k}">${level ? html`<i class="sw"></i>` : ''}<b>${n}</b>${text}</button>`;
    $('.updates', el).innerHTML = html`<h2>New data as of ${day(fileDate())}</h2>${list.length || updates ? html`${button('all', num(list.length), 'equipment updated')}${Object.keys(count).sort().map(k => { const [i, s] = k.split('-'); return button(k, '+' + num(count[k]), `${LEVELS[i]} ${statusText(s).toLowerCase()}`, 'lv' + (+i + 1)); })}${updates ? html`<button class="btn link" data-new="">Show all equipment</button>` : ''}` : html`<span class="soft">No status changes reported</span>`}`;
  };
  t = table($('#t', el), {
    id: 'equipment', rows: () => updates ? scoped().filter(e => updates === 'all' ? news(e).length : news(e).includes(updates)) : scoped(), unit: 'equipment', source: 'progress', label: 'Equipment', filters: params?.filters, query: params?.query, search: e => [e.id, e.alias, e.desc, e.type, e.vendor].join(' '), placeholder: 'Search ID, description or vendor',
    columns: [{ k: 'id', label: 'Equipment ID', w: 15, get: e => e.id, cell: eqLink }, { k: 'desc', label: 'Description', w: 11, get: e => e.desc }, { k: 'type', label: 'Type', w: 7.8, get: e => e.type }, { k: 'vendor', label: 'Vendor', w: 6.6, get: e => e.vendor }, { k: 'disc', label: 'Discipline', w: 6.6, get: e => e.disc },
      ...[0, 1, 2].map(i => ({ k: levelKey(i), label: LEVELS[i] + ' Status', w: 7.4, get: e => e.lv[i]?.now, text: statusText, cell: e => e.lv[i] ? html`${badge(e.lv[i].now)}${isNew(e, i) ? under('was ' + statusText(e.lv[i].before).toLowerCase()) : ''}` : '' }))],
    onRows: rows => { if (t) drawUpdates(); $('#totals', el).innerHTML = html`${[0, 1, 2].map(i => { const t = totals(i, rows); return html`<section class="card level lv${i + 1}"><header><h3>${LEVELS[i]}</h3><p>${app.model.levels[i].name}</p></header>${stack(t, i, LEVELS[i], '', 'pct')}${countList(t, i)}</section>`; })}`; }
  });
  drawUpdates();
  on(el, 'click', '[data-go]', (e, b) => t.set(levelKey(+b.dataset.go), [+b.dataset.s]));
  on(el, 'click', '[data-new]', (e, b) => { updates = updates === b.dataset.new ? '' : b.dataset.new; t.refresh(); });
  app.listed = () => t.matches();
}

/* ---------- Equipment detail panel (opened from any menu) ---------- */
export function equipmentPanel(id) {
  const e = app.model.byId.get(id);
  if (!e) return;
  const p = sidePanel(e.id, html`<dl class="rows">${[['Description', e.desc], ['Type', e.type], ['Vendor', e.vendor], ['Discipline', e.disc], ['Name in Cx Schedule', e.alias]].filter(x => x[1]).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
    <h3>Schedule and progress</h3><ul class="level-list">${LEVELS.map((l, i) => { const c = e.lv[i]; return html`<li class="lv${i + 1}"><b data-tip="${CX_INFO[i]}">${l}</b>${c ? html`<span>${c.start === null ? 'No dates' : day(c.start) + ' to ' + day(c.finish)}</span>${c.now === null ? html`<span class="zero">Not reported</span>` : badge(c.overdue ? 'overdue' : c.now, c.overdue ? statusText(c.now) + ', overdue ' + plural(app.model.date - c.finish, 'day') : '')}${c.remark ? html`<small>${c.remark}</small>` : ''}` : html`<span class="zero">${i > 2 ? 'System test, not planned by Equipment ID' : 'No line in the schedule'}</span>`}</li>`; })}</ul>
    <h3>Status history</h3><div id="hist" class="soft">Loading history…</div>`);
  ask('getEquipmentHistory', { id }).then(h => {
    $('#hist', p).innerHTML = h.length ? html`<ul class="history">${[...h].reverse().map(x => html`<li><b>${day(x.on)}</b><span>${x.level}: ${statusText(x.from)} to ${statusText(x.to).toLowerCase()}</span></li>`)}</ul>` : html`<p>No status changes recorded since this dashboard went live.</p>`;
  }).catch(err => { if (p.isConnected) $('#hist', p).textContent = err.message; });
}

/* ---------- Issue log ---------- */
export function issues(el) {
  el.innerHTML = html`<section class="card">${emptyState('The issue log is not connected yet', 'The Daily Cx Work Summary has no Issue Log sheet. Issues will appear here once that sheet is added.')}</section>`;
}
