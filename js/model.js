// Turns the published snapshot into objects the pages can filter and total.
import { app } from './core.js';

export const LEVELS = ['CxL1', 'CxL2', 'CxL3', 'CxL4', 'CxL5'];
const RATE = [0, .5, 1]; // same earned value as the workbook: in progress counts 50%

/** Planned progress on the data date: linear from plan start to plan finish, both days included. */
export const planned = (start, finish, date) => start === null || finish === null ? 0 : Math.max(0, Math.min(1, (date - start + 1) / (finish - start + 1)));

export async function unpack(base64) {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

export function buildModel(snap) {
  const date = snap.dataDate;
  const cell = c => c && { start: c[0], finish: c[1], before: c[2], now: c[3], remark: c[4], rate: RATE[c[3]], plan: planned(c[0], c[1], date), overdue: c[1] !== null && c[1] < date && c[3] < 2, due: c[1] === date && c[3] < 2 };
  const eq = snap.equipment.map(e => ({ id: e[0], desc: e[1], type: e[2], vendor: e[3], disc: e[4], lv: [cell(e[5]), cell(e[6]), cell(e[7]), null, null], alias: '', steps: [null, null, null, null, null] }));
  const byId = new Map(eq.map(e => [e.id, e]));
  const disciplines = [...new Set(eq.map(e => e.disc))].sort((a, b) => order(a) - order(b));

  const stack = [];
  const nodes = snap.schedule.map((r, i) => {
    const n = { i, depth: r[0], name: r[1], start: r[2], finish: r[3], dur: r[4], pred: r[5], level: r[6], leaf: r[7] > -2, eq: r[7] >= 0 ? eq[r[7]] : null, how: r[8], alias: r[9] || '', end: i };
    stack.length = n.depth;
    n.up = stack[n.depth - 1] || null;
    stack[n.depth] = n;
    for (let p = n.up; p; p = p.up) p.end = i;
    n.disc = n.level === 4 ? disciplines.find(d => n.name.includes(d.replace(' System', ''))) || '' : n.depth === 1 ? n.name : n.up?.disc || '';
    if (!disciplines.includes(n.disc)) n.disc = n.eq?.disc || (n.disc === 'TAB' ? 'Mechanical' : '');
    n.system = n.depth >= 2 ? (n.depth === 2 ? n.name : n.up.system) : '';
    return n;
  });
  for (const n of nodes) {
    if (!n.leaf) continue;
    if (n.eq && n.level === 3) n.eq.lv[3] = { start: n.start, finish: n.finish, now: null, rate: 0, plan: planned(n.start, n.finish, date) };
    if (n.alias) n.eq.alias = n.alias;
    n.status = nodeStatus(n, date);
    if (n.eq) n.eq.steps[n.level] = n.status;
    n.rate = n.level < 3 && n.eq ? n.eq.lv[n.level].rate : 0;
  }
  for (const s of snap.scurve) s.byDay = new Map(s.points.map(p => [p[0], p]));
  return { snap, date, eq, byId, nodes, disciplines, vendors: [...new Set(eq.map(e => e.vendor))].sort(), types: [...new Set(eq.map(e => e.type))].sort(), levels: snap.levels };
}

const order = d => { const i = ['Electrical', 'Mechanical', 'Plumbing', 'Fire System', 'Fuel System'].indexOf(d); return i < 0 ? 9 : i; };

/** Status of one schedule line. Lines without reported progress are never shown as overdue. */
function nodeStatus(n, date) {
  const c = n.level < 3 ? n.eq?.lv[n.level] : null;
  if (!c) return n.level > 2 && n.start > date ? 0 : 'none';
  if (c.now === 2) return 2;
  if (n.finish !== null && n.finish < date) return 'overdue';
  if (c.now === 0) return 0;
  return c.rate * 100 + (app.settings.tolerance || 0) < planned(n.start, n.finish, date) * 100 ? 'behind' : 'ontrack';
}

export const inScope = e => (!app.disc.size || app.disc.has(e.disc)) && (!app.vendor.size || app.vendor.has(e.vendor));
export const scoped = () => app.model.eq.filter(inScope);
export const isScoped = () => app.disc.size + app.vendor.size > 0;

/** Totals for one Cx level over a list of equipment (CxL1-3) or schedule lines (CxL4-5). */
export function totals(level, list) {
  const t = { total: 0, done: 0, active: 0, idle: 0, overdue: 0, due: 0, actual: 0, plan: 0, start: null, finish: null, reported: level < 3 };
  const date = app.model.date;
  const add = (c, rate) => {
    t.total++; t.actual += rate; t.plan += c.plan ?? planned(c.start, c.finish, date);
    if (c.start !== null && (t.start === null || c.start < t.start)) t.start = c.start;
    if (c.finish !== null && c.finish > t.finish) t.finish = c.finish;
  };
  if (level < 3) for (const e of list) {
    const c = e.lv[level];
    if (!c) continue;
    add(c, c.rate);
    t[['idle', 'active', 'done'][c.now]]++;
    if (c.overdue) t.overdue++;
    if (c.due) t.due++;
  } else for (const n of list) { add(n, 0); t.idle++; }
  if (t.total) { t.actual /= t.total; t.plan /= t.total; }
  t.variance = t.total ? (t.actual - t.plan) * 100 : null;
  t.status = statusOf(t);
  return t;
}

/** Overall status rule for a level, discipline or system. */
export function statusOf(t) {
  if (!t.total || t.actual === 0) return 0;
  if (t.done === t.total) return 2;
  return t.overdue || t.actual * 100 + (app.settings.tolerance || 0) < t.plan * 100 ? 'behind' : 'ontrack';
}

/** Schedule lines of CxL4 / CxL5 that match the header filters. */
export const laterItems = level => app.model.nodes.filter(n => n.leaf && n.level === level && (!app.disc.size || app.disc.has(n.disc)) && (!app.vendor.size || (n.eq && app.vendor.has(n.eq.vendor))));
export const levelTotals = level => totals(level, level < 3 ? scoped() : laterItems(level));
