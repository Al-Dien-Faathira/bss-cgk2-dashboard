// Load Bank Plan: the racks of one data hall, drawn to scale from the rack layout drawing, with the
// load banks of the arrangement workbook. Changes made here are a simulation: they stay in this tab only.
import { app, api, ask, html, $, $$, on, icon, info, toast, dialog, confirmBox, emptyState, plural, stamp, calm } from './core.js';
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
const view = { tab: 'layout', load: 100, zoom: {}, rack: '', focus: '', kind: '', calc: '', ...JSON.parse(sessionStorage.getItem('bss-lb') || '{}') };
const remember = () => sessionStorage.setItem('bss-lb', JSON.stringify({ tab: view.tab, load: view.load })); // for when the page is loaded again

const kw = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const share = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : '–';
const hallName = h => 'Data Hall ' + h.slice(2);
const mod = (hall, load) => edits.get(hall + '|' + load);
const kindOf = k => [KINDS[k], store.layout.rated?.[k] ? store.layout.rated[k] + ' kW' : '']; // the ratings come with the layout: they are project data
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
  const plan = store.plans[hall], out = new Map();
  for (const l of loadsOf(plan)) store.layout.halls[hall].rows.forEach(r => plan.loads[l][r.row].racks.forEach((x, i) => {
    const kind = r.racks[i][1], load = x[1] + x[2] + x[3] + x[4], lc = x[1] + x[3], note = t => { if (!out.has(x[0])) out.set(x[0], `${t} at ${l}%`); };
    if (kind === 'empty' && load) note(`empty rack on the drawing, ${kw(load)} kW in the workbook`);
    else if (kind === 'liquid' && !lc) note('liquid rack on the drawing, no LC load in the workbook');
    else if (kind !== 'liquid' && lc) note(`${kindOf(kind)[0].toLowerCase()} on the drawing, LC load in the workbook`);
  }));
  return [...out];
}

const read = async d => { if (store?.gz !== d.gz) store = { gz: d.gz, ...await unpack(d.gz) }; };

/** Racks for the search at the top: "c04", "c4" or "rack c04", in every data hall. */
export async function findRacks(q) {
  const [, row, n] = q.toUpperCase().match(/([A-Z])-?(\d{1,2})$/), d = await ask('getLoadBank');
  if (d.empty) return [];
  await read(d);
  return Object.keys(store.plans).sort().flatMap(hall => {
    const at = store.layout.halls[hall].rows.findIndex(r => r.row === row), racks = at < 0 ? [] : racksOf(hall, loadsOf(store.plans[hall])[0], true)[at].racks;
    return racks.flatMap(([id], i) => {
      if (id !== row + n.padStart(2, '0')) return [];
      const [name, rated] = kindOf(store.layout.halls[hall].rows[at].racks[i][1]);
      return { id, page: 'cgk1/' + hall.toLowerCase(), text: `CGK1 ${hallName(hall)}, ${name.toLowerCase()}${rated && ', ' + rated}` };
    });
  });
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
  await read(d);
  if (!el.isConnected) return;
  if (view.hall !== hall) { view.hall = hall; view.changes = false; view.rack = ''; view.focus = ''; view.calc = ''; }
  const plan = store.plans[hall], loads = plan ? loadsOf(plan) : [];
  if (plan && !loads.includes(view.load)) view.load = loads[0];
  if (p?.rack) { view.rack = p.rack; view.jump = true; if (plan) view.tab = 'load'; } // from the search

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
    view.tab = b.dataset.tab; remember();
    $$('[data-tab]', el).forEach(x => x.setAttribute('aria-pressed', x.dataset.tab === view.tab));
    draw();
    if (view.full) $(`.lb-full-bar [data-tab=${view.tab}]`, el)?.focus({ preventScroll: true });
  });
  // Another hall in full screen: only the plan is drawn again, so that the full screen stays. The page follows when it closes.
  on(el, 'change', '[data-hall]', async (e, s) => {
    const next = el.cloneNode(false);
    if (!store.plans[s.value]) view.tab = 'layout';
    view.moved = true;
    history.replaceState(null, '', '#/cgk1/' + s.value.toLowerCase());
    el.replaceWith(next);
    await loadBankPage(next, null, s.value);
    $('[data-hall]', next)?.focus({ preventScroll: true });
  });
  on(el, 'click', '[data-upload]', () => uploadDialog(hall));
  draw();
}

/* ---------- Drawing ---------- */
/**
 * Racks and building columns without the small gaps and overlaps of the drawing (up to 8 cm). The racks between two
 * columns share their length evenly, so each group starts and ends where it does on the drawing. A column fills its
 * place in the row. Returns for each row [top, height] of the racks, and [x, y, width, height] of the columns, in metres.
 */
function tidy(h) {
  const left = [...h.columns], columns = [], rows = h.rows.map(r => {
    const y = r.racks.map(q => q[0]), out = [];
    for (let i = 0, j; i < y.length; i = j) {
      for (j = i + 1; j < y.length && y[j] - y[j - 1] < .9;) j++;
      const size = (y[j - 1] + .6 - y[i]) / (j - i);
      for (let k = i; k < j; k++) out.push([y[i] + (k - i) * size, size]);
      if (j === y.length) break;
      const top = y[j - 1] + .6, at = left.findIndex(([cx, cy, cw, ch]) => Math.abs(cx + cw / 2 - r.x - .7) < .7 && cy + ch / 2 > top && cy + ch / 2 < y[j]);
      if (at >= 0) { left.splice(at, 1); columns.push([r.x, top, 1.4, y[j] - top]); }
    }
    return out;
  });
  return { rows, columns: [...columns, ...left] };
}

/** The plan as SVG. cells: load banks instead of rack types. Racks are focusable with the arrow keys. */
function drawing(hall, cells) {
  const h = store.layout.halls[hall], even = tidy(h), rows = store.plans[hall] ? racksOf(hall, view.load, true) : null, w = Math.round(h.w * U + SIDE * 2), tall = Math.round(h.h * U + TOP + FOOT);
  const X = m => +(m * U + SIDE).toFixed(1), Y = m => +(m * U + TOP).toFixed(1), size = m => +(m * U).toFixed(1);
  const heads = (x, y, set) => [0, 2].map(p => html`<rect class="head" x="${p * CELL}" y="${y}" width="${CELL * 2}" height="14" fill="var(--${x[5][p]})"/><text class="head-t" x="${(p + 1) * CELL}" y="${y + 10.5}">${x[5][p] + set}</text>`);
  return html`<svg class="lb-plan ${cells ? 'cells' : ''}" viewBox="0 0 ${w} ${tall}" data-w="${w}" role="group" aria-label="${hallName(hall)}, ${plural(h.rows.reduce((n, r) => n + r.racks.length, 0), 'rack')}. Use the arrow keys to move between racks.">
    ${h.aisles.map(([x, y, aw, ah]) => html`<g class="aisle"><rect x="${X(x)}" y="${Y(y)}" width="${size(aw)}" height="${size(ah)}"/><text transform="translate(${X(x + aw / 2)} ${Y(y + ah / 2)}) rotate(-90)">Hot aisle containment</text></g>`)}
    ${even.columns.map(([x, y, cw, ch]) => html`<rect class="column" x="${X(x)}" y="${Y(y)}" width="${size(cw)}" height="${size(ch)}"/>`)}
    ${h.rows.map((r, n) => {
      const first = Y(r.racks[0][0]), last = Y(r.racks.at(-1)[0]) + RACK_H, racks = rows?.[n].racks, right = r.back === 'right', mid = RACK_H / 2 + 3.5;
      return html`<g class="row" data-row="${r.row}" transform="translate(${X(r.x)} 0)"><text class="title" x="${CELL * 2}" y="${first - (cells ? 36 : 12)}">ROW ${r.row}</text>
        ${cells ? html`${heads(racks[0], first - 30, rows[n].set)}${heads(racks.at(-1), last + 16, rows[n].set)}${BANKS.map(([, t], i) => html`<text class="kind" x="${CELL * (i + .5)}" y="${first - 5}">${t}</text><text class="kind" x="${CELL * (i + .5)}" y="${last + 11.5}">${t}</text>`)}<text class="row-kw" x="${CELL * 2}" y="${last + 46}"></text>` : ''}
        ${r.racks.map(([, kind], i) => {
          const [y, deep] = even.rows[n][i], tall = size(deep), id = racks?.[i][0] || `${r.row}, position ${i + 1}`;
          return html`<g class="rack" data-rack="${id}" data-kind="${kind}" data-n="${n}" data-i="${i}" transform="translate(0 ${Y(y)})" role="button" tabindex="-1">
            ${cells ? html`${BANKS.map((b, c) => html`<rect class="c" x="${CELL * c}" width="${CELL}" height="${tall}"/><text class="v" x="${CELL * (c + .5)}" y="${mid + .5}"></text>`)}<text class="total ${right ? 'before' : ''}" x="${right ? -5 : CELL * 4 + 5}" y="${mid}"></text>`
              : html`<rect class="t" width="${CELL * 4}" height="${tall}" fill="var(--k-${kind})" stroke="${store.layout.colours[kind]}"/><text class="type" x="${CELL * 2}" y="${mid}">${kindOf(kind)[0].replace(' rack', '')} ${kindOf(kind)[1]}</text>`}
            <rect class="edge" width="${CELL * 4}" height="${tall}"/>${racks ? html`<text class="no ${right ? '' : 'before'}" x="${right ? CELL * 4 + 6 : -6}" y="${mid}">${id}</text>` : ''}</g>`;
        })}</g>`;
    })}</svg>`;
}

/** The plan in its frame. bar: shown only in full screen, where the rest of the page is hidden. over: cards that lie on the plan. */
const viewer = (hall, cells, bar = '', over = '') => html`<div class="lb-frame"><div class="lb-scroll">${drawing(hall, cells)}</div><div class="lb-full-bar">${bar}</div>
  <div class="lb-tools" role="group" aria-label="View of the plan">${[['in', 'plus', 'Zoom in'], ['out', 'minus', 'Zoom out'], ['fit', 'scan', 'Show the whole hall'], ['full', 'fit', 'Full screen']].map(([k, i, t]) => html`<button class="btn icon" data-zoom="${k}" data-tip="${t}" aria-label="${t}">${icon(i)}</button>`)}</div>${over}</div>`;

/** Data hall and view, for the bar of the full screen: the tabs of the page are not in sight there. */
const places = hall => html`<select class="lb-hall" data-hall aria-label="Data hall">${Object.keys(store.layout.halls).map(h => html`<option value="${h}" ${h === hall ? 'selected' : ''}>${hallName(h)}</option>`)}</select><div class="seg" role="group" aria-label="View"><button data-tab="layout" aria-pressed="${String(view.tab === 'layout')}">Rack layout</button><button data-tab="load" aria-pressed="${String(view.tab === 'load')}" ${store.plans[hall] ? '' : 'disabled'}>Load<span class="word"> bank</span> detail</button></div>`;

const EDGE = 40; // free space beside the plan
let leave = null; // ends the document listeners of the previous plan

/**
 * Moves the plan: scroll to zoom, drag to move, two fingers on a touch screen, and arrow keys between racks.
 * The plan glides to the wanted position. pick(id) runs when a rack is chosen, pick('') on a click beside the racks.
 * free(): the part of the frame that no card covers.
 */
function navigate(root, hall, pick, free) {
  const frame = $('.lb-frame', root), box = $('.lb-scroll', root), svg = $('.lb-plan', root), w = +svg.dataset.w, h = svg.viewBox.baseVal.height;
  svg.style.width = w + 'px'; svg.style.height = h + 'px';
  leave?.abort();
  leave = new AbortController();
  const { signal } = leave, between = (lo, v, hi) => Math.max(lo, Math.min(hi, v));
  let W, H, head, foot, cur, to, raf = 0, last = 0;
  /** The size of the frame, and the space its buttons take at the top and the bottom, so that they never cover the first or last racks. */
  const measure = () => {
    W = box.clientWidth; H = box.clientHeight; head = foot = 12;
    for (const e of [$('.lb-tools', frame), $('.lb-full-bar', frame)]) {
      if (!e.offsetHeight) continue;
      if (e.offsetTop < H / 2) head = Math.max(head, e.offsetTop + e.offsetHeight + 8); else foot = Math.max(foot, H - e.offsetTop + 8);
    }
    frame.style.setProperty('--head', head + 'px'); frame.style.setProperty('--foot', foot + 'px'); // for the cards on the plan
  };
  if (view.full) frame.classList.add('full'); // another hall or view was chosen in full screen
  measure();
  const area = free || (() => ({ l: 0, t: 0, r: W, b: H }));
  const fit = () => Math.min((W - 16) / w, (H - head - foot) / h, 1.2);
  /** Keeps the plan in the frame, and in the middle where it is smaller than the frame. */
  const limit = ({ x, y, z }) => ({
    z,
    x: w * z <= W ? (W - w * z) / 2 : between(W - w * z - EDGE, x, EDGE),
    y: h * z <= H - head - foot + .5 ? head + (H - head - foot - h * z) / 2 : between(H - h * z - foot, y, head)
  });
  const draw = () => {
    svg.style.transform = `translate(${cur.x}px, ${cur.y}px) scale(${cur.z})`;
    svg.classList.toggle('far', cur.z < .72); // the text would be too small to read
  };
  const step = now => {
    const k = 1 - Math.exp(-Math.min(50, now - last || 16) / 75);
    last = now;
    for (const a of ['x', 'y', 'z']) cur[a] += (to[a] - cur[a]) * k;
    if (Math.abs(to.x - cur.x) + Math.abs(to.y - cur.y) < .3 && Math.abs(to.z - cur.z) < .0005) { cur = { ...to }; raf = 0; svg.classList.remove('gliding'); } else raf = requestAnimationFrame(step);
    draw();
  };
  const go = (p, now) => {
    to = view.zoom[hall] = limit(p);
    if (now || calm() || document.hidden) { cancelAnimationFrame(raf); raf = 0; cur = { ...to }; return draw(); }
    if (!raf) { last = 0; svg.classList.add('gliding'); raf = requestAnimationFrame(step); }
  };
  /** Zooms around a point of the frame, so that what is under the mouse stays there. */
  const zoom = (z, cx = W / 2, cy = H / 2, now) => { z = between(fit(), z, 3); go({ z, x: cx - (cx - cur.x) / cur.z * z, y: cy - (cy - cur.y) / cur.z * z }, now); };
  /** Where an element is, or will be when the plan has stopped. */
  const rect = el => {
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(), X = v => (v - b.left - cur.x) / cur.z * to.z + to.x, Y = v => (v - b.top - cur.y) / cur.z * to.z + to.y;
    return { l: X(r.left), r: X(r.right), t: Y(r.top), b: Y(r.bottom) };
  };
  const center = el => {
    const z = Math.max(to.z, .9), r = rect(el), a = area(), mid = (p, q, o) => ((p + q) / 2 - o) / to.z;
    go({ z, x: (a.l + a.r) / 2 - mid(r.l, r.r, to.x) * z, y: (a.t + a.b) / 2 - mid(r.t, r.b, to.y) * z });
  };
  /** Moves only as far as needed to show the element. */
  const reveal = el => {
    const r = rect(el), a = area(), move = (lo, hi, p, q) => p < lo ? lo - p : q > hi ? hi - q : 0;
    const dx = move(a.l + 48, a.r - 48, r.l, r.r), dy = move(a.t + head, a.b - Math.max(24, foot), r.t, r.b);
    if (dx || dy) go({ z: to.z, x: to.x + dx, y: to.y + dy });
  };

  // Opens as large as needed to read the numbers, or where the user left this hall.
  cur = to = { x: 0, y: 0, z: 1 };
  const kept = view.zoom[hall];
  go(kept ? { ...kept, z: Math.max(kept.z, fit()) } : { x: 0, y: head, z: Math.max(fit(), .9) }, true);
  const sized = new ResizeObserver(() => {
    const whole = to.z <= fit() + .001, dx = (box.clientWidth - W) / 2, dy = (box.clientHeight - H) / 2, was = head + foot, atTop = to.y >= head - 1;
    if (!box.clientWidth) return;
    measure();
    if (!dx && !dy && head + foot === was) return;
    go({ x: to.x + dx, y: atTop ? head : to.y + dy, z: whole ? fit() : Math.max(to.z, fit()) }, true);
  });
  sized.observe(box); sized.observe($('.lb-full-bar', frame)); // the bar grows with its numbers

  /* Full screen: the frame covers the page, and the page covers the screen. Tips and messages stay visible this way. */
  const label = on => { const b = $('[data-zoom=full]', frame), t = on ? 'Exit full screen' : 'Full screen'; b.innerHTML = icon(on ? 'shrink' : 'fit'); b.dataset.tip = t; b.setAttribute('aria-label', t); };
  if (view.full) label(true);
  const full = on => {
    view.full = on;
    frame.classList.toggle('full', on);
    label(on);
    if (on) document.documentElement.requestFullscreen?.().catch(() => {}); // a phone without it still gets the large plan
    else if (document.fullscreenElement) document.exitFullscreen();
    if (!on && view.moved) { view.moved = false; app.go(location.hash.slice(2)); } // the title, the tabs and the menu follow the hall chosen in full screen
  };
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && frame.classList.contains('full')) full(false); }, { signal });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && frame.classList.contains('full') && !$('dialog[open]')) full(false); }, { signal });
  window.addEventListener('hashchange', () => { view.moved = false; if (frame.classList.contains('full')) full(false); }, { signal });
  on(frame, 'click', '[data-zoom]', (e, b) => {
    const k = b.dataset.zoom;
    if (k === 'full') full(!frame.classList.contains('full'));
    else if (k === 'fit') go({ x: 0, y: 0, z: fit() });
    else zoom(to.z * (k === 'in' ? 1.35 : 1 / 1.35));
  });

  // At the smallest size a new scroll down moves the page, so the plan never holds the page.
  let wheelAt = 0, pass = false;
  box.addEventListener('wheel', e => {
    if (e.timeStamp - wheelAt > 250) pass = !e.ctrlKey && e.deltaY > 0 && to.z <= fit() + .001 && !frame.classList.contains('full');
    wheelAt = e.timeStamp;
    if (pass && e.deltaY > 0) return;
    e.preventDefault();
    const b = box.getBoundingClientRect(), d = e.deltaY * (e.deltaMode ? 33 : 1);
    zoom(to.z * Math.exp(-between(-160, d, 160) * (e.ctrlKey ? .01 : .002)), e.clientX - b.left, e.clientY - b.top);
  }, { passive: false });

  /* Drag with the mouse or one finger; two fingers also zoom */
  const down = new Map();
  let start = null, moved = false, speed = null;
  const grip = () => {
    const p = [...down.values()], b = box.getBoundingClientRect(), x = p.reduce((n, q) => n + q.x, 0) / p.length - b.left, y = p.reduce((n, q) => n + q.y, 0) / p.length - b.top;
    return { x, y, gap: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
  };
  const hold = () => { start = down.size ? { ...grip(), at: { ...cur } } : null; };
  box.addEventListener('pointerdown', e => {
    if (e.button) return;
    if (!down.size) { moved = false; speed = null; }
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (raf) go({ ...cur }, true); // a touch stops the glide
    hold();
  });
  box.addEventListener('pointermove', e => {
    if (!down.has(e.pointerId)) return;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = grip();
    if (!moved) {
      if (down.size < 2 && Math.hypot(g.x - start.x, g.y - start.y) < 5) return;
      moved = true;
      box.setPointerCapture(e.pointerId);
      box.classList.add('moving');
    }
    const z = start.gap && g.gap ? between(fit(), start.at.z * g.gap / start.gap, 3) : start.at.z, was = { ...cur };
    go({ z, x: g.x - (start.x - start.at.x) / start.at.z * z, y: g.y - (start.y - start.at.y) / start.at.z * z }, true);
    const dt = Math.max(8, e.timeStamp - (speed?.t || e.timeStamp - 16)), mix = (a, b) => a * .6 + b * .4;
    speed = down.size > 1 ? null : { t: e.timeStamp, x: mix(speed?.x || 0, (cur.x - was.x) / dt), y: mix(speed?.y || 0, (cur.y - was.y) / dt) };
  });
  const release = e => {
    if (!down.delete(e.pointerId)) return;
    hold();
    if (down.size) return;
    box.classList.remove('moving');
    if (moved && speed && e.timeStamp - speed.t < 60) go({ z: to.z, x: to.x + speed.x * 160, y: to.y + speed.y * 160 }); // glides on a little
  };
  ['pointerup', 'pointercancel'].forEach(t => box.addEventListener(t, release));

  const racks = $$('.rack', svg), byPlace = new Map(racks.map(g => [g.dataset.n + '|' + g.dataset.i, g]));
  const current = g => { $('.rack[tabindex="0"]', svg)?.setAttribute('tabindex', '-1'); g.setAttribute('tabindex', '0'); };
  current(racks.find(g => g.dataset.rack === view.rack) || racks[0]);
  box.addEventListener('click', e => {
    if (moved) return;
    const g = e.target.closest('.rack');
    if (g) current(g);
    pick(g ? g.dataset.rack : '');
  });
  svg.addEventListener('focusin', e => { if (e.target.matches('.rack:focus-visible')) reveal(e.target); });
  svg.addEventListener('keydown', e => {
    const g = e.target.closest('.rack');
    if (!g) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); return pick(g.dataset.rack); }
    const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    const n = +g.dataset.n + step[0], y = x => x.getBoundingClientRect().y, away = x => Math.abs(y(x) - y(g));
    const next = step[0] ? racks.filter(x => +x.dataset.n === n).sort((a, b) => away(a) - away(b))[0] : byPlace.get(n + '|' + (+g.dataset.i + step[1]));
    if (next) { current(next); next.focus({ preventScroll: true }); }
  });
  return { center, reveal, rect, frame, scale: () => to.z, size: () => [W, H], room: () => [head, foot] };
}

/* ---------- Rack layout ---------- */
function layoutView(box, hall) {
  const h = store.layout.halls[hall], colours = store.layout.colours, count = {};
  h.rows.forEach(r => r.racks.forEach(([, k]) => { count[k] = (count[k] || 0) + 1; }));
  box.innerHTML = html`<section class="card"><div class="section-head"><h2>${hallName(hall)}</h2><span class="soft">${plural(h.rows.reduce((n, r) => n + r.racks.length, 0), 'rack')} in ${h.rows.length} rows, ${count.empty || 0} of them empty</span><span class="grow"></span><span class="legend"><span><i class="sw col"></i>Building column</span><span><i class="sw hac"></i>Hot aisle containment</span></span></div>
    <div class="lb-kinds" role="group" aria-label="Rack types">${Object.keys(KINDS).filter(k => count[k]).map(k => html`<button class="btn" data-pick="${k}" aria-pressed="${view.kind === k}"><i class="sw" style="background:var(--k-${k});border-color:${colours[k]}"></i>${kindOf(k)[0]}${kindOf(k)[1] ? html` <span class="soft">${kindOf(k)[1]}</span>` : ''}<b>${count[k]}</b></button>`)}</div>
    ${viewer(hall, false, html`${places(hall)}<span class="lb-picked"></span>`)}<p class="lb-picked" role="status">Drag to move the plan, scroll to zoom. Select a rack to see its type and size.</p></section>`;
  const svg = $('.lb-plan', box), racks = new Map($$('.rack', svg).map(g => [g.dataset.rack, g]));
  const dim = () => racks.forEach(g => g.classList.toggle('off', !!view.kind && g.dataset.kind !== view.kind));
  racks.forEach((g, id) => { const [n, r] = kindOf(g.dataset.kind), t = `${id}: ${n.toLowerCase()}${r && ', ' + r}`; g.dataset.tip = t; g.setAttribute('aria-label', t); });
  const pick = id => {
    if (!id) return;
    view.rack = id;
    const g = racks.get(id), row = h.rows[g.dataset.n], [name, rated] = kindOf(g.dataset.kind), [depth, width] = store.layout.rack;
    racks.forEach(x => x.classList.toggle('sel', x === g));
    const text = html`<b>${id}</b> ${name}${rated ? ', ' + rated : ''}. ROW ${row.row}, position ${+g.dataset.i + 1} of ${row.racks.length} from the top. ${width} × ${depth} m.`;
    $$('.lb-picked', box).forEach(p => { p.innerHTML = text; });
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
  const plan = store.plans[hall], loads = loadsOf(plan), wrong = mismatches(hall), blocks = totals(racksOf(hall, loads[0], true)).blocks.map(b => b[0]);
  box.innerHTML = html`<div class="lb-loads"><div class="seg" role="group" aria-label="Load">${loads.map(l => html`<button data-load="${l}" aria-pressed="${l === view.load}">${l}%<span class="word"> load</span></button>`)}</div>
      <span class="lb-state" role="status"></span><button class="btn" data-changes aria-pressed="false">${icon('list')}<span></span></button><button class="btn" data-reset aria-label="Reset to Default">${icon('refresh')}<span class="word">Reset to Default</span></button></div>
    <section class="card lb-sum"></section>
    ${wrong.length ? html`<details class="card lb-note"><summary>${plural(wrong.length, 'rack')} in the workbook ${wrong.length === 1 ? 'does' : 'do'} not match the rack type on the drawing</summary><ul>${wrong.map(([id, t]) => html`<li><button class="btn link" data-go="${id}">${id}</button> ${t}</li>`)}</ul></details>` : ''}
    <div class="lb-moved"></div>
    <section class="card"><div class="section-head"><h2>Load bank arrangement</h2>${info('Each rack has two LC and two AC load banks. The color is the BLOCK that feeds the load bank. Pale load banks have no load.')}<span class="lb-focus" role="status"></span><span class="grow"></span><span class="legend"><span><i class="sw pale"></i>No load</span><span><i class="sw edited"></i>Changed in this simulation</span></span></div>
      ${viewer(hall, true,
        html`${places(hall)}<div class="seg" role="group" aria-label="Load">${loads.map(l => html`<button data-load="${l}" aria-pressed="${l === view.load}">${l}%</button>`)}</div><p class="lb-what" role="status"></p><button class="btn" data-changes aria-pressed="false">${icon('list')}<span></span></button><button class="btn" data-reset aria-label="Reset to Default">${icon('refresh')}<span class="word">Reset to Default</span></button><p class="lb-now"></p><div class="lb-only" role="group" aria-label="Load per BLOCK">${blocks.map(b => html`<button data-block="${b}" aria-pressed="false" data-tip="Show only BLOCK-${b}"><b><i class="sw" style="background:var(--${b[0]})"></i>${b}</b><strong></strong><small></small></button>`)}</div>`,
        html`<aside class="lb-card lb-list" aria-label="Changes in this simulation" hidden></aside><aside class="lb-card lb-panel" aria-label="Selected rack" hidden></aside>`)}<p class="note">Drag to move the plan, scroll to zoom. Select a rack to see or change its load banks.</p></section>
    <section class="card"><h2>Load per ROW</h2><div class="table-wrap" id="lb-rows" tabindex="0" role="region" aria-label="Load per ROW"></div></section>
    <section class="card"><h2>Load per ROW and BLOCK</h2><div class="table-wrap" id="lb-blocks" tabindex="0" role="region" aria-label="Load per ROW and BLOCK"></div></section>
    <section class="card"><div class="section-head"><h2>Calculation</h2>${info('kW of one load bank × number of load banks with that load = total kW.')}<span class="grow"></span><label class="field-inline">ROW<select id="lb-calc">${store.layout.halls[hall].rows.map(r => html`<option>${r.row}</option>`)}</select></label></div><div class="table-wrap" id="lb-values" tabindex="0" role="region" aria-label="Calculation"></div></section>
    <section class="card"><h2>All data halls</h2><div class="table-wrap" id="lb-halls" tabindex="0" role="region" aria-label="All data halls"></div></section>`;
  const svg = $('.lb-plan', box), panel = $('.lb-panel', box), list = $('.lb-list', box);
  const cells = new Map($$('.rack', svg).map(g => [g.dataset.rack, { g, c: $$('.c', g), v: $$('.v', g), total: $('.total', g) }]));

  /** Shows the numbers of the chosen load on the plan. */
  const paint = () => {
    const base = racksOf(hall, view.load, true), changed = view.changes && mod(hall, view.load)?.size ? mod(hall, view.load) : null;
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
        g.classList.toggle('off', !!changed && !changed.has(x[0])); // the list of changes is open: only those racks stand out
        const t = `${x[0]}: AC ${kw(x[2] + x[4])} kW, LC ${kw(x[1] + x[3])} kW`;
        g.dataset.tip = t; g.setAttribute('aria-label', t);
      });
      $(`.row[data-row="${r.row}"] .row-kw`, svg).textContent = kw(sum) + ' kW';
    });
  };

  /** Says which BLOCK the plan is limited to, and offers the way back. */
  const focused = () => {
    $$('[data-block]', box).forEach(x => x.setAttribute('aria-pressed', x.dataset.block === view.focus));
    $$('.lb-focus', box).forEach(x => { x.innerHTML = view.focus ? html`<button class="chip" data-block-all data-tip="Show every BLOCK">Showing BLOCK-${view.focus}${icon('close')}</button>` : ''; });
  };

  const summary = () => {
    const t = totals(racksOf(hall, view.load)), d = totals(racksOf(hall, view.load, true)), total = t.ac + t.lc, n = mod(hall, view.load)?.size || 0;
    const diff = (a, b) => Math.abs(a - b) > .001 ? html` <small class="lb-diff">${a > b ? '+' : '−'}${kw(Math.abs(a - b))}</small>` : '';
    $('.lb-state', box).textContent = n ? `Simulation: ${plural(n, 'rack')} changed at ${view.load}%` : 'Values from the workbook';
    $$('[data-reset]', box).forEach(b => { b.disabled = !n; });
    $$('[data-load]', box).forEach(b => { b.setAttribute('aria-pressed', +b.dataset.load === view.load); b.toggleAttribute('data-edits', !!mod(hall, b.dataset.load)?.size); });
    $('.lb-sum', box).innerHTML = html`<div class="lb-total"><h2>Total load, ${hallName(hall)} at ${view.load}%</h2><p class="figure"><strong>${kw(total)}</strong><span>kW</span>${diff(total, d.ac + d.lc)}</p>
        <div class="lb-share" aria-hidden="true"><i class="ac" style="flex-grow:${t.ac}"></i><i class="lc" style="flex-grow:${t.lc}"></i></div>
        <dl><div><dt><i class="sw ac"></i>AC load</dt><dd>${kw(t.ac)} kW${diff(t.ac, d.ac)}</dd><dd>${share(t.ac, total)}</dd></div><div><dt><i class="sw lc"></i>LC load</dt><dd>${kw(t.lc)} kW${diff(t.lc, d.lc)}</dd><dd>${share(t.lc, total)}</dd></div></dl>
        <p class="soft">${plural(t.racks, 'rack')} with load. ${t.nac} AC and ${t.nlc} LC load banks.</p></div>
      <div class="lb-blocks" role="group" aria-label="Load per BLOCK">${t.blocks.map(([name, b]) => html`<button data-block="${name}" aria-pressed="${view.focus === name}" data-tip="Show only BLOCK-${name} on the plan" style="--h:var(--${name[0]});--b:var(--${name[0]}ac)"><b>BLOCK-${name}${icon('filter')}</b><strong>${kw(b.ac + b.lc)} <small>kW</small></strong><span class="ac-lc">${[['AC', b.ac], ['LC', b.lc]].map(([n, v]) => html`<span>${n}</span><span><b>${kw(v)}</b> kW</span>`)}</span></button>`)}</div>`;
    // The bar of the full screen carries the same totals.
    $('.lb-now', box).innerHTML = html`<strong>Total ${kw(total)} kW</strong><span>${[['ac', 'AC', t.ac], ['lc', 'LC', t.lc]].map(([k, n, v]) => html`<span><i class="sw ${k}"></i>${n} ${kw(v)} kW, ${share(v, total)}</span>`)}</span>`;
    const per = new Map(t.blocks);
    $$('.lb-only [data-block]', box).forEach(x => {
      const b = per.get(x.dataset.block) || { ac: 0, lc: 0 };
      $('strong', x).textContent = `${kw(b.ac + b.lc)} kW`; $('small', x).textContent = `AC ${kw(b.ac)}, LC ${kw(b.lc)}`;
    });
    changes(); focused();
    // Shown for the chosen load only: the workbook can be right at one step and not at another.
    const moved = plan.moved?.[view.load] || [], note = $('.lb-moved', box);
    note.hidden = !moved.length;
    note.innerHTML = moved.length ? html`<details class="card lb-note moved"><summary>${plural(moved.length, 'rack')} at ${view.load}% ${moved.length === 1 ? 'follows' : 'follow'} the drawing, not the workbook</summary><ul>${moved.map(([to, from]) => html`<li><button class="btn link" data-go="${to}">${to}</button> has the load of ${from} in the workbook</li>`)}</ul></details>` : '';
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
  };
  const recalc = () => calc(totals(racksOf(hall, view.load)));

  /* The selected rack: its four load banks, and its load at every step */
  const find = (id, load, original) => { for (const r of racksOf(hall, load, original)) { const x = r.racks.find(y => y[0] === id); if (x) return { x, set: r.set }; } };
  /** The rating of the rack, if the simulation goes above it and above what the workbook plans. */
  const over = (id, load) => {
    const cap = store.layout.rated?.[cells.get(id).g.dataset.kind], sum = x => x[1] + x[2] + x[3] + x[4];
    return cap && sum(find(id, load).x) > Math.max(cap, sum(find(id, load, true).x)) + .001 ? cap : 0;
  };
  const sums = () => {
    const { x } = find(view.rack, view.load);
    $('.lb-rack-sum', panel).innerHTML = html`<div><dt>AC load</dt><dd>${kw(x[2] + x[4])} kW</dd></div><div><dt>LC load</dt><dd>${kw(x[1] + x[3])} kW</dd></div><div><dt>Total</dt><dd>${kw(x[1] + x[2] + x[3] + x[4])} kW</dd></div>`;
    $('.lb-steps', panel).innerHTML = html`<table><thead><tr><th>Load</th><th class="n">AC (kW)</th><th class="n">LC (kW)</th><th class="n">Total</th></tr></thead><tbody>${loads.map(l => { const { x: y } = find(view.rack, l); return html`<tr class="${l === view.load ? 'here' : ''}"><th>${l}%</th>${part({ ac: y[2] + y[4], lc: y[1] + y[3] })}</tr>`; })}</tbody></table>`;
    $('[data-undo]', panel).hidden = !mod(hall, view.load)?.has(view.rack);
    const cap = over(view.rack, view.load);
    $('.lb-over', panel).textContent = cap ? `Above the ${cap} kW rating of this rack` : '';
  };
  /** What was changed in a rack at the chosen load, as text. */
  const what = id => {
    const { x: now, set } = find(id, view.load), { x: was } = find(id, view.load, true);
    return BANKS.flatMap(([name], i) => [now[i + 1] !== was[i + 1] && `${name}: ${kw(was[i + 1])} to ${kw(now[i + 1])} kW`, now[5][i] !== was[5][i] && `${name}: BLOCK-${was[5][i]}${set} to ${now[5][i]}${set}`].filter(Boolean));
  };
  /** Lists every rack that was changed by hand in this hall, at every load, with the value before and after. */
  const changes = () => {
    const groups = loads.map(l => [l, [...(mod(hall, l) || [])].sort((a, b) => a[0].localeCompare(b[0]))]).filter(g => g[1].length), n = groups.reduce((t, g) => t + g[1].length, 0);
    if (!n) view.changes = false;
    $$('[data-changes]', box).forEach(b => { b.disabled = !n; b.setAttribute('aria-pressed', !!view.changes); b.setAttribute('aria-label', n ? `Changes (${n})` : 'Changes'); $('span', b).innerHTML = html`<span class="word">Changes </span>${n ? `(${n})` : ''}`; });
    // The bar of the full screen says what was changed at this load.
    const here = groups.find(g => g[0] === view.load)?.[1] || [], ids = here.map(x => x[0]);
    $('.lb-what', box).innerHTML = here.length ? html`<b><i class="sw edited"></i>${plural(here.length, 'rack')} changed at ${view.load}%</b><span>${view.changes ? 'The other racks are dimmed' : ids.length === 1 ? `${ids[0]} ${what(ids[0]).join(', ')}` : ids.slice(0, 3).join(', ') + (ids.length > 3 ? ` and ${ids.length - 3} more` : '')}</span>`
      : html`<b>${n ? `No changes at ${view.load}%` : 'No changes'}</b><span>Values from the workbook</span>`;
    list.hidden = !view.changes;
    if (!view.changes) return;
    const top = list.scrollTop;
    list.innerHTML = html`<header><div><h3>Changes</h3><p class="soft">${plural(n, 'rack')} changed by hand</p></div><button class="btn icon" data-hide aria-label="Close" data-tip="Close">${icon('close')}</button></header>
      ${groups.map(([l, racks]) => html`<h4>${l}% load</h4><ul>${racks.map(([id, now]) => {
        const { x: was, set } = find(id, l, true);
        return html`<li><button data-change="${l}|${id}" aria-current="${l === view.load && id === view.rack}"><b>${id}</b>${BANKS.map(([name], i) => html`${now[i + 1] !== was[i + 1] ? html`<span>${name}: ${kw(was[i + 1])} to <strong>${kw(now[i + 1])} kW</strong></span>` : ''}${now[5][i] !== was[5][i] ? html`<span>${name}: BLOCK-${was[5][i]}${set} to <strong>${now[5][i]}${set}</strong></span>` : ''}`)}${over(id, l) ? html`<span class="lb-over">Above the ${over(id, l)} kW rating</span>` : ''}</button></li>`;
      })}</ul>`)}`;
    list.scrollTop = top;
  };
  const small = () => map.size()[0] < 680; // the card lies at the bottom, and there is room for one card only
  const free = () => {
    const [W, H] = [$('.lb-scroll', box).clientWidth, $('.lb-scroll', box).clientHeight], low = W < 680;
    const card = low && (!panel.hidden ? panel : !list.hidden ? list : null);
    return { l: !low && !list.hidden ? list.offsetWidth + 8 : 0, t: 0, r: W, b: card ? H - card.offsetHeight - 8 : H };
  };
  /** Puts the card beside the rack, on the side with room, so the rack itself stays visible. */
  const place = g => {
    panel.classList.toggle('low', small());
    panel.style.left = panel.style.top = '';
    map.reveal(g);
    if (small()) return;
    const [W, H] = map.size(), r = map.rect(g), a = free(), gap = 14 + 32 * map.scale(), wide = panel.offsetWidth, tall = panel.offsetHeight;
    const left = r.r + gap + wide <= W - 8 ? r.r + gap : r.l - gap - wide >= a.l + 8 ? r.l - gap - wide : W - wide - 8;
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(Math.max(map.room()[0], Math.min(H - tall - map.room()[1] + 4, r.t - 60))) + 'px';
  };
  const openRack = (id, focus) => {
    const same = view.rack === id && !panel.hidden;
    view.rack = id;
    const { x, set } = find(id, view.load), { g } = cells.get(id), [kind, rated] = kindOf(g.dataset.kind);
    if (small() && view.changes) { view.changes = false; changes(); }
    panel.hidden = false;
    panel.innerHTML = html`<header><div><h3>Rack ${id}</h3><p class="soft">${kind}${rated ? ', ' + rated : ''}, at ${view.load}% load</p></div><button class="btn icon" data-close aria-label="Close" data-tip="Close">${icon('close')}</button></header>
      <dl class="lb-rack-sum"></dl>
      <div class="lb-banks">${BANKS.map(([name], i) => html`<fieldset data-bank="${i}"><legend>${name}</legend><label><input type="number" inputmode="decimal" min="0" max="${LIMIT}" step="any" value="${x[i + 1]}" aria-label="${name} load in kW"><span>kW</span></label>
        <div class="lb-pick" role="group" aria-label="BLOCK of ${name}">${BLOCKS.map(b => html`<button data-set="${b}" aria-pressed="${x[5][i] === b}" aria-label="BLOCK-${b}${set}" style="--h:var(--${b})">${b}${set}</button>`)}</div></fieldset>`)}</div>
      <p class="form-error" role="alert"></p><p class="lb-over" role="status"></p><button class="btn" data-undo hidden>${icon('refresh')}Reset this rack</button>
      <div class="lb-steps"></div>`;
    sums(); paint();
    if (!view.calc) recalc();
    if (!same) place(g); // another load of the same rack: the card stays where it is
    if (view.changes) changes();
    if (focus) $('input', panel).focus({ preventScroll: true });
  };
  const closeRack = () => { const c = cells.get(view.rack); view.rack = ''; panel.hidden = true; changes(); paint(); c?.g.focus({ preventScroll: true }); };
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
  const map = navigate(box, hall, id => { if (id) openRack(id, matchMedia('(pointer: fine)').matches); else if (!panel.hidden) closeRack(); }, free);
  on(box, 'click', '[data-changes]', () => { view.changes = !view.changes; if (view.changes && small() && !panel.hidden) closeRack(); changes(); paint(); if (view.changes && !map.frame.classList.contains('full')) map.frame.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' }); });
  on(list, 'click', '[data-hide]', () => { view.changes = false; changes(); paint(); });
  on(list, 'click', '[data-change]', (e, b) => {
    const [l, id] = b.dataset.change.split('|');
    view.load = +l; remember();
    map.center(cells.get(id).g);
    openRack(id);
    summary();
  });
  list.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); view.changes = false; changes(); paint(); $$('[data-changes]', box).find(b => b.offsetParent)?.focus(); } });
  on(panel, 'click', '[data-close]', closeRack);
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); closeRack(); } });
  on(panel, 'input', 'input', (e, input) => {
    const v = input.value.trim() === '' ? NaN : +input.value, ok = v >= 0 && v <= LIMIT;
    input.setAttribute('aria-invalid', !ok);
    $('.form-error', panel).textContent = ok ? '' : `Enter a load from 0 to ${kw(LIMIT)} kW.`;
    if (ok) change(+input.closest('[data-bank]').dataset.bank, Math.round(v * 1000) / 1000);
  });
  // An invalid number is not used, so the field returns to the value that counts, and the card says why.
  on(panel, 'focusout', 'input', (e, input) => {
    if (input.getAttribute('aria-invalid') !== 'true') return;
    const typed = input.value;
    input.value = find(view.rack, view.load).x[+input.closest('[data-bank]').dataset.bank + 1];
    input.setAttribute('aria-invalid', 'false');
    $('.form-error', panel).textContent = `${typed.trim() ? kw(+typed) + ' kW' : 'An empty field'} was not used. Enter a load from 0 to ${kw(LIMIT)} kW.`;
  });
  on(panel, 'click', '[data-set]', (e, b) => { const f = b.closest('[data-bank]'); $$('[data-set]', f).forEach(x => x.setAttribute('aria-pressed', x === b)); change(+f.dataset.bank, null, b.dataset.set); });
  on(panel, 'click', '[data-undo]', () => { mod(hall, view.load).delete(view.rack); summary(); openRack(view.rack, true); });
  on(box, 'click', '[data-load]', (e, b) => { view.load = +b.dataset.load; remember(); summary(); view.rack ? openRack(view.rack) : paint(); });
  on(box, 'click', '[data-block]', (e, b) => { view.focus = view.focus === b.dataset.block ? '' : b.dataset.block; focused(); paint(); });
  on(box, 'click', '[data-block-all]', () => { const back = view.focus; view.focus = ''; focused(); paint(); $$('[data-block]', box).find(b => b.dataset.block === back && b.offsetParent)?.focus({ preventScroll: true }); });
  const toPlan = target => { map.frame.scrollIntoView({ block: 'start' }); map.center(target); };
  on(box, 'click', '[data-row-go]', (e, b) => { view.calc = b.dataset.rowGo; recalc(); toPlan($(`.row[data-row="${view.calc}"]`, svg)); });
  on(box, 'click', '[data-go]', (e, b) => { toPlan(cells.get(b.dataset.go).g); openRack(b.dataset.go); });
  $('#lb-calc', box).onchange = e => { view.calc = e.target.value; recalc(); };
  on(box, 'click', '[data-reset]', async () => {
    const n = mod(hall, view.load)?.size || 0;
    if (!await confirmBox('Reset to Default?', `${plural(n, 'changed rack')} of ${hallName(hall)} at ${view.load}% ${n === 1 ? 'returns' : 'return'} to the values of the workbook.`, 'Reset to Default')) return;
    edits.delete(hall + '|' + view.load);
    summary(); view.rack ? openRack(view.rack) : paint();
    toast('Back to the values of the workbook');
  });
  if (!cells.has(view.rack)) view.rack = '';
  summary();
  if (view.jump && view.rack) toPlan(cells.get(view.rack).g);
  view.jump = false;
  view.rack ? openRack(view.rack) : paint();
}

/* ---------- Upload ---------- */
async function uploadDialog(hall) {
  const done = dialog({
    title: 'Update from Excel', kind: 'wide',
    body: html`<p>Upload the load bank arrangement workbook of one or more data halls. Each file replaces the plan of the hall named in its sheets (DH1 to DH4), for everyone.</p>
      <ul class="lb-files">${Object.keys(store.layout.halls).map(h => html`<li class="${h === hall ? 'here' : ''}"><b>${h}</b><span>${store.plans[h] ? html`${store.plans[h].file}<small>${stamp(store.plans[h].updatedAt)} by ${store.plans[h].updatedBy}</small>` : html`<span class="soft">No workbook yet</span>`}</span></li>`)}</ul>
      <div class="drop" data-drop tabindex="0" role="button" aria-label="Choose workbooks">${icon('upload')}<b>Drop .xlsm files here, or select to choose</b><span>The racks must match the rack layout. If they don’t, nothing changes.</span><input type="file" accept=".xlsm,.xlsx" multiple hidden></div>
      <ul class="lb-result" role="status"></ul><div class="lb-folder" hidden></div>`
  });
  const d = $('dialog.wide[open]'), zone = $('.drop', d), input = $('input[type=file]', d), out = $('.lb-result', d);
  let changed = false;
  const line = (good, title, text) => { const li = document.createElement('li'); li.className = good ? 'good' : 'bad'; li.innerHTML = html`${icon(good ? 'check' : 'issue')}<span><b>${title}</b>${text}</span>`; return li; };
  const forget = h => { for (const k of [...edits.keys()]) if (k.startsWith(h + '|')) edits.delete(k); changed = true; }; // the simulation was based on the old plan

  /* The same workbooks can be put in a Google Drive folder */
  const box = $('.lb-folder', d), folder = f => {
    const fresh = f.files.filter(x => x.status === 'New').length;
    box.hidden = false;
    box.innerHTML = html`<p>Or put the files in the <b>Load Bank Plan</b> folder in Google Drive. They are read with the next automatic sync, or now.${fresh ? html` <b>${plural(fresh, 'new file')} in the folder.</b>` : ''}</p>
      <div><a class="btn" href="${f.url}" target="_blank" rel="noopener noreferrer">${icon('file')}Open folder</a><button type="button" class="btn" data-read>${icon('refresh')}Read folder now</button></div>`;
  };
  api('getLoadBankFolder').then(f => { if (d.open) folder(f); }).catch(() => {}); // the upload above works without the folder
  on(box, 'click', '[data-read]', async (e, b) => {
    b.disabled = true;
    out.innerHTML = html`<li>Reading the folder…</li>`;
    try {
      const f = await api('syncLoadBank'), bad = f.files.filter(x => x.status === 'Not used');
      f.updated.forEach(forget);
      out.replaceChildren(...f.updated.map(h => line(true, `${hallName(h)} updated`, f.files.find(x => x.hall === h)?.name || '')), ...bad.map(x => line(false, `${x.name} was not used`, x.reason)));
      if (!out.children.length) out.innerHTML = html`<li>No new or changed workbooks in the folder.</li>`;
      folder(f);
    } catch (err) { out.replaceChildren(line(false, 'The folder was not read', err.message)); b.disabled = false; }
  });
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
        forget(r.hall);
        li.replaceWith(line(true, `${hallName(r.hall)} updated`, `${file.name}, ${r.loads.map(l => l + '%').join(', ')}`));
      } catch (err) { li.replaceWith(line(false, `${file.name} was not used`, err.message)); }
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
