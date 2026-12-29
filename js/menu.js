// The sidebar: built-in pages and folders, the default order, and the order a developer saved.
import { app, html, icon } from './core.js';

// key: [name, icon, file of a page outside the dashboard, opened in a new tab]
export const ITEMS = {
  summary: ['Summary', 'summary'], 'schedule/overview': ['Overview', 'overview'], 'schedule/timeline': ['Timeline', 'timeline'],
  daily: ['Daily activity', 'daily'], overall: ['Overall status', 'status'], vendors: ['Vendor status', 'vendor'], scurve: ['S-curve', 'scurve'],
  equipment: ['Equipment ID', 'equipment'], issues: ['Issue log', 'issue'], building: ['3D Building', 'building'], settings: ['Settings', 'settings'],
  'admin/data': ['Data', 'file'], 'admin/users': ['Users', 'user'], 'admin/log': ['Activity log', 'clock'], 'admin/sidebar': ['Sidebar', 'menu'], 'admin/system': ['System settings', 'settings'],
  'sim/cdu': ['Cooling Distribution Unit', 'sim', 'equipment-simulation/mechanical/CDU-650kW-SoO.html'], 'sim/hct': ['Hybrid Cooling Tower', 'sim', 'equipment-simulation/mechanical/HCT-HXV3-SoO.html'],
  'sim/fwu': ['Fan Wall Unit', 'sim', 'equipment-simulation/mechanical/FWU-460kW-SoO.html'], 'sim/generator': ['Generator', 'sim', 'equipment-simulation/electrical/GENSET-3512B-SoO.html'],
  'sim/preaction': ['Pre Action System', 'sim', 'equipment-simulation/fire/PreAction-SoO.html'],
  'cgk1/dh1': ['Data Hall 1', 'load'], 'cgk1/dh2': ['Data Hall 2', 'load'], 'cgk1/dh3': ['Data Hall 3', 'load'], 'cgk1/dh4': ['Data Hall 4', 'load'], cgk2: ['CGK2', 'folder']
};
const FOLDERS = { loadbank: ['Load Bank Plan', 'load'], cgk1: ['CGK1', 'folder'], progress: ['Cx Progress', 'progress'], schedule: ['Cx schedule', 'schedule'], sim: ['Equipment Simulation', 'sim'], 'sim-mech': ['Mechanical', 'mech'], 'sim-elec': ['Electrical', 'elec'], 'sim-fire': ['Fire', 'fire'], links: ['Project links', 'links'], admin: ['Admin', 'admin'] };
// A list is a folder: its id first, then its contents.
const DEFAULT = [
  ['progress', 'summary', ['schedule', 'schedule/overview', 'schedule/timeline'], 'daily', 'overall', 'vendors', 'scurve', 'equipment', 'issues'],
  ['sim', ['sim-mech', 'sim/cdu', 'sim/hct', 'sim/fwu'], ['sim-elec', 'sim/generator'], ['sim-fire', 'sim/preaction']],
  ['loadbank', ['cgk1', 'cgk1/dh1', 'cgk1/dh2', 'cgk1/dh3', 'cgk1/dh4'], 'cgk2'],
  'building', ['links'], 'settings', ['admin', 'admin/data', 'admin/users', 'admin/log', 'admin/sidebar', 'admin/system']
];
export const MAX_FOLDERS = 3;

const node = x => ({ id: x.id, type: x.type, name: x.name || '', url: x.url || '', description: x.description || '', hidden: !!x.hidden, ...(x.type === 'folder' ? { items: [] } : {}) });
const make = x => Array.isArray(x) ? { ...node({ id: x[0], type: 'folder', name: FOLDERS[x[0]][0] }), items: x.slice(1).map(make) } : node({ id: x, type: 'page' });

/** Every item in display order: fn(item, parent folder or null, folders above it, hidden by itself or by a folder). */
export function walk(tree, fn, parent = null, depth = 0, off = false) {
  for (const n of tree) { fn(n, parent, depth, off || n.hidden); if (n.items) walk(n.items, fn, n, depth + 1, off || n.hidden); }
}
export const find = (tree, id) => { let hit; walk(tree, (n, parent, depth) => { if (n.id === id) hit = { n, parent, depth, list: parent ? parent.items : tree }; }); return hit; };
export const flat = tree => { const out = []; walk(tree, ({ items, ...n }, parent) => out.push({ ...n, parent: parent?.id || '' })); return out; };

/** The default order with the given links in Project links. */
export function defaultTree(links = []) {
  const tree = DEFAULT.map(make);
  find(tree, 'links').n.items = links.map(l => node({ ...l, type: 'link' }));
  return tree;
}
/** Builds the menu from the server's answer. A built-in page the saved order does not know yet goes to its default place, with the folders it needs. */
export function treeOf(saved) {
  if (!saved?.items) return defaultTree(saved?.links);
  const tree = [], folders = new Map([['', tree]]);
  for (const x of saved.items) {
    if (x.type === 'page' && !Object.hasOwn(ITEMS, x.id)) continue;
    const n = node(x);
    (folders.get(x.parent) || tree).push(n);
    if (n.items) folders.set(n.id, n.items);
  }
  const known = new Set(saved.items.map(x => x.id));
  const base = defaultTree();
  // Before the first item that follows it in the default order, or else at the end.
  const add = (n, parent) => {
    const list = parent ? folders.get(parent.id) || add(parent, find(base, parent.id).parent) : tree, order = (parent ? parent.items : base).map(x => x.id);
    const next = order.slice(order.indexOf(n.id) + 1), at = list.findIndex(x => next.includes(x.id)), item = node(n);
    list.splice(at < 0 ? list.length : at, 0, item);
    if (item.items) folders.set(n.id, item.items);
    return item.items;
  };
  walk(base, (n, parent) => { if (n.type === 'page' && !known.has(n.id)) add(n, parent); });
  return tree;
}

export const nameOf = n => n.name || (n.type === 'page' ? ITEMS[n.id][0] : 'Untitled');
export const iconOf = n => n.type === 'page' ? ITEMS[n.id][1] : n.type === 'link' ? 'links' : FOLDERS[n.id]?.[1] || 'folder';
/** The Admin menu always stays visible, so a developer can never lose this page. */
export const isAdmin = id => id === 'admin' || id.startsWith('admin/');
export const holdsAdmin = n => { let hit = false; walk([n], x => { hit ||= isAdmin(x.id); }); return hit; };
export const foldersIn = n => n.items ? 1 + Math.max(0, ...n.items.map(foldersIn)) : 0;

/** Name and visibility of a built-in page or folder in the saved menu. */
export function label(id) { const x = find(app.sidebar, id); return x?.n.name || (ITEMS[id] || FOLDERS[id])[0]; }
export function shown(id) { let on = false; walk(app.sidebar, (n, p, d, off) => { if (n.id === id) on = !off; }); return on; }

/** The menu itself. Hidden items, pages without access and folders with nothing to show are left out. */
export function menuList(tree, allowed, depth = 0) {
  return tree.map(n => {
    if (n.hidden) return '';
    const name = nameOf(n), text = html`<span>${name}</span>`;
    if (n.items) {
      const items = menuList(n.items, allowed, depth + 1).filter(Boolean);
      return items.length ? html`<div class="nav-group" data-group="${n.id}"><button aria-expanded="false" data-tip="${name}">${icon(iconOf(n))}${text}${icon('down', 'caret')}</button><div class="sub"><div>${items}</div></div></div>` : '';
    }
    const file = n.type === 'link' ? n.url : ITEMS[n.id][2];
    if (n.type === 'page' && !file) return allowed(n.id) ? html`<a href="#/${n.id}" data-page="${n.id}" data-tip="${name}">${icon(iconOf(n))}${text}</a>` : '';
    // Deep in the menu there is little room: the name gets it, and the icon shows only in the narrow menu.
    const mark = icon(iconOf(n)), deep = depth > (n.type === 'page' ? 1 : 2) ? 'deep' : '';
    return file ? html`<a class="${deep}" href="${file}" target="_blank" rel="noopener noreferrer" data-tip="${n.description || name}: open in a new tab">${mark}${text}</a>` : html`<a class="${deep}" aria-disabled="true" data-tip="${name}: link not added yet">${mark}${text}</a>`;
  });
}
