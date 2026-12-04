// One table for every menu: column filters, search, sort, groups, paging, column chooser.
import { app, html, $, $$, on, icon, popover, debounce, num, day, pct, setPref, emptyState, play } from './core.js';

const memory = {}; // filters survive moving between menus, not signing out
export const forgetTables = () => Object.keys(memory).forEach(k => delete memory[k]);

export function sourceButton(type) {
  const s = app.meta?.sources.find(x => x.type === type);
  if (!s) return '';
  return s.url ? html`<a class="btn" href="${s.url}" target="_blank" rel="noopener noreferrer" data-tip="Open ${s.name}">${icon('file')}Source</a>`
    : html`<span class="source-name" data-tip="Source file">${icon('file')}${s.name}</span>`;
}

const show = (c, v) => v === null || v === undefined || v === '' ? '' : c.type === 'date' ? day(v) : c.type === 'pct' ? pct(v) : c.type === 'num' ? num(v) : c.text ? c.text(v) : v;
const isRange = c => c.type === 'num' || c.type === 'date' || c.type === 'pct';

/**
 * o.columns: [{ k, label, w, get, cell, text, type, filter, hide }]   o.rows: () => rows
 * w: width in em. It keeps every column in its place, whatever the rows of a page contain.
 * o.groups: [row => value]   o.group: (rows, value, depth) => { columnKey: html }
 * o.groupClass: rows => class name of a group row
 * o.headerFilters: show the discipline and vendor filter next to the search box
 * o.search: row => text      o.filters: { columnKey: [values] } applied when opened from another menu
 */
export function table(host, o) {
  const st = memory[o.id] ||= { f: {}, q: '', sort: null, hidden: new Set(o.columns.filter(c => c.hide).map(c => c.k)), open: new Set(), all: false };
  if (o.filters) { st.f = {}; st.q = o.query || ''; for (const k in o.filters) st.f[k] = { set: new Set(o.filters[k]) }; if (o.groups) st.all = true; }
  let page = 0, lines = [], count = 0, total = 0;
  const col = k => o.columns.find(c => c.k === k);

  host.innerHTML = html`<div class="toolbar">
      <label class="searchbox">${icon('search')}<input type="search" placeholder="${o.placeholder || 'Search this table'}" aria-label="Search this table" value="${st.q}"></label>
      ${o.headerFilters ? html`<span data-filters></span>` : ''}${o.tools}<span class="grow"></span>
      ${o.groups ? html`<button class="btn" data-all="1" data-tip="Open every group">Expand all</button><button class="btn" data-all="0" data-tip="Close every group">Collapse all</button>` : ''}
      <button class="btn icon" data-cols aria-label="Show or hide columns" data-tip="Show or hide columns" aria-expanded="false">${icon('columns')}</button>
      ${o.source ? sourceButton(o.source) : ''}</div>
    <div class="chips"></div>${o.legend ? html`<div class="legend">${o.legend}</div>` : ''}
    <div class="table-wrap" tabindex="0" role="region" aria-label="${o.label || 'Table'}"><table class="data"><colgroup></colgroup><thead></thead><tbody></tbody></table></div>
    <div class="pager"></div>`;

  const passes = (row, skip) => {
    for (const k in st.f) {
      if (k === skip) continue;
      const c = col(k), v = c.get(row), f = st.f[k];
      if (f.set ? !f.set.has(v ?? '') : (v === null || v === undefined || (f.min !== null && v < f.min) || (f.max !== null && v > f.max))) return false;
    }
    return true;
  };

  /** Rows left after the search and every column filter, except the filter of column skip. */
  const matches = (skip, all = o.rows()) => { const q = st.q.trim().toLowerCase(); return all.filter(r => passes(r, skip) && (!q || o.search(r).toLowerCase().includes(q))); };

  function compute() {
    const all = o.rows();
    total = all.length;
    let rows = matches('', all);
    count = rows.length;
    o.onRows?.(rows);
    if (st.sort) {
      const { k, dir } = st.sort, get = col(k).get;
      rows = [...rows].sort((a, b) => { const x = get(a) ?? '', y = get(b) ?? ''; return (x === y ? 0 : x === '' ? 1 : y === '' ? -1 : (x < y ? -1 : 1) * dir); });
    }
    lines = [];
    const opened = st.all || !!st.q.trim();
    const walk = (list, depth, path) => {
      if (!o.groups || depth === o.groups.length) return list.forEach(r => lines.push({ row: r, depth }));
      const map = new Map();
      for (const r of list) { const v = o.groups[depth](r); map.has(v) ? map.get(v).push(r) : map.set(v, [r]); }
      for (const [v, part] of map) {
        const key = path + '\u0001' + v, open = opened !== st.open.has(key);
        lines.push({ group: v, rows: part, depth, key, open });
        if (open) walk(part, depth + 1, key);
      }
    };
    walk(rows, 0, '');
  }

  function draw() {
    const cols = o.columns.filter(c => !st.hidden.has(c.k)), size = app.prefs.rows, pages = Math.max(1, Math.ceil(lines.length / size));
    page = Math.min(page, pages - 1);
    $('colgroup', host).innerHTML = html`${cols.map(c => html`<col style="width:${c.w}em">`)}`;
    $('thead', host).innerHTML = html`<tr>${cols.map(c => html`<th scope="col" class="${isRange(c) ? 'n' : ''}" aria-sort="${st.sort?.k === c.k ? (st.sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><div>
      <button class="th" data-sort="${c.k}" data-tip="Sort by ${c.label}">${c.label}${st.sort?.k === c.k ? html`<i>${st.sort.dir > 0 ? '▲' : '▼'}</i>` : ''}</button>
      ${c.filter === false ? '' : html`<button class="th-f ${st.f[c.k] ? 'on' : ''}" data-filter="${c.k}" aria-label="Filter ${c.label}" data-tip="Filter ${c.label}" aria-expanded="false">${icon('filter')}</button>`}</div></th>`)}</tr>`;
    const body = $('tbody', host);
    if (!count) {
      const filtered = total > 0;
      body.innerHTML = html`<tr class="none"><td colspan="${cols.length}">${filtered ? emptyState('No data matches your filters', 'Change or clear the filters to see rows again.', html`<button class="btn" data-reset>Reset filters</button>`) : emptyState(o.emptyTitle || 'Nothing to show', o.emptyText || 'The published data has no rows for this view.')}</td></tr>`;
    } else {
      body.innerHTML = html`${lines.slice(page * size, (page + 1) * size).map(l => {
        if (l.rows) {
          const extra = o.group ? o.group(l.rows, l.group, l.depth) : {};
          // The group name may use the empty cells next to it. The count always stays on the line where the name ends.
          const filled = cols.findIndex((c, i) => i && extra[c.k] !== undefined), span = filled < 0 ? cols.length : filled;
          return html`<tr class="group g${l.depth} ${o.groupClass?.(l.rows) || ''}"><th scope="row" colspan="${span}" style="--d:${l.depth}"><button data-group="${l.key}" aria-expanded="${l.open}">${icon('right')}<span>${l.group || 'Not set'} <small>(${num(l.rows.length)})</small></span></button></th>${cols.slice(span).map(c => html`<td data-label="${c.label}" class="${isRange(c) ? 'n' : ''}">${extra[c.k]}</td>`)}</tr>`;
        }
        return html`<tr class="${o.rowClass?.(l.row) || ''}">${cols.map((c, i) => html`<td data-label="${c.label}" class="${isRange(c) ? 'n' : ''}" style="${i || !l.depth ? '' : '--d:' + l.depth}">${c.cell ? c.cell(l.row) : show(c, c.get(l.row))}</td>`)}</tr>`;
      })}`;
    }
    $('.chips', host).innerHTML = html`${Object.keys(st.f).map(k => {
      const f = st.f[k], c = col(k), v = f.set ? [...f.set].map(x => show(c, x) || 'Blank') : [];
      const label = f.set ? v.slice(0, 2).join(', ') + (v.length > 2 ? ' +' + (v.length - 2) : '') : [f.min !== null ? 'from ' + show(c, f.min) : '', f.max !== null ? 'to ' + show(c, f.max) : ''].join(' ').trim();
      return html`<button class="chip" data-drop="${k}" data-tip="Remove this filter">${c.label}: ${label}${icon('close')}</button>`;
    })}${Object.keys(st.f).length || st.q ? html`<button class="btn link" data-reset>Reset all</button>` : ''}`;
    $('.pager', host).innerHTML = html`<span>Showing ${num(count)} of ${num(total)} ${o.unit || 'rows'}</span><span class="grow"></span>
      <label>Rows <select data-size aria-label="Rows per page">${[25, 50, 100].map(n => html`<option ${n === size ? html`selected` : ''}>${n}</option>`)}</select></label>
      <button class="btn icon" data-page="-1" ${page ? '' : html`disabled`} aria-label="Previous page" data-tip="Previous page">${icon('left')}</button><span>Page ${page + 1} of ${pages}</span>
      <button class="btn icon" data-page="1" ${page < pages - 1 ? '' : html`disabled`} aria-label="Next page" data-tip="Next page">${icon('right')}</button>`;
  }
  const refresh = (keep) => { if (!keep) page = 0; compute(); draw(); };

  function openFilter(btn, k) {
    const c = col(k), f = st.f[k];
    if (isRange(c)) {
      const asInput = v => v === null || v === undefined ? '' : c.type === 'date' ? new Date(v * 864e5).toISOString().slice(0, 10) : c.type === 'pct' ? v * 100 : v;
      const box = popover(btn, html`<div class="range"><label>From<input type="${c.type === 'date' ? 'date' : 'number'}" data-r="min" value="${asInput(f?.min)}"></label><label>To<input type="${c.type === 'date' ? 'date' : 'number'}" data-r="max" value="${asInput(f?.max)}"></label></div>`);
      box?.addEventListener('input', debounce(() => {
        const read = n => { const v = $(`[data-r=${n}]`, box).value; return v === '' ? null : c.type === 'date' ? Date.parse(v) / 864e5 : c.type === 'pct' ? v / 100 : +v; };
        const min = read('min'), max = read('max');
        if (min === null && max === null) delete st.f[k]; else st.f[k] = { min, max };
        refresh();
      }, 250));
      return;
    }
    const counts = new Map();
    for (const r of matches(k)) { const v = c.get(r) ?? ''; counts.set(v, (counts.get(v) || 0) + 1); }
    const values = [...counts.keys()].sort((a, b) => a < b ? -1 : 1);
    multiSelect(btn, values.map(v => [v, show(c, v) || 'Blank', counts.get(v)]), f?.set || new Set(), set => { if (set.size) st.f[k] = { set }; else delete st.f[k]; refresh(); });
  }

  on(host, 'click', '[data-sort]', (e, t) => { const k = t.dataset.sort; st.sort = st.sort?.k !== k ? { k, dir: 1 } : st.sort.dir > 0 ? { k, dir: -1 } : null; refresh(); });
  on(host, 'click', '[data-filter]', (e, t) => openFilter(t, t.dataset.filter));
  on(host, 'click', '[data-drop]', (e, t) => { delete st.f[t.dataset.drop]; refresh(); });
  on(host, 'click', '[data-reset]', () => { st.f = {}; st.q = ''; $('.searchbox input', host).value = ''; refresh(); });
  on(host, 'click', '[data-page]', (e, t) => { page += +t.dataset.page; draw(); $('.table-wrap', host).scrollTop = 0; });
  on(host, 'click', '[data-group]', (e, t) => { const k = t.dataset.group; st.open.has(k) ? st.open.delete(k) : st.open.add(k); refresh(true); });
  on(host, 'click', '[data-all]', (e, t) => { st.all = t.dataset.all === '1'; st.open.clear(); refresh(); });
  on(host, 'change', '[data-size]', (e, t) => { setPref('rows', +t.value); refresh(); });
  on(host, 'click', '[data-cols]', (e, t) => multiSelect(t, o.columns.slice(1).map(c => [c.k, c.label]), new Set(o.columns.slice(1).map(c => c.k).filter(k => !st.hidden.has(k))), set => { st.hidden = new Set(o.columns.slice(1).map(c => c.k).filter(k => !set.has(k))); draw(); }, 'end'));
  $('.searchbox input', host).addEventListener('input', debounce(e => { st.q = e.target.value; refresh(); }, 180));
  refresh();
  return { refresh, matches, set(k, values) { if (values) st.f[k] = { set: new Set(values) }; else delete st.f[k]; refresh(); } };
}

/** Checkbox list in a popover. options: [value, label, count]. */
export function multiSelect(anchor, options, chosen, onChange, align) {
  const set = new Set(chosen);
  const box = popover(anchor, html`<div class="multi">${options.length > 8 ? html`<input type="search" placeholder="Search" aria-label="Search options">` : ''}
    <div class="multi-list">${options.map((o, i) => html`<label><input type="checkbox" value="${i}" ${set.has(o[0]) ? html`checked` : ''}><span>${o[1]}</span>${o[2] === undefined ? '' : html`<small>${num(o[2])}</small>`}</label>`)}</div>
    <button class="btn link" data-clear>Clear selection</button></div>`, align);
  if (!box) return;
  box.addEventListener('input', e => {
    if (e.target.type === 'search') return $$('.multi-list label', box).forEach(l => { l.hidden = !l.textContent.toLowerCase().includes(e.target.value.toLowerCase()); });
    const v = options[e.target.value][0];
    e.target.checked ? set.add(v) : set.delete(v);
    play('toggle');
    onChange(new Set(set));
  });
  $('[data-clear]', box).onclick = () => { set.clear(); $$('input[type=checkbox]', box).forEach(x => { x.checked = false; }); onChange(new Set()); };
}
