// Load Bank Plan: the racks of one data hall, drawn to scale from the rack layout drawing, with the
// load banks of the arrangement workbook. Changes made here are a simulation: they stay in this tab only.
import { app, api, ask, html, $, $$, on, icon, info, toast, dialog, confirmBox, emptyState, plural, stamp, calm, cardRows } from './core.js';
import { unpack } from './model.js';

const U = 56; // drawing units per metre; at zoom 1 one unit is one pixel
const TOP = 58, SIDE = 46, FOOT = 74; // room around the racks for titles and totals
const CELL = 1.4 * U / 4, RACK_H = .6 * U;
const KINDS = { liquid: 'Liquid rack', server: 'Server rack', network: 'Network rack', corp: 'Corp rack', sec: 'Sec rack', empty: 'Empty rack' };
const BANKS = [['LC 1', 'LC'], ['AC 1', 'AC'], ['LC 2', 'LC'], ['AC 2', 'AC']]; // the four columns of a rack, left to right
const BLOCKS = ['A', 'B', 'C', 'D'];
const LIMIT = 1000; // kW per load bank

let store = null; // { gz, layout, plans }
const edits = new Map(); // 'DH1|100' -> Map(rack -> [id, lc, ac, lc, ac, blocks])
const view = { tab: 'layout', load: 100, zoom: {}, rack: '', focus: '', kind: '', calc: '' };

const kw = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const share = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : '–';
const hallName = h => 'Data Hall ' + h.slice(2);
const mod = (hall, load) => edits.get(hall + '|' + load);
const kindOf = k => [KINDS[k], store.layout.rated[k] ? store.layout.rated[k] + ' kW' : '']; // the ratings come with the layout: they are project data
const loadsOf = plan => Object.keys(plan.loads).map(Number).sort((a, b) => b - a);

/** The racks of one hall at one load, with the simulated changes: [{ row, set, racks }] in drawing order. */
function racksOf(hall, load, original) {
  const rows = store.plans[hall].loads[load], changed = original ? null : mod(hall, load);
  return store.layout.halls[hall].rows.map(r => ({ row: r.row, set: rows[r.row].set, racks: rows[r.row].racks.map(x => changed?.get(x[0]) || x) }));
}

/** Everything the summaries show, counted from the load banks themselves. */
function totals(rows) {
  const sum = () => ({ ac: 0, lc: 0, nac: 0, nlc: 0 }), all = { ...sum(), racks: 0, places: 0, rows: [], blocks: new Map() };
  for (const r of rows) {
    const t = { ...sum(), row: r.row, set: r.set, racks: 0, places: r.racks.length, blocks: {}, values: {} };
    for (const x of r.racks) {
      if (x[1] || x[2] || x[3] || x[4]) t.racks++;
      BANKS.forEach(([, type], i) => {
        const v = x[i + 1], b = x[5][i], k = type.toLowerCase(), name = b + r.set;
        t.blocks[b] ||= sum();
        if (!all.blocks.has(name)) all.blocks.set(name, sum());
        if (!v) return;
        for (const s of [t, t.blocks[b], all, all.blocks.get(name)]) { s[k] += v; s['n' + k]++; }
        const list = t.values[type + b] ||= new Map();
        list.set(v, (list.get(v) || 0) + 1);
      });
    }
    all.racks += t.racks; all.places += t.places;
    all.rows.push(t);
  }
  all.blocks = [...all.blocks].sort((a, b) => a[0].slice(1).localeCompare(b[0].slice(1)) || a[0].localeCompare(b[0]));
  return all;
}

/** Racks where the drawing and the workbook disagree: a load on an empty rack, or a liquid rack without LC. */
function mismatches(hall) {
  const plan = store.plans[hall], full = Math.max(...loadsOf(plan)), out = [];
  store.layout.halls[hall].rows.forEach(r => plan.loads[full][r.row].racks.forEach((x, i) => {
    const kind = r.racks[i][1], load = x[1] + x[2] + x[3] + x[4], lc = x[1] + x[3];
    if (kind === 'empty' && load) out.push([x[0], `empty rack on the drawing, ${kw(load)} kW in the workbook`]);
    else if (kind === 'liquid' && !lc) out.push([x[0], 'liquid rack on the drawing, no LC load in the workbook']);
    else if (kind !== 'liquid' && lc) out.push([x[0], `${kindOf(kind)[0].toLowerCase()} on the drawing, LC load in the workbook`]);
  }));
  return out;
}

/* ---------- Page ---------- */
export async function loadBankPage(el, p, hall) {
  el.innerHTML = html`<section class="card skeleton tall" role="status" aria-label="Loading the load bank plan"></section>`;
  const d = await ask('getLoadBank');
  if (!el.isConnected) return;
  const dev = app.user.role === 'developer';
  if (d.empty) {
    el.innerHTML = html`<section class="card">${emptyState('The rack layout hasn’t been added yet', dev ? 'Upload BSS_Load_Bank_Layout.json to the BSS_Data folder in Google Drive, then check again.' : 'The racks appear here after a developer has added the layout.', html`<button class="btn" data-again>Check again</button>`)}</section>`;
    $('[data-again]', el).onclick = () => { app.kept.delete('getLoadBank{}'); app.go('cgk1/' + hall.toLowerCase()); };
    return;
  }
  if (store?.gz !== d.gz) store = { gz: d.gz, ...await unpack(d.gz) };
  if (!el.isConnected) return;
  if (view.hall !== hall) { view.hall = hall; view.rack = ''; view.focus = ''; view.calc = ''; }
  const plan = store.plans[hall], loads = plan ? loadsOf(plan) : [];
  if (plan && !loads.includes(view.load)) view.load = loads[0];

  el.innerHTML = html`<div class="lb" style="${Object.entries(plan?.palette || {}).map(([b, c]) => `--${b}:${c.head};--${b}lc:${c.lc};--${b}ac:${c.ac};`).join('')}">
    <div class="lb-bar"><div class="seg" role="group" aria-label="View">${[['layout', 'Rack layout'], ['load', 'Load bank detail'], ['phase', 'Detail per phase']].map(([k, t]) => html`<button data-tab="${k}" aria-pressed="${view.tab === k}">${t}</button>`)}</div><span class="grow"></span>
      ${plan ? html`<span class="source-name" data-tip="${plan.file}">${icon('file')}<span>Updated ${stamp(plan.updatedAt)}</span></span>` : ''}
      ${dev ? html`<button class="btn" data-upload>${icon('upload')}Update from Excel</button>` : ''}</div>
    <div class="lb-view"></div></div>`;
  const draw = () => {
    // A new element for each view, so that the handlers of the previous view go with it.
    const old = $('.lb-view', el), box = old.cloneNode(false);
    old.replaceWith(box);
    if (view.tab === 'phase') box.innerHTML = html`<section class="card">${emptyState('Coming soon', `The load per phase of ${hallName(hall)} will be added here.`)}</section>`;
    else if (view.tab === 'layout') layoutView(box, hall);
    else if (!plan) box.innerHTML = html`<section class="card">${emptyState(`No load bank plan for ${hallName(hall)} yet`, dev ? `Upload the arrangement workbook of ${hall}.` : 'The plan appears here after a developer has uploaded it.', dev ? html`<button class="btn primary" data-upload>Update from Excel</button>` : '')}</section>`;
    else loadView(box, hall);
  };
  on(el, 'click', '[data-tab]', (e, b) => {
    view.tab = b.dataset.tab;
    $$('[data-tab]', el).forEach(x => x.setAttribute('aria-pressed', x === b));
    draw();
  });
  on(el, 'click', '[data-upload]', () => uploadDialog(hall));
  draw();
}

/* ---------- Drawing ---------- */
/** The plan as SVG. cells: load banks instead of rack types. Racks are focusable with the arrow keys. */
function drawing(hall, cells) {
  const h = store.layout.halls[hall], rows = store.plans[hall] ? racksOf(hall, view.load, true) : null, w = Math.round(h.w * U + SIDE * 2), tall = Math.round(h.h * U + TOP + FOOT);
  const X = m => +(m * U + SIDE).toFixed(1), Y = m => +(m * U + TOP).toFixed(1), size = m => +(m * U).toFixed(1);
  const heads = (x, y, set) => [0, 2].map(p => html`<rect class="head" x="${p * CELL}" y="${y}" width="${CELL * 2}" height="14" fill="var(--${x[5][p]})"/><text class="head-t" x="${(p + 1) * CELL}" y="${y + 10.5}">${x[5][p] + set}</text>`);
  return html`<svg class="lb-plan ${cells ? 'cells' : ''}" viewBox="0 0 ${w} ${tall}" data-w="${w}" role="group" aria-label="${hallName(hall)}, ${plural(h.rows.reduce((n, r) => n + r.racks.length, 0), 'rack')}. Use the arrow keys to move between racks.">
    ${h.aisles.map(([x, y, aw, ah]) => html`<g class="aisle"><rect x="${X(x)}" y="${Y(y)}" width="${size(aw)}" height="${size(ah)}"/><text transform="translate(${X(x + aw / 2)} ${Y(y + ah / 2)}) rotate(-90)">Hot aisle containment</text></g>`)}
    ${h.columns.map(([x, y, cw, ch]) => html`<rect class="column" x="${X(x)}" y="${Y(y)}" width="${size(cw)}" height="${size(ch)}"/>`)}
    ${h.rows.map((r, n) => {
      const first = Y(r.racks[0][0]), last = Y(r.racks.at(-1)[0]) + RACK_H, racks = rows?.[n].racks, right = r.back === 'right', mid = RACK_H / 2 + 3.5;
      return html`<g class="row" data-row="${r.row}" transform="translate(${X(r.x)} 0)"><text class="title" x="${CELL * 2}" y="${first - (cells ? 36 : 12)}">ROW ${r.row}</text>
        ${cells ? html`${heads(racks[0], first - 30, rows[n].set)}${heads(racks.at(-1), last + 16, rows[n].set)}${BANKS.map(([, t], i) => html`<text class="kind" x="${CELL * (i + .5)}" y="${first - 5}">${t}</text><text class="kind" x="${CELL * (i + .5)}" y="${last + 11.5}">${t}</text>`)}<text class="row-kw" x="${CELL * 2}" y="${last + 46}"></text>` : ''}
        ${r.racks.map(([y, kind], i) => {
          const id = racks?.[i][0] || `${r.row}, position ${i + 1}`;
          return html`<g class="rack" data-rack="${id}" data-kind="${kind}" data-n="${n}" data-i="${i}" transform="translate(0 ${Y(y)})" role="button" tabindex="-1">
            ${cells ? html`${BANKS.map((b, c) => html`<rect class="c" x="${CELL * c}" width="${CELL}" height="${RACK_H}"/><text class="v" x="${CELL * (c + .5)}" y="${mid + .5}"></text>`)}<text class="total ${right ? 'before' : ''}" x="${right ? -5 : CELL * 4 + 5}" y="${mid}"></text>`
              : html`<rect class="t" width="${CELL * 4}" height="${RACK_H}" fill="var(--k-${kind})" stroke="${store.layout.colours[kind]}"/><text class="type" x="${CELL * 2}" y="${mid}">${kindOf(kind)[0].replace(' rack', '')} ${kindOf(kind)[1]}</text>`}
            <rect class="edge" width="${CELL * 4}" height="${RACK_H}"/>${racks ? html`<text class="no ${right ? '' : 'before'}" x="${right ? CELL * 4 + 6 : -6}" y="${mid}">${id}</text>` : ''}</g>`;
        })}</g>`;
    })}</svg>`;
}

const viewer = (hall, cells) => html`<div class="lb-frame"><div class="lb-scroll">${drawing(hall, cells)}</div>
  <div class="lb-tools">${[['in', 'plus', 'Zoom in'], ['out', 'minus', 'Zoom out'], ['fit', 'fit', 'Show the whole hall']].map(([k, i, t]) => html`<button class="btn icon" data-zoom="${k}" data-tip="${t}" aria-label="${t}">${icon(i)}</button>`)}</div></div>`;

/** Zoom, drag to move, and arrow keys. pick(id) runs when a rack is chosen. */
function navigate(root, hall, pick) {
  const box = $('.lb-scroll', root), svg = $('.lb-plan', root), w = +svg.dataset.w;
  const fit = () => (box.clientWidth - 2) / w;
  const set = (z, at) => {
    const old = view.zoom[hall] || 1, r = box.getBoundingClientRect(), cx = at ? at.clientX - r.left : box.clientWidth / 2, cy = at ? at.clientY - r.top : box.clientHeight / 2;
    z = Math.max(Math.min(fit(), .9), Math.min(3, z));
    const kx = (box.scrollLeft + cx) / old, ky = (box.scrollTop + cy) / old;
    view.zoom[hall] = z;
    svg.style.width = w * z + 'px';
    svg.classList.toggle('far', z < .72); // the text would be too small to read
    box.scrollLeft = kx * z - cx; box.scrollTop = ky * z - cy;
  };
  // Opens as large as needed to read the numbers. A wide hall then scrolls sideways.
  set(view.zoom[hall] || Math.max(fit(), .9));
  box.scrollLeft = 0; box.scrollTop = 0;
  on(root, 'click', '[data-zoom]', (e, b) => { const k = b.dataset.zoom; set(k === 'fit' ? fit() : view.zoom[hall] * (k === 'in' ? 1.25 : .8)); });
  box.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); set(view.zoom[hall] * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e); }, { passive: false });
  let drag = null, moved = false;
  box.addEventListener('pointerdown', e => { moved = false; if (e.pointerType === 'mouse' && e.button === 0) drag = { x: e.clientX, y: e.clientY, l: box.scrollLeft, t: box.scrollTop }; });
  box.addEventListener('pointermove', e => {
    if (!drag || (!moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5)) return;
    if (!moved) { moved = true; box.setPointerCapture(e.pointerId); box.classList.add('moving'); }
    box.scrollLeft = drag.l - e.clientX + drag.x; box.scrollTop = drag.t - e.clientY + drag.y;
  });
  ['pointerup', 'pointercancel'].forEach(t => box.addEventListener(t, () => { drag = null; box.classList.remove('moving'); }));
  const racks = $$('.rack', svg), byPlace = new Map(racks.map(g => [g.dataset.n + '|' + g.dataset.i, g]));
  const current = g => { $('.rack[tabindex="0"]', svg)?.setAttribute('tabindex', '-1'); g.setAttribute('tabindex', '0'); };
  current(racks.find(g => g.dataset.rack === view.rack) || racks[0]);
  on(svg, 'click', '.rack', (e, g) => { if (!moved) { current(g); pick(g.dataset.rack); } });
  svg.addEventListener('keydown', e => {
    const g = e.target.closest('.rack');
    if (!g) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); return pick(g.dataset.rack); }
    const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    const n = +g.dataset.n + step[0], y = x => x.getBoundingClientRect().y, away = x => Math.abs(y(x) - y(g));
    const to = step[0] ? racks.filter(x => +x.dataset.n === n).sort((a, b) => away(a) - away(b))[0] : byPlace.get(n + '|' + (+g.dataset.i + step[1]));
    if (to) { current(to); to.focus(); }
  });
  /** Scrolls only the plan, sideways and down, until the element is in the middle. */
  return target => {
    const r = target.getBoundingClientRect(), b = box.getBoundingClientRect();
    box.scrollBy({ left: r.left + r.width / 2 - b.left - b.width / 2, top: r.top + r.height / 2 - b.top - b.height / 2, behavior: calm() ? 'auto' : 'smooth' });
  };
}

/* ---------- Rack layout ---------- */
function layoutView(box, hall) {
  const h = store.layout.halls[hall], colours = store.layout.colours, count = {};
  h.rows.forEach(r => r.racks.forEach(([, k]) => { count[k] = (count[k] || 0) + 1; }));
  box.innerHTML = html`<section class="card"><div class="section-head"><h2>${hallName(hall)}</h2><span class="soft">${plural(h.rows.reduce((n, r) => n + r.racks.length, 0), 'rack')} in ${h.rows.length} rows, ${count.empty || 0} of them empty</span></div>
    <div class="lb-kinds" role="group" aria-label="Rack types">${Object.keys(KINDS).filter(k => count[k]).map(k => html`<button class="btn" data-pick="${k}" aria-pressed="${view.kind === k}"><i class="sw" style="background:var(--k-${k});border-color:${colours[k]}"></i>${kindOf(k)[0]}${kindOf(k)[1] ? html` <span class="soft">${kindOf(k)[1]}</span>` : ''}<b>${count[k]}</b></button>`)}
      <span class="lb-key"><i class="sw col"></i>Building column</span><span class="lb-key"><i class="sw hac"></i>Hot aisle containment</span></div>
    ${viewer(hall, false)}<p class="lb-picked" role="status">Select a rack to see its type and size.</p></section>`;
  const svg = $('.lb-plan', box), racks = new Map($$('.rack', svg).map(g => [g.dataset.rack, g]));
  const dim = () => racks.forEach(g => g.classList.toggle('off', !!view.kind && g.dataset.kind !== view.kind));
  racks.forEach((g, id) => { const [n, r] = kindOf(g.dataset.kind), t = `${id}: ${n.toLowerCase()}${r && ', ' + r}`; g.dataset.tip = t; g.setAttribute('aria-label', t); });
  const pick = id => {
    view.rack = id;
    const g = racks.get(id), row = h.rows[g.dataset.n], [name, rated] = kindOf(g.dataset.kind), [depth, width] = store.layout.rack;
    racks.forEach(x => x.classList.toggle('sel', x === g));
    $('.lb-picked', box).innerHTML = html`<b>${id}</b> ${name}${rated ? ', ' + rated : ''}. ROW ${row.row}, position ${+g.dataset.i + 1} of ${row.racks.length} from the top. ${width} × ${depth} m.`;
  };
  navigate(box, hall, pick);
  on(box, 'click', '[data-pick]', (e, b) => {
    view.kind = view.kind === b.dataset.pick ? '' : b.dataset.pick;
    $$('[data-pick]', box).forEach(x => x.setAttribute('aria-pressed', x.dataset.pick === view.kind));
    dim();
  });
  dim();
  if (racks.has(view.rack)) pick(view.rack);
}

/* ---------- Load bank detail ---------- */
function loadView(box, hall) {
  const plan = store.plans[hall], loads = loadsOf(plan), wrong = mismatches(hall), moved = plan.moved || [];
  box.innerHTML = html`<div class="lb-loads"><div class="seg" role="group" aria-label="Load">${loads.map(l => html`<button data-load="${l}" aria-pressed="${l === view.load}">${l}% load</button>`)}</div>
      <span class="lb-state" role="status"></span><button class="btn" data-reset>${icon('refresh')}Reset to Default</button></div>
    <section class="card lb-sum"></section>
    ${wrong.length ? html`<details class="card lb-note"><summary>${plural(wrong.length, 'rack')} in the workbook ${wrong.length === 1 ? 'does' : 'do'} not match the rack type on the drawing</summary><ul>${wrong.map(([id, t]) => html`<li><button class="btn link" data-go="${id}">${id}</button> ${t}</li>`)}</ul></details>` : ''}
    ${moved.length ? html`<details class="card lb-note moved"><summary>${plural(moved.length, 'rack')} ${moved.length === 1 ? 'follows' : 'follow'} the drawing, not the workbook</summary><ul>${moved.map(([to, from]) => html`<li><button class="btn link" data-go="${to}">${to}</button> has the load of ${from} in the workbook</li>`)}</ul></details>` : ''}
    <section class="card"><div class="section-head"><h2>Load bank arrangement</h2>${info('Each rack has two LC and two AC load banks. The color is the BLOCK that feeds the load bank. Pale load banks have no load.')}<span class="grow"></span><span class="legend"><span><i class="sw pale"></i>No load</span><span><i class="sw edited"></i>Changed in this simulation</span></span></div>
      <div class="lb-main">${viewer(hall, true)}<aside class="lb-panel" aria-label="Selected rack" hidden></aside></div><p class="note">Select a rack to see or change its load banks. Drag to move the plan, or hold Ctrl and scroll to zoom.</p></section>
    <section class="card"><h2>Load per ROW</h2><div class="table-wrap" id="lb-rows"></div></section>
    <section class="card"><h2>Load per ROW and BLOCK</h2><div class="table-wrap" id="lb-blocks"></div></section>
    <section class="card"><div class="section-head"><h2>Calculation</h2>${info('kW of one load bank × number of load banks with that load = total kW.')}<span class="grow"></span><label class="field-inline">ROW<select id="lb-calc">${store.layout.halls[hall].rows.map(r => html`<option>${r.row}</option>`)}</select></label></div><div class="table-wrap" id="lb-values"></div></section>
    <section class="card"><h2>All data halls</h2><div class="table-wrap" id="lb-halls"></div></section>`;
  const svg = $('.lb-plan', box), panel = $('.lb-panel', box);
  const cells = new Map($$('.rack', svg).map(g => [g.dataset.rack, { g, c: $$('.c', g), v: $$('.v', g), total: $('.total', g) }]));

  /** Shows the numbers of the chosen load on the plan. */
  const paint = () => {
    const base = racksOf(hall, view.load, true);
    racksOf(hall, view.load).forEach((r, n) => {
      let sum = 0;
      r.racks.forEach((x, k) => {
        const { g, c, v, total } = cells.get(x[0]), was = base[n].racks[k], all = x[1] + x[2] + x[3] + x[4];
        sum += all;
        for (let i = 0; i < 4; i++) {
          const b = x[5][i], load = x[i + 1], off = view.focus && view.focus !== b + r.set, text = load && !off ? kw(load) : '';
          c[i].setAttribute('class', `c${load ? '' : ' zero'}${off ? ' off' : ''}${was[i + 1] !== load || was[5][i] !== b ? ' edited' : ''}`);
          c[i].style.cssText = `--c:var(--${b}${BANKS[i][1].toLowerCase()})`;
          v[i].textContent = text;
          v[i].classList.toggle('long', text.length > 3);
        }
        total.textContent = all ? kw(all) : '';
        g.classList.toggle('sel', x[0] === view.rack);
        const t = `${x[0]}: AC ${kw(x[2] + x[4])} kW, LC ${kw(x[1] + x[3])} kW`;
        g.dataset.tip = t; g.setAttribute('aria-label', t);
      });
      $(`.row[data-row="${r.row}"] .row-kw`, svg).textContent = kw(sum) + ' kW';
    });
  };

  const summary = () => {
    const t = totals(racksOf(hall, view.load)), d = totals(racksOf(hall, view.load, true)), total = t.ac + t.lc, n = mod(hall, view.load)?.size || 0;
    const diff = (a, b) => Math.abs(a - b) > .001 ? html` <small class="lb-diff">${a > b ? '+' : '−'}${kw(Math.abs(a - b))}</small>` : '';
    $('.lb-state', box).textContent = n ? `Simulation: ${plural(n, 'rack')} changed at ${view.load}%` : 'Values from the workbook';
    $('[data-reset]', box).disabled = !n;
    $$('[data-load]', box).forEach(b => { b.setAttribute('aria-pressed', +b.dataset.load === view.load); b.toggleAttribute('data-edits', !!mod(hall, b.dataset.load)?.size); });
    $('.lb-sum', box).innerHTML = html`<div class="lb-total"><h2>Total load, ${hallName(hall)} at ${view.load}%</h2><p class="figure"><strong>${kw(total)}</strong><span>kW</span>${diff(total, d.ac + d.lc)}</p>
        <div class="lb-share" aria-hidden="true"><i class="ac" style="flex-grow:${t.ac}"></i><i class="lc" style="flex-grow:${t.lc}"></i></div>
        <dl><div><dt><i class="sw ac"></i>AC load</dt><dd>${kw(t.ac)} kW${diff(t.ac, d.ac)}</dd><dd>${share(t.ac, total)}</dd></div><div><dt><i class="sw lc"></i>LC load</dt><dd>${kw(t.lc)} kW${diff(t.lc, d.lc)}</dd><dd>${share(t.lc, total)}</dd></div></dl>
        <p class="soft">${plural(t.racks, 'rack')} with load. ${t.nac} AC and ${t.nlc} LC load banks.</p></div>
      <div class="lb-blocks" role="group" aria-label="Load per BLOCK">${t.blocks.map(([name, b]) => html`<button data-block="${name}" aria-pressed="${view.focus === name}" data-tip="Show only BLOCK-${name} on the plan" style="--h:var(--${name[0]});--b:var(--${name[0]}ac)"><b>BLOCK-${name}</b><strong>${kw(b.ac + b.lc)} <small>kW</small></strong><span>AC ${kw(b.ac)}</span><span>LC ${kw(b.lc)}</span></button>`)}</div>`;
    tables(t);
  };

  const part = b => b ? html`<td class="n">${kw(b.ac)}</td><td class="n">${kw(b.lc)}</td><td class="n"><b>${kw(b.ac + b.lc)}</b></td>` : html`<td class="n"></td><td class="n"></td><td class="n"></td>`;
  const tables = t => {
    const sets = [...new Set(t.rows.map(r => r.set))], found = new Map(t.blocks), none = { ac: 0, lc: 0 };
    $('#lb-rows', box).innerHTML = html`<table><thead><tr><th>ROW</th><th class="n">Racks</th><th class="n">Racks with load</th><th class="n">AC load banks</th><th class="n">LC load banks</th><th class="n">AC load (kW)</th><th class="n">LC load (kW)</th><th class="n">Total (kW)</th></tr></thead>
      <tbody>${t.rows.map(r => html`<tr><th><button class="btn link" data-row-go="${r.row}" data-tip="Show ROW ${r.row} on the plan">ROW ${r.row}</button></th><td class="n">${r.places}</td><td class="n">${r.racks}</td><td class="n">${r.nac}</td><td class="n">${r.nlc}</td><td class="n">${kw(r.ac)}</td><td class="n">${kw(r.lc)}</td><td class="n"><b>${kw(r.ac + r.lc)}</b></td></tr>`)}
      <tr class="total"><th>Total</th><td class="n">${t.places}</td><td class="n">${t.racks}</td><td class="n">${t.nac}</td><td class="n">${t.nlc}</td><td class="n">${kw(t.ac)}</td><td class="n">${kw(t.lc)}</td><td class="n"><b>${kw(t.ac + t.lc)}</b></td></tr></tbody></table>`;
    $('#lb-blocks', box).innerHTML = html`<table class="lb-by"><thead><tr><th rowspan="2">ROW</th>${BLOCKS.map(b => html`<th class="n" colspan="3" style="--h:var(--${b})">BLOCK-${b}${sets.length === 1 ? sets[0] : ''}</th>`)}</tr><tr>${BLOCKS.map(() => html`<th class="n">AC (kW)</th><th class="n">LC (kW)</th><th class="n">Total</th>`)}</tr></thead>
      <tbody>${t.rows.map(r => html`<tr><th>ROW ${r.row}${sets.length > 1 ? html` <small class="soft">A${r.set} to D${r.set}</small>` : ''}</th>${BLOCKS.map(b => part(r.blocks[b]))}</tr>`)}
      ${sets.map(s => html`<tr class="total"><th>Total${sets.length > 1 ? ` A${s} to D${s}` : ''}</th>${BLOCKS.map(b => part(found.get(b + s) || none))}</tr>`)}</tbody></table>`;
    calc(t);
    const sum = {}, halls = Object.keys(store.layout.halls), body = halls.map(h => html`<tr class="${h === hall ? 'here' : ''}"><th>${hallName(h)}${[...edits].some(([k, m]) => k.startsWith(h + '|') && m.size) ? html` <small class="soft">simulated</small>` : ''}</th>${loads.map(l => {
      if (!store.plans[h]?.loads[l]) return part(null);
      const x = totals(racksOf(h, l)), s = sum[l] ||= { ac: 0, lc: 0 };
      s.ac += x.ac; s.lc += x.lc;
      return part(x);
    })}</tr>`);
    $('#lb-halls', box).innerHTML = html`<table class="lb-by"><thead><tr><th rowspan="2">Data hall</th>${loads.map(l => html`<th class="n ${l === view.load ? 'now' : ''}" colspan="3">${l}% load</th>`)}</tr><tr>${loads.map(() => html`<th class="n">AC (kW)</th><th class="n">LC (kW)</th><th class="n">Total</th>`)}</tr></thead>
      <tbody>${body}<tr class="total"><th>Total</th>${loads.map(l => part(sum[l]))}</tr></tbody></table>`;
    cardRows(box);
  };

  /** Load bank kW × number of load banks, per BLOCK, for one ROW. */
  const calc = t => {
    const pick = $('#lb-calc', box), r = t.rows.find(x => x.row === (view.calc || view.rack[0])) || t.rows[0], gap = html`<td class="n"></td><td class="n"></td><td class="n"></td>`;
    pick.value = r.row;
    const lines = type => {
      const lists = BLOCKS.map(b => [...(r.values[type + b] || [])].sort((x, y) => x[0] - y[0])), k = type.toLowerCase();
      return html`${Array.from({ length: Math.max(1, ...lists.map(l => l.length)) }, (_, i) => html`<tr><th>${type}</th>${lists.map(l => l[i] ? html`<td class="n">${kw(l[i][0])}</td><td class="n">${l[i][1]}</td><td class="n">${kw(l[i][0] * l[i][1])}</td>` : gap)}</tr>`)}
        <tr class="total"><th>Total ${type}</th>${BLOCKS.map(b => html`<td class="n"></td><td class="n">${r.blocks[b]?.['n' + k] || 0}</td><td class="n"><b>${kw(r.blocks[b]?.[k] || 0)}</b></td>`)}</tr>`;
    };
    $('#lb-values', box).innerHTML = html`<table class="lb-by"><thead><tr><th rowspan="2">ROW ${r.row}</th>${BLOCKS.map(b => html`<th class="n" colspan="3" style="--h:var(--${b})">BLOCK-${b}${r.set}</th>`)}</tr><tr>${BLOCKS.map(() => html`<th class="n">kW each</th><th class="n">Load banks</th><th class="n">Total kW</th>`)}</tr></thead>
      <tbody>${lines('AC')}${lines('LC')}<tr class="total"><th>AC and LC</th>${BLOCKS.map(b => html`<td class="n"></td><td class="n">${(r.blocks[b]?.nac || 0) + (r.blocks[b]?.nlc || 0)}</td><td class="n"><b>${kw((r.blocks[b]?.ac || 0) + (r.blocks[b]?.lc || 0))}</b></td>`)}</tr></tbody></table>`;
    cardRows($('#lb-values', box));
  };
  const recalc = () => calc(totals(racksOf(hall, view.load)));

  /* The selected rack: its four load banks, and its load at every step */
  const find = (id, load, original) => { for (const r of racksOf(hall, load, original)) { const x = r.racks.find(y => y[0] === id); if (x) return { x, set: r.set }; } };
  const sums = () => {
    const { x } = find(view.rack, view.load);
    $('.lb-rack-sum', panel).innerHTML = html`<div><dt>AC load</dt><dd>${kw(x[2] + x[4])} kW</dd></div><div><dt>LC load</dt><dd>${kw(x[1] + x[3])} kW</dd></div><div><dt>Total</dt><dd>${kw(x[1] + x[2] + x[3] + x[4])} kW</dd></div>`;
    $('.lb-steps', panel).innerHTML = html`<table><thead><tr><th>Load</th><th class="n">AC (kW)</th><th class="n">LC (kW)</th><th class="n">Total</th></tr></thead><tbody>${loads.map(l => { const { x: y } = find(view.rack, l); return html`<tr class="${l === view.load ? 'here' : ''}"><th>${l}%</th>${part({ ac: y[2] + y[4], lc: y[1] + y[3] })}</tr>`; })}</tbody></table>`;
    $('[data-undo]', panel).hidden = !mod(hall, view.load)?.has(view.rack);
  };
  const openRack = (id, focus) => {
    view.rack = id;
    const { x, set } = find(id, view.load), { g } = cells.get(id), [kind, rated] = kindOf(g.dataset.kind), opened = panel.hidden;
    panel.hidden = false;
    $('.lb-main', box).classList.add('open');
    panel.innerHTML = html`<header><div><h3>Rack ${id}</h3><p class="soft">${kind}${rated ? ', ' + rated : ''}, at ${view.load}% load</p></div><button class="btn icon" data-close aria-label="Close" data-tip="Close">${icon('close')}</button></header>
      <dl class="lb-rack-sum"></dl>
      <div class="lb-banks">${BANKS.map(([name], i) => html`<fieldset data-bank="${i}"><legend>${name}</legend><label><input type="number" inputmode="decimal" min="0" max="${LIMIT}" step="any" value="${x[i + 1]}" aria-label="${name} load in kW"><span>kW</span></label>
        <div class="lb-pick" role="group" aria-label="BLOCK of ${name}">${BLOCKS.map(b => html`<button data-set="${b}" aria-pressed="${x[5][i] === b}" aria-label="BLOCK-${b}${set}" style="--h:var(--${b})">${b}${set}</button>`)}</div></fieldset>`)}</div>
      <p class="form-error" role="alert"></p><button class="btn" data-undo hidden>${icon('refresh')}Reset this rack</button>
      <div class="lb-steps"></div>`;
    sums(); paint();
    if (!view.calc) recalc();
    if (opened) {
      // Beside the plan the panel makes it narrower; below it (small screens) it needs the lower half of the screen.
      if (matchMedia('(max-width: 1040px)').matches) $('.lb-frame', box).scrollIntoView({ block: 'start' });
      center(g);
    }
    if (focus) $('input', panel).focus({ preventScroll: true });
  };
  const closeRack = () => { const c = cells.get(view.rack); view.rack = ''; panel.hidden = true; $('.lb-main', box).classList.remove('open'); paint(); c?.g.focus({ preventScroll: true }); };
  /** Stores one changed load bank and counts everything again. */
  const change = (i, value, block) => {
    const { x } = find(view.rack, view.load), was = find(view.rack, view.load, true).x, next = [...x], key = hall + '|' + view.load;
    if (value !== null) next[i + 1] = value;
    if (block) next[5] = x[5].slice(0, i) + block + x[5].slice(i + 1);
    if (!edits.has(key)) edits.set(key, new Map());
    if (next.every((v, n) => v === was[n])) edits.get(key).delete(view.rack); else edits.get(key).set(view.rack, next);
    paint(); summary(); sums();
  };

  // On a phone the keyboard would cover the panel, so the field is not focused there.
  const center = navigate(box, hall, id => openRack(id, matchMedia('(pointer: fine)').matches));
  on(panel, 'click', '[data-close]', closeRack);
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') closeRack(); });
  on(panel, 'input', 'input', (e, input) => {
    const v = input.value.trim() === '' ? NaN : +input.value, ok = v >= 0 && v <= LIMIT;
    input.setAttribute('aria-invalid', !ok);
    $('.form-error', panel).textContent = ok ? '' : `Enter a load from 0 to ${kw(LIMIT)} kW.`;
    if (ok) change(+input.closest('[data-bank]').dataset.bank, Math.round(v * 1000) / 1000);
  });
  // An invalid number is not used, so the field returns to the value that counts.
  on(panel, 'focusout', 'input', (e, input) => {
    if (input.getAttribute('aria-invalid') !== 'true') return;
    input.value = find(view.rack, view.load).x[+input.closest('[data-bank]').dataset.bank + 1];
    input.setAttribute('aria-invalid', 'false');
    $('.form-error', panel).textContent = '';
  });
  on(panel, 'click', '[data-set]', (e, b) => { const f = b.closest('[data-bank]'); $$('[data-set]', f).forEach(x => x.setAttribute('aria-pressed', x === b)); change(+f.dataset.bank, null, b.dataset.set); });
  on(panel, 'click', '[data-undo]', () => { mod(hall, view.load).delete(view.rack); summary(); openRack(view.rack, true); });
  on(box, 'click', '[data-load]', (e, b) => { view.load = +b.dataset.load; summary(); view.rack ? openRack(view.rack) : paint(); });
  on(box, 'click', '[data-block]', (e, b) => { view.focus = view.focus === b.dataset.block ? '' : b.dataset.block; $$('[data-block]', box).forEach(x => x.setAttribute('aria-pressed', x.dataset.block === view.focus)); paint(); });
  const toPlan = target => { $('.lb-frame', box).scrollIntoView({ block: 'center' }); center(target); };
  on(box, 'click', '[data-row-go]', (e, b) => { view.calc = b.dataset.rowGo; recalc(); toPlan($(`.row[data-row="${view.calc}"]`, svg)); });
  on(box, 'click', '[data-go]', (e, b) => { openRack(b.dataset.go); toPlan(cells.get(b.dataset.go).g); });
  $('#lb-calc', box).onchange = e => { view.calc = e.target.value; recalc(); };
  $('[data-reset]', box).onclick = async () => {
    const n = mod(hall, view.load)?.size || 0;
    if (!await confirmBox('Reset to Default?', `${plural(n, 'changed rack')} of ${hallName(hall)} at ${view.load}% ${n === 1 ? 'returns' : 'return'} to the values of the workbook.`, 'Reset to Default')) return;
    edits.delete(hall + '|' + view.load);
    summary(); view.rack ? openRack(view.rack) : paint();
    toast('Back to the values of the workbook');
  };
  if (!cells.has(view.rack)) view.rack = '';
  summary();
  view.rack ? openRack(view.rack) : paint();
}

/* ---------- Upload ---------- */
async function uploadDialog(hall) {
  const done = dialog({
    title: 'Update from Excel', kind: 'wide',
    body: html`<p>Upload the load bank arrangement workbook of one or more data halls. Each file replaces the plan of the hall named in its sheets (DH1 to DH4), for everyone.</p>
      <ul class="lb-files">${Object.keys(store.layout.halls).map(h => html`<li class="${h === hall ? 'here' : ''}"><b>${h}</b><span>${store.plans[h] ? html`${store.plans[h].file}<small>${stamp(store.plans[h].updatedAt)} by ${store.plans[h].updatedBy}</small>` : html`<span class="soft">No workbook yet</span>`}</span></li>`)}</ul>
      <div class="drop" data-drop tabindex="0" role="button" aria-label="Choose workbooks">${icon('upload')}<b>Drop .xlsm files here, or select to choose</b><span>The racks must match the rack layout. If they don’t, nothing changes.</span><input type="file" accept=".xlsm,.xlsx" multiple hidden></div>
      <ul class="lb-result" role="status"></ul>`
  });
  const d = $('dialog.wide[open]'), zone = $('.drop', d), input = $('input[type=file]', d), out = $('.lb-result', d);
  let changed = false;
  const read = file => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => bad(new Error('The file could not be read')); r.readAsDataURL(file); });
  const send = async files => {
    if (!files.length || zone.classList.contains('busy')) return;
    zone.classList.add('busy');
    out.innerHTML = '';
    for (const file of files) {
      const li = document.createElement('li');
      li.textContent = `Reading ${file.name}…`;
      out.append(li);
      try {
        if (!/\.xls[mx]$/i.test(file.name)) throw new Error('This is not an .xlsm or .xlsx workbook.');
        const r = await api('uploadLoadBank', { name: file.name, data: await read(file) });
        for (const k of [...edits.keys()]) if (k.startsWith(r.hall + '|')) edits.delete(k); // the simulation was based on the old plan
        changed = true;
        li.className = 'good';
        li.innerHTML = html`${icon('check')}<span><b>${hallName(r.hall)} updated</b>${file.name}, ${r.loads.map(l => l + '%').join(', ')}</span>`;
      } catch (err) { li.className = 'bad'; li.innerHTML = html`${icon('issue')}<span><b>${file.name} was not used</b>${err.message}</span>`; }
    }
    zone.classList.remove('busy');
  };
  zone.addEventListener('click', e => { if (e.target !== input) input.click(); });
  zone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => { send([...input.files]); input.value = ''; });
  ['dragenter', 'dragover'].forEach(t => zone.addEventListener(t, e => { e.preventDefault(); zone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => zone.addEventListener(t, e => { e.preventDefault(); zone.classList.remove('over'); }));
  zone.addEventListener('drop', e => send([...e.dataTransfer.files]));
  await done;
  if (!changed) return;
  app.kept.delete('getLoadBank{}');
  app.go('cgk1/' + hall.toLowerCase());
}
