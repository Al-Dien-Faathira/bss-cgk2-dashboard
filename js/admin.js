// Developer pages: data review and publishing, users, activity log, system settings.
import { app, api, ask, known, html, $, $$, on, icon, toast, dialog, confirmBox, day, stamp, num, pct, plural, today, emptyState, info, cardRows } from './core.js';
import { table } from './table.js';
import { ITEMS, MAX_FOLDERS, treeOf, defaultTree, flat, walk, find, nameOf, iconOf, isAdmin, holdsAdmin, foldersIn } from './menu.js';

const dl = list => html`<dl class="rows">${list.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
const size = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1000)) + ' KB';
const run = async (button, work) => {
  const text = button.textContent;
  button.disabled = true; button.textContent = 'Working…';
  try { await work(); } catch (err) { toast(err.message, 'error'); }
  if (button.isConnected) { button.disabled = false; button.textContent = text; }
};
/** Sends a change. Remembered answers may be out of date after it. */
const send = async (action, payload) => { const r = await api(action, payload); app.kept = new Map(); return r; };

const DAY = 864e5, dayStart = d => d * DAY - 7 * 36e5;
const READS = {
  data: () => [['getInboxStatus'], ['getDraft'], ['listSnapshots']], users: () => [['listUsers']], system: () => [['getSettings']], sidebar: () => [['getSidebar']],
  log: () => [['getLogs', { from: dayStart(today() - 6), to: dayStart(today() + 1) - 1 }]]
};
/**
 * Shows the remembered answers at once, asks the server again, and draws the page again only if something changed.
 * draw(el, answers, again): again() reads fresh data after a change and keeps the old page until it arrives.
 */
const page = (key, draw) => async function open(host, changed) {
  const reads = READS[key](), old = changed === true ? [] : reads.map(x => known(...x)), ready = old.length > 0 && old.every(d => d !== undefined), box = app.kept;
  const show = list => { const el = document.createElement('div'); el.oninput = () => { el.dataset.used = 1; }; host.replaceChildren(el); draw(el, structuredClone(list), () => open(host, true)); };
  if (ready) show(old); else if (changed !== true) host.innerHTML = '<div class="card skeleton tall"></div>';
  let next;
  try { next = await Promise.all(reads.map(x => ask(x[0], x[1], true))); } catch (err) {
    if (!ready && changed !== true) throw err;
    if (app.user) toast(err.message, 'error');
    return;
  }
  // Never replace a page the user has started to fill in, or one that shows newer data already.
  if (!host.isConnected || box !== app.kept || (ready && (JSON.stringify(next) === JSON.stringify(old) || host.firstChild.dataset.used || $('dialog[open]')))) return;
  show(next);
};
/** Reads the admin pages in the background, so that they open at once. */
export const warm = () => Promise.allSettled(Object.values(READS).flatMap(list => list()).map(x => ask(...x)));

/* ---------- Data ---------- */
const HOW = { exact: 'Same ID', renamed: 'Renamed', review: 'Matched by room order', manual: 'Set by developer', removed: 'Not in the register', activity: 'Activity, not equipment' };

let lastRun = null; // result of the last publish in this visit

export const dataPage = page('data', (el, [box, draft, snaps], again) => {
  const sync = draft?.sample?.sync || app.model?.snap.sync, kind = { progress: 'Work summary', activity: 'Activity plan', schedule: 'Schedule' };
  const errors = draft ? draft.issues.filter(i => i.level === 'error').length : 0;
  el.innerHTML = html`<section class="card"><div class="section-head"><h2>Inbox</h2><span class="soft">Last sync ${stamp(box.lastSync)}${box.nextSync ? ', next ' + stamp(box.nextSync) : ''}</span><span class="grow"></span><a class="btn" href="${box.inboxUrl}" target="_blank" rel="noopener noreferrer">${icon('file')}Open Inbox folder</a><button class="btn primary" data-sync>Sync now</button></div>
      <label class="drop" data-drop tabindex="0">${icon('upload')}<b>Drop one or more workbooks here, or choose files</b><span>Daily Cx Work Summary, Daily Cx Activity Plan and Cx Schedule. .xlsx, up to 15 MB each. They are read together and published at once.</span><input type="file" accept=".xlsx" multiple data-file hidden></label>
      ${lastRun ? html`<div class="run"><h3>Published ${stamp(lastRun.at)}</h3><div class="two"><div><h4>Changes</h4>${lastRun.changes.length ? html`<ul class="plain">${lastRun.changes.map(c => html`<li>${c}</li>`)}</ul>` : html`<p class="soft">No changes from the previous data.</p>`}</div>
        <div><h4>${plural(lastRun.warnings.length, 'warning')}</h4>${lastRun.warnings.length ? html`<ul class="plain issues">${lastRun.warnings.map(w => html`<li class="warning">${w}</li>`)}</ul>` : html`<p class="soft">No problems found.</p>`}</div></div><p class="note">Wrong data? Use “Roll back to this” in Snapshot history.</p></div>` : ''}
      ${box.files.length ? html`<div class="table-wrap"><table><thead><tr><th>File</th><th>Type</th><th>Uploaded</th><th>Status</th><th>Reason</th></tr></thead><tbody>${box.files.map(f => html`<tr><th scope="row">${f.name}</th><td>${kind[f.type] || 'Unrecognized'}</td><td>${stamp(f.uploaded)}</td><td>${f.status}</td><td>${f.reason}</td></tr>`)}</tbody></table></div>` : html`<p class="soft">The Inbox is empty. Files move to the Current folder after they are published.</p>`}</section>
    ${draft ? html`<section class="card"><div class="section-head"><h2>${errors ? 'This data can’t be published' : 'Not published yet'}</h2><span class="soft">Synced ${stamp(draft.created)}</span></div>
      ${dl([['Data date', draft.dataDate ? day(draft.dataDate) : 'Not found'], ...draft.sources.map(s => [kind[s.type], s.name + (s.fresh ? ' (new)' : ' (unchanged)')])])}
      <div class="two"><div><h3>Changes from the published data</h3>${draft.changes.length ? html`<ul class="plain">${draft.changes.map(c => html`<li>${c}</li>`)}</ul>` : html`<p class="soft">No changes.</p>`}</div>
      <div><h3>Validation: ${plural(errors, 'error')}, ${plural(draft.issues.length - errors, 'warning')}</h3>${draft.issues.length ? html`<ul class="plain issues">${draft.issues.map(i => html`<li class="${i.level}"><b>${i.level === 'error' ? 'Error' : 'Warning'}</b> ${i.sheet}${i.row ? ', row ' + i.row : ''}${i.sheet ? ': ' : ''}${i.message}</li>`)}</ul>` : html`<p class="soft">No problems found.</p>`}</div></div>
      ${errors ? html`<p class="note">Fix the errors in the workbook and upload it again. The dashboard keeps showing the published data.</p>` : html`<p class="actions"><button class="btn primary" data-publish>Publish</button></p>`}</section>` : ''}
    <section class="card"><div class="section-head"><h2>Snapshot history</h2><span class="grow"></span><button class="btn" data-del disabled>Delete selected</button><button class="btn" data-delall>Delete all except current</button></div>
      ${snaps.length ? html`<div class="table-wrap"><table><thead><tr><th></th><th>Data date</th><th>Status</th><th>Published</th><th>By</th><th class="n">Size</th><th>Changes</th><th></th></tr></thead><tbody>${snaps.map(s => html`<tr><td>${s.live || s.status === 'deleted' ? '' : html`<input type="checkbox" data-pick="${s.id}" aria-label="Select ${s.id}">`}</td><td>${day(s.dataDate)}</td><td>${s.live ? html`<b>Current</b>` : s.status.replace('_', ' ').replace(/^./, c => c.toUpperCase())}</td><td>${stamp(s.publishedAt)}</td><td>${s.publishedBy}</td><td class="n">${size(s.size)}</td><td class="wrap">${s.changes}</td><td>${!s.live && (s.status === 'published' || s.status === 'rolled_back') ? html`<button class="btn" data-roll="${s.id}" data-date="${day(s.dataDate)}">Roll back to this</button>` : ''}</td></tr>`)}</tbody></table></div>` : emptyState('No snapshots yet', 'A snapshot is stored every time new data is synced.')}</section>
    <section class="card"><div class="section-head"><h2>Equipment ID match</h2>${info('The Cx Schedule and the Equipment Register do not always use the same ID. This list shows how each schedule ID was matched.')}<span class="grow"></span><button class="btn" data-rebuild data-tip="Read the workbooks again with your corrections and publish">Apply corrections</button></div><div id="ids"></div></section>`;

  cardRows(el);
  if (sync) table($('#ids', el), {
    id: 'ids', rows: () => sync.pairs.map(p => ({ s: p[0], r: p[1], how: HOW[p[2]] || p[2], why: p[3] })), unit: 'schedule IDs', label: 'Equipment ID match', search: r => r.s + ' ' + (r.r || '') + ' ' + (r.why || ''),
    columns: [{ k: 's', label: 'ID in Cx Schedule', w: 17, get: r => r.s }, { k: 'r', label: 'ID in Equipment Register', w: 17, get: r => r.r || '' }, { k: 'how', label: 'Match', w: 11, get: r => r.how }, { k: 'why', label: 'Reason', w: 17, get: r => r.why || '' }, { k: 'x', label: 'Correction', w: 7.6, get: () => '', filter: false, cell: r => html`<button class="btn row-btn" data-map="${r.s}" data-now="${r.r || ''}">Change</button>` }]
  });

  /** Syncs every Inbox file in one go. An older back-end only prepares the data, so it is published from here. */
  const syncAll = async rebuild => {
    const r = await send('sync', { rebuild });
    if (r.found && !r.errors && !r.published) await send('publish', { id: r.id, reviewed: true });
    if (!r.found || r.errors) {
      toast(r.found ? plural(r.errors, 'error') + ' found, nothing was published' : 'No new files in the Inbox', r.found ? 'error' : undefined);
      return again();
    }
    lastRun = { at: Date.now(), changes: r.changes || [], warnings: r.warnings || [] };
    toast('Data published');
    await app.open();
  };
  on(el, 'click', '[data-sync]', (e, b) => run(b, () => syncAll(false)));
  const zone = $('[data-drop]', el), MB = 1048576;
  const read = file => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => bad(new Error('The file could not be read')); r.readAsDataURL(file); });
  const fileDay = f => +(f.name.match(/20\d{6}/)?.[0] || 0);
  const upload = async list => {
    if (!list.length || zone.classList.contains('busy')) return;
    const bad = list.find(f => !/\.xlsx$/i.test(f.name) || f.size > 15 * MB);
    if (bad) return toast(bad.name + (/\.xlsx$/i.test(bad.name) ? ' is larger than 15 MB' : ' is not an .xlsx workbook'), 'error');
    // Oldest first: of two files of the same type, the last one sent is kept.
    const files = [...list].sort((a, b) => fileDay(a) - fileDay(b)), note = $('b', zone), text = note.textContent;
    let sent = 0;
    zone.classList.add('busy');
    for (const [i, file] of files.entries()) {
      note.textContent = `Uploading ${files.length > 1 ? `${i + 1} of ${files.length}: ` : ''}${file.name}…`;
      try { await send('uploadFile', { name: file.name, data: await read(file), hold: true }); sent++; } catch (err) { toast(file.name + ': ' + err.message, 'error'); }
    }
    note.textContent = 'Reading and publishing…';
    try { if (sent) await syncAll(false); } catch (err) { toast(err.message, 'error'); }
    if (zone.isConnected) { zone.classList.remove('busy'); note.textContent = text; }
  };
  zone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('[data-file]', zone).click(); } });
  $('[data-file]', zone).addEventListener('change', e => { upload([...e.target.files]); e.target.value = ''; });
  ['dragenter', 'dragover'].forEach(t => zone.addEventListener(t, e => { e.preventDefault(); zone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => zone.addEventListener(t, e => { e.preventDefault(); zone.classList.remove('over'); }));
  zone.addEventListener('drop', e => upload([...e.dataTransfer.files]));
  on(el, 'click', '[data-rebuild]', (e, b) => run(b, () => syncAll(true)));
  on(el, 'click', '[data-publish]', async (e, b) => {
    if (!await confirmBox('Publish this data?', `Everyone will see data as of ${day(draft.dataDate)}.`, 'Publish')) return;
    run(b, async () => { await send('publish', { id: draft.id, reviewed: true }); toast('Data published'); await app.open(); });
  });
  on(el, 'click', '[data-roll]', async (e, b) => {
    if (!await confirmBox('Roll back?', `Everyone will see data as of ${b.dataset.date} again.`, 'Roll back')) return;
    run(b, async () => { await send('rollback', { id: b.dataset.roll }); toast('Rolled back'); await app.open(); });
  });
  const picked = () => $$('[data-pick]:checked', el).map(x => x.dataset.pick);
  on(el, 'change', '[data-pick]', () => { $('[data-del]', el).disabled = !picked().length; });
  const remove = async p => {
    const r = await dialog({ title: 'Delete snapshots?', body: html`<p>${p.all ? 'Every snapshot except the current one' : plural(p.ids.length, 'snapshot')} will move to the Drive trash.</p><label class="field">Type DELETE to confirm<input name="confirm" autocomplete="off"></label>`, actions: [['Cancel', ''], ['Delete', 'yes', 'danger']], onSubmit: async d => ({ n: await send('deleteSnapshots', { ...p, confirm: d.confirm }) }) });
    if (r) { toast(plural(r.n, 'snapshot') + ' deleted'); again(); }
  };
  on(el, 'click', '[data-del]', () => remove({ ids: picked() }));
  on(el, 'click', '[data-delall]', () => remove({ all: true }));
  on(el, 'click', '[data-map]', async (e, b) => {
    const id = b.dataset.map;
    const r = await dialog({
      title: 'Change the match', body: html`<p>Schedule ID <b>${id}</b></p><label class="field">Equipment ID in the register<input name="equipment" list="register" value="${b.dataset.now}" autocomplete="off"></label><datalist id="register">${(app.model?.eq || []).map(x => html`<option value="${x.id}">`)}</datalist><p class="note">Leave it empty if this line is not equipment.</p>`,
      actions: [['Cancel', ''], ['Use automatic match', 'auto'], ['Save', 'save', 'primary']],
      onSubmit: async d => {
        const eq = d.equipment.trim();
        if (d.action === 'save' && eq && app.model && !app.model.byId.has(eq)) throw new Error('That ID is not in the Equipment Register.');
        await send('saveIdMap', { schedule: id, equipment: d.action === 'auto' ? null : eq });
        return d;
      }
    });
    if (r) toast('Saved. Select Apply corrections to use it.');
  });
});

/* ---------- Users ---------- */
const showPassword = r => dialog({ title: 'Temporary password', body: html`<p>Give this password to <b>${r.username}</b>. It is shown only once and must be changed at first sign-in.</p><p class="secret can-copy">${r.temporaryPassword}</p>`, actions: [['Done', 'ok', 'primary']] });
const own = html`<label class="field">Your own password<input name="password" type="password" autocomplete="current-password"></label>`;
const roles = now => html`<label class="field">Role<select name="role"><option value="viewer" ${now === 'viewer' ? html`selected` : ''}>Viewer</option><option value="developer" ${now === 'developer' ? html`selected` : ''}>Developer</option></select></label>`;

export const usersPage = page('users', (el, [users], again) => {
  el.innerHTML = html`<section class="card"><div class="section-head"><h2>${plural(users.length, 'user')}</h2><span class="grow"></span><button class="btn primary" data-new>${icon('plus')}Create user</button></div>
    <div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Last sign-in</th><th>Created</th><th>Actions</th></tr></thead><tbody>${users.map(u => { const self = u.id === app.user.id; return html`<tr><th scope="row">${u.name}</th><td>${u.username}</td><td>${u.role === 'developer' ? 'Developer' : 'Viewer'}</td><td>${!u.active ? 'Deactivated' : u.locked ? 'Locked' : u.mustChange ? 'Waiting for first password change' : 'Active'}</td><td>${stamp(u.lastLogin)}</td><td>${stamp(u.created)}</td>
      <td class="row-actions"><button class="btn" data-op="edit" data-id="${u.id}">Edit</button>${u.locked ? html`<button class="btn" data-op="unlock" data-id="${u.id}">Unlock</button>` : ''}${self ? '' : html`<button class="btn" data-op="reset" data-id="${u.id}">Reset password</button><button class="btn" data-op="${u.active ? 'deactivate' : 'activate'}" data-id="${u.id}">${u.active ? 'Deactivate' : 'Activate'}</button><button class="btn danger" data-op="delete" data-id="${u.id}">Delete</button>`}</td></tr>`; })}</tbody></table></div></section>`;
  cardRows(el);
  on(el, 'click', '[data-new]', async () => {
    const r = await dialog({ title: 'Create user', body: html`<label class="field">Full name<input name="name" autocomplete="off"></label><label class="field">Username<input name="username" autocomplete="off"></label>${roles('viewer')}<div data-dev hidden>${own}</div>`, actions: [['Cancel', ''], ['Create user', 'yes', 'primary']], onSubmit: d => send('createUser', d) });
    if (r) { await showPassword(r); again(); }
  });
  on(el, 'click', '[data-op]', async (e, b) => {
    const u = users.find(x => x.id === b.dataset.id), op = b.dataset.op, change = d => send('changeUser', { ...d, id: u.id, op }), sure = op === 'delete' || u.role === 'developer';
    if (op === 'unlock' || (op === 'activate' && !sure)) { run(b, async () => { await change({}); toast('User updated'); await again(); }); return; }
    const text = { edit: ['Edit user', 'Save'], activate: ['Activate this user?', 'Activate'], deactivate: ['Deactivate this user?', 'Deactivate'], reset: ['Reset this password?', 'Reset password'], delete: ['Delete this user?', 'Delete'] }[op];
    const why = { activate: `${u.name} will be able to sign in again.`, deactivate: `${u.name} will be signed out and can’t sign in again until you activate the account.`, reset: `${u.name} will be signed out and needs the new temporary password.`, delete: `The account of ${u.name} will be removed. This can’t be undone.` }[op];
    const self = u.id === app.user.id;
    const r = await dialog({
      title: text[0], body: op === 'edit' ? html`<label class="field">Full name<input name="name" value="${u.name}"></label>${self ? html`<input type="hidden" name="role" value="${u.role}">` : html`${roles(u.role)}<div data-dev ${u.role === 'developer' ? '' : html`hidden`}>${own}</div>`}` : html`<p>${why}</p>${sure ? own : ''}`,
      actions: [['Cancel', ''], [text[1], 'yes', op === 'delete' ? 'danger' : 'primary']], onSubmit: change
    });
    if (!r) return;
    if (r.temporaryPassword) await showPassword(r); else toast('User updated');
    again();
  });
});
// Choosing the developer role, or changing a role, needs the password of the signed-in developer.
document.addEventListener('change', e => { if (e.target.name === 'role') { const box = e.target.closest('form')?.querySelector('[data-dev]'); if (box) box.hidden = false; } });

/* ---------- Activity log ---------- */
export const logPage = page('log', (el, [first]) => {
  const iso = d => new Date(d * DAY).toISOString().slice(0, 10), now = today();
  const ms = v => Date.parse(v + 'T00:00:00+07:00');
  el.innerHTML = html`<section class="card"><div class="toolbar"><label class="field-inline">From <input type="date" name="from" value="${iso(now - 6)}"></label><label class="field-inline">To <input type="date" name="to" value="${iso(now)}"></label></div><div id="log"></div></section>`;
  const draw = rows => {
    table($('#log', el), {
      id: 'log', rows: () => rows, unit: 'entries', label: 'Activity log', search: r => r.join(' '), emptyTitle: 'No activity in these dates', emptyText: 'Choose other dates.',
      columns: [{ k: 't', label: 'Time (WIB)', w: 12, get: r => r[0], cell: r => stamp(r[0]), filter: false }, ...['User', 'Role', 'Action', 'Detail', 'Location', 'Device'].map((l, i) => ({ k: l, label: l, w: [9, 7, 11, 18, 9, 10][i], get: r => r[i + 1], filter: l !== 'Detail' }))]
    });
  };
  on(el, 'change', 'input[type=date]', () => {
    const from = $('[name=from]', el).value, to = $('[name=to]', el).value;
    if (from && to) api('getLogs', { from: ms(from), to: ms(to) + DAY - 1 }).then(draw).catch(err => toast(err.message, 'error'));
  });
  draw(first);
});

/* ---------- System settings ---------- */
const FIELDS = {
  Project: [['location', 'Project location'], ['data_date', 'Data date override', 'date', 'Leave empty to use the date in the workbook'], ['announcement', 'Announcement for all users', 'area']],
  Schedule: [['tolerance', 'On schedule tolerance (%)', 'number'], ['workdays', 'Working days', [[5, 'Monday to Friday'], [6, 'Monday to Saturday'], [7, 'Every day']]], ['holidays', 'Holidays', 'area', 'Dates like 2026-12-25, separated by commas']],
  Workbooks: [['progress_keyword', 'Work summary file name contains'], ['activity_keyword', 'Activity plan file name contains'], ['schedule_keyword', 'Schedule file name contains'], ['schedule_group', 'Schedule group pattern'], ['level_pattern', 'Cx level pattern'], ['sync_minutes', 'Automatic sync', [[0, 'Off'], [30, 'Every 30 minutes'], [60, 'Every 60 minutes']]]],
  Storage: [['retention_days', 'Keep snapshots (days)', 'number'], ['log_days', 'Keep activity log (days)', 'number'], ['trash_old_files', 'Trash old files', 'bool', 'Moves the old workbooks to the trash after publishing']],
  'Sign-in': [['idle_minutes', 'Inactivity limit (minutes)', 'number'], ['session_hours', 'Longest session (hours)', 'number'], ['password_min', 'Password length (minimum)', 'number'], ['login_attempts', 'Attempts before lockout', 'number'], ['lockout_minutes', 'Lockout (minutes)', 'number'], ['maintenance', 'Maintenance mode', 'bool', 'Only developers can sign in']],
  Protection: [['anti_copy', 'Block copying', 'bool'], ['block_print', 'Block printing', 'bool']]
};

export const systemPage = page('system', (el, [s]) => {
  const input = ([k, label, type, hint]) => {
    const v = s[k];
    if (type === 'bool') return html`<div class="set"><b class="label">${label}${hint ? info(hint) : ''}</b><button type="button" class="switch" role="switch" aria-checked="${!!v}" aria-label="${label}" data-key="${k}"><i></i></button></div>`;
    const c = Array.isArray(type) ? html`<select name="${k}" aria-label="${label}">${type.map(([a, t]) => html`<option value="${a}" ${a === v ? html`selected` : ''}>${t}</option>`)}</select>` : type === 'area' ? html`<textarea name="${k}" rows="1" aria-label="${label}">${v}</textarea>` : html`<input name="${k}" type="${type || 'text'}" value="${v}" aria-label="${label}">`;
    return html`<div class="field"><span class="label">${label}${hint ? info(hint) : ''}</span>${c}</div>`;
  };
  el.innerHTML = html`<form class="card panel">${Object.entries(FIELDS).map(([t, f]) => html`<section><h2>${t}</h2><div class="controls">${f.map(input)}</div></section>`)}<div class="foot"><button class="btn primary">Save system settings</button></div></form>`;
  on(el, 'click', '.switch[data-key]', (e, b) => b.setAttribute('aria-checked', b.getAttribute('aria-checked') !== 'true'));
  $('form', el).onsubmit = e => {
    e.preventDefault();
    const next = {}, changed = {};
    for (const [k, v] of new FormData(e.target)) next[k] = typeof s[k] === 'number' ? +v : v;
    $$('.switch[data-key]', el).forEach(b => { next[b.dataset.key] = b.getAttribute('aria-checked') === 'true'; });
    for (const k in next) if (next[k] !== s[k]) changed[k] = next[k];
    if (!Object.keys(changed).length) return toast('Nothing to save');
    run(e.submitter, async () => {
      s = await send('saveSettings', { settings: changed });
      for (const k in app.settings) app.settings[k] = s[k];
      toast('System settings saved');
    });
  };
});

/* ---------- Sidebar ---------- */
export const sidebarPage = page('sidebar', (el, [saved], again) => {
  const same = () => JSON.stringify(flat(draft)) === JSON.stringify(flat(treeOf(saved)));
  let draft = app.menuDraft || treeOf(saved); // unsaved changes survive a visit to another page
  el.innerHTML = html`<section class="card side-edit"><div class="section-head"><h2>Menu order</h2><span class="grow"></span>
      <button class="btn" data-new="folder">${icon('plus')}Add folder</button><button class="btn" data-new="link">${icon('plus')}Add link</button><button class="btn" data-reset>Reset to default</button></div>
    <p class="note">The sidebar shows your changes at once, for you only. Everyone gets them after you save.</p>
    <ol class="menu-tree"></ol>
    <div class="foot"><span role="status"></span><button class="btn" data-discard>Discard changes</button><button class="btn primary" data-save>Save sidebar</button></div></section>`;
  const status = $('[role=status]', el);

  const row = (n, depth, i, count, off) => {
    const name = nameOf(n), kind = n.type === 'folder' ? n.items.length ? plural(n.items.length, 'item') : 'Empty, so not in the menu' : n.type === 'link' ? n.url || 'Link not added yet' : n.name ? 'Page: ' + ITEMS[n.id][0] : '';
    const tool = (act, ic, text, disabled) => html`<button class="btn icon" data-act="${act}" aria-label="${text}: ${name}" data-tip="${text}" ${disabled ? html`disabled` : ''}>${icon(ic)}</button>`;
    return html`<li data-id="${n.id}" draggable="true" class="${off ? 'off' : ''}" style="--in:${depth}">${icon('grip', 'grip')}${icon(iconOf(n))}<div><b>${name}</b>${kind ? html`<small>${kind}</small>` : ''}</div>
      ${n.hidden ? html`<span class="tag">Hidden</span>` : ''}
      <span class="tools">${tool('up', 'up', 'Move up', !i)}${tool('down', 'down', 'Move down', i === count - 1)}${holdsAdmin(n) ? html`<span class="btn icon" aria-hidden="true"></span>` : tool('hide', n.hidden ? 'hide' : 'eye', n.hidden ? 'Show' : 'Hide')}${tool('edit', 'edit', 'Edit')}</span></li>`;
  };
  const draw = message => {
    const rows = [];
    walk(draft, (n, parent, depth, off) => { const list = parent ? parent.items : draft; rows.push(row(n, depth, list.indexOf(n), list.length, off)); });
    $('.menu-tree', el).innerHTML = html`${rows}`;
    const clean = same();
    app.menuDraft = clean ? null : draft;
    $('[data-save]', el).disabled = $('[data-discard]', el).disabled = clean;
    status.textContent = message || (clean ? 'No unsaved changes' : 'Unsaved changes');
    el.dataset.used = clean ? '' : 1;
    app.drawMenu(draft);
  };
  const focusRow = (id, act) => { const li = $(`li[data-id="${CSS.escape(id)}"]`, el), b = act && $(`[data-act=${act}]`, li); (b && !b.disabled ? b : $('[data-act=edit]', li))?.focus(); };
  /** Folders that may hold this item: not itself or its own contents, and never deeper than the limit. */
  const places = n => {
    const inside = new Set(), out = [['', 'Main menu']];
    if (n) walk([n], x => inside.add(x.id));
    walk(draft, (f, p, depth) => { if (f.items && !inside.has(f.id) && depth + 1 + (n ? foldersIn(n) : 0) <= MAX_FOLDERS) out.push([f.id, '\u2003'.repeat(depth) + nameOf(f)]); });
    return out;
  };
  const move = (n, to, index) => {
    const from = find(draft, n.id)?.list, list = to ? find(draft, to).n.items : draft;
    if (from) { const i = from.indexOf(n); from.splice(i, 1); if (from === list && i < index) index--; }
    list.splice(index ?? list.length, 0, n);
  };

  const edit = async (n, fresh) => {
    const at = fresh ? '' : find(draft, n.id).parent?.id || '', page = n.type === 'page', spots = places(n);
    const removable = !fresh && !page && !isAdmin(n.id);
    const r = await dialog({
      title: (fresh ? 'Add ' : 'Edit ') + (page ? 'page' : n.type),
      body: html`<label class="field">Name in the menu<input name="name" maxlength="80" value="${n.name}" placeholder="${page ? ITEMS[n.id][0] : ''}" autocomplete="off">${page ? html`<small>Leave empty to use ${ITEMS[n.id][0]}.</small>` : ''}</label>
        ${n.type === 'link' ? html`<label class="field">Address<input name="url" type="url" maxlength="500" placeholder="https://" value="${n.url}" autocomplete="off"></label><label class="field">Description<input name="description" maxlength="200" value="${n.description}" autocomplete="off"><small>Shown when the pointer is on the link.</small></label>` : ''}
        <label class="field">Location<select name="parent">${spots.map(([id, t]) => html`<option value="${id}" ${id === at ? html`selected` : ''}>${t}</option>`)}</select></label>
        ${removable && n.items?.length ? html`<p class="note">If you remove this folder, its contents move up one level.</p>` : ''}`,
      actions: [...(removable ? [['Remove ' + n.type, 'remove', 'danger']] : []), ['Cancel', ''], [fresh ? 'Add ' + n.type : 'Apply', 'ok', 'primary']],
      onSubmit: d => {
        if (d.action === 'remove') return;
        d.name = d.name.trim(); if (d.url) d.url = d.url.trim();
        if (!d.name && !page) throw new Error('Enter a name');
        if (d.url && !/^https:\/\/[^\s"'<>]+$/i.test(d.url)) throw new Error('The address must start with https://');
      }
    });
    if (!r) return;
    if (r.action === 'remove') {
      const { list, parent } = find(draft, n.id);
      list.splice(list.indexOf(n), 1, ...(n.items || []));
      draw(nameOf(n) + ' removed');
      return parent ? focusRow(parent.id) : $('[data-new]', el).focus();
    }
    n.name = page && r.name === ITEMS[n.id][0] ? '' : r.name;
    if (n.type === 'link') { n.url = r.url; n.description = r.description.trim(); }
    if (fresh || r.parent !== at) {
      if (r.parent && holdsAdmin(n)) { let off = false; walk(draft, (x, p, d, o) => { if (x.id === r.parent) off = o; }); if (off) return toast('Admin can’t go into a hidden folder', 'error'); }
      move(n, r.parent);
    }
    draw(nameOf(n) + (fresh ? ' added' : ' changed'));
    focusRow(n.id);
  };

  on(el, 'click', '[data-new]', (e, b) => edit({ id: crypto.randomUUID(), type: b.dataset.new, name: '', url: '', description: '', hidden: false, ...(b.dataset.new === 'folder' ? { items: [] } : {}) }, true));
  on(el, 'click', '[data-act]', (e, b) => {
    const { n, list } = find(draft, b.closest('li').dataset.id), act = b.dataset.act, i = list.indexOf(n);
    if (act === 'edit') return edit(n);
    if (act === 'hide') { n.hidden = !n.hidden; draw(nameOf(n) + (n.hidden ? ' hidden' : ' shown')); } else {
      const to = i + (act === 'up' ? -1 : 1);
      list.splice(i, 1); list.splice(to, 0, n);
      draw(`${nameOf(n)} moved to position ${to + 1} of ${list.length}`);
    }
    focusRow(n.id, act);
  });
  on(el, 'click', '[data-reset]', async () => {
    if (!await confirmBox('Reset the menu to its default?', 'Names, order and hidden items go back to the default, and your own folders are removed. All links are kept in Project links. Nothing changes for others until you save.', 'Reset to default')) return;
    const links = []; walk(draft, n => { if (n.type === 'link') links.push(n); });
    draft = defaultTree(links);
    draw('Menu reset to the default');
  });
  on(el, 'click', '[data-discard]', () => { draft = treeOf(saved); draw('Changes discarded'); });
  on(el, 'click', '[data-save]', (e, b) => run(b, async () => {
    saved = await send('saveSidebar', { items: flat(draft) });
    app.setSidebar(saved); draft = treeOf(saved);
    toast('Sidebar saved');
    again();
  }).then(() => { if (el.isConnected) draw(); }));

  // Mouse: drag a row above or below another one, or onto the middle of a folder.
  let held = null, drop = null;
  const list = $('.menu-tree', el), clear = () => { $$('[data-put]', list).forEach(x => x.removeAttribute('data-put')); drop = null; };
  on(list, 'dragstart', 'li', (e, li) => { held = find(draft, li.dataset.id).n; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', nameOf(held)); li.classList.add('held'); });
  on(list, 'dragover', 'li', (e, li) => {
    clear();
    if (!held) return;
    const to = find(draft, li.dataset.id), r = li.getBoundingClientRect(), y = (e.clientY - r.top) / r.height, ok = new Set(places(held).map(x => x[0]));
    const where = to.n.items && y > .3 && y < .7 ? 'in' : y < .5 ? 'before' : 'after', parent = where === 'in' ? to.n.id : to.parent?.id || '';
    let off = false; walk(draft, (x, p, d, o) => { if (x.id === parent) off = o; });
    if (to.n === held || !ok.has(parent) || (off && holdsAdmin(held))) { e.dataTransfer.dropEffect = 'none'; return; }
    e.preventDefault();
    li.dataset.put = where;
    drop = { parent, index: where === 'in' ? undefined : to.list.indexOf(to.n) + (where === 'after' ? 1 : 0) };
  });
  list.addEventListener('drop', e => { e.preventDefault(); if (!drop) return; const n = held; move(n, drop.parent, drop.index); draw(nameOf(n) + ' moved'); focusRow(n.id); });
  list.addEventListener('dragend', () => { held = null; clear(); $$('.held', list).forEach(x => x.classList.remove('held')); });
  draw();
});
