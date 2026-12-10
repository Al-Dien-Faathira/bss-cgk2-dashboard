// Personal settings. Every change applies at once and is saved to the account.
import { app, api, html, $$, on, toast, play, setPref, confirmBox, DEFAULT_PREFS, displayName, info, stamp } from './core.js';
import { MESSAGE, LEVEL, FIELDS, LIMIT } from './broadcast.js';

const cell = (label, control, hint) => html`<div class="field"><span class="label">${label}${hint ? info(hint) : ''}</span>${control}</div>`;
const choice = (key, label, options) => cell(label, html`<div class="seg" role="group" aria-label="${label}">${options.map(([v, t]) => html`<button data-set="${key}" data-value="${v}" aria-pressed="${String(app.prefs[key]) === String(v)}">${t}</button>`)}</div>`);
const toggle = (key, label) => html`<div class="set"><b>${label}</b><button class="switch" role="switch" data-toggle="${key}" aria-checked="${!!app.prefs[key]}" aria-label="${label}"><i></i></button></div>`;
const select = (key, label, options, hint) => cell(label, html`<select data-select="${key}" aria-label="${label}">${options.map(([v, t]) => html`<option value="${v}" ${String(app.prefs[key]) === String(v) ? html`selected` : ''}>${t}</option>`)}</select>`, hint);
const fact = (label, text) => cell(label, html`<span class="fact">${text}</span>`);
/** A broadcast template: empty in the preferences means the default text. */
const template = (key, label, fallback, fields, hint) => html`<label class="field wide"><span class="label">${label}${info(hint)}</span><textarea data-template="${key}" data-default="${fallback}" maxlength="${LIMIT}" rows="${key === 'broadcastLevel' ? 11 : 6}" spellcheck="false">${app.prefs[key] || fallback}</textarea><span class="tags">${fields.map(f => html`<code>${f}</code>`)}</span></label>`;
const part = (title, cells) => html`<section><h2>${title}</h2><div class="controls">${cells}</div></section>`;

export function settingsPage(host) {
  const el = document.createElement('div'), m = app.model, u = app.user;
  host.replaceChildren(el);
  const next = 'Applies at your next sign-in', all = list => [['', 'All'], ...(list || []).map(d => [d, d])];
  el.innerHTML = html`<div class="card panel">
    ${part('Profile', [cell('Display name', html`<input data-name maxlength="40" value="${displayName()}" aria-label="Display name" autocomplete="off">`, 'Shown in the header. Records keep your account name.'), fact('Username', u.username), fact('Role', u.role === 'developer' ? 'Developer' : 'Viewer'),
      fact('Last sign-in', stamp(u.lastLogin)), html`<button class="btn" data-pass>Change password</button>`, html`<button class="btn" data-others>Sign out other sessions</button>`])}
    ${part('Appearance', [choice('theme', 'Theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']]), choice('textSize', 'Text size', [[14, 'Small'], [16, 'Medium'], [18, 'Large'], [20, 'Extra large']]), choice('density', 'Table density', [['compact', 'Compact'], ['comfortable', 'Comfortable']]),
      toggle('reduceMotion', 'Reduce motion'), toggle('contrast', 'High contrast'), toggle('collapsed', 'Collapse the menu')])}
    ${part('Behavior', [select('landing', 'Page after sign-in', app.landingPages()), select('discipline', 'Default discipline', all(m?.disciplines), next), select('vendor', 'Default vendor', all(m?.vendors), next),
      choice('rows', 'Rows per page', [[25, 25], [50, 50], [100, 100]]), toggle('rememberPage', 'Open the last page'), toggle('tooltips', 'Show tooltips')])}
    ${part('Broadcast', [template('broadcastTemplate', 'Message', MESSAGE, FIELDS.message, 'Used by Create broadcast on Vendor status. {levels} is replaced by one block per Cx level. Text under Notable Issue is written by hand each time.'),
      template('broadcastLevel', 'Each Cx level', LEVEL, FIELDS.level, 'One block per chosen Cx level. Plan is the vendor’s total at that level.'), html`<button class="btn" data-template-reset>Reset the template</button>`])}
    ${part('Sound', [toggle('sound', 'Sound effects'), html`<label class="set"><b>Volume</b><input type="range" min="0" max="100" value="${app.prefs.volume}" data-volume></label>`, html`<button class="btn" data-test>Test sound</button>`])}
    <div class="foot"><button class="btn" data-defaults>Reset all settings to default</button></div></div>`;
  const change = (k, v) => { setPref(k, v); app.headerToggles(); };
  on(el, 'click', '[data-set]', (e, b) => { const k = b.dataset.set, v = b.dataset.value; change(k, typeof DEFAULT_PREFS[k] === 'number' ? +v : v); $$(`[data-set="${k}"]`, el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
  on(el, 'click', '[data-toggle]', (e, b) => { const v = !app.prefs[b.dataset.toggle]; change(b.dataset.toggle, v); b.setAttribute('aria-checked', v); });
  on(el, 'change', '[data-select]', (e, s) => change(s.dataset.select, s.value));
  on(el, 'input', '[data-volume]', (e, s) => setPref('volume', +s.value));
  on(el, 'change', '[data-name]', (e, t) => {
    const v = t.value.trim();
    change('displayName', v === u.name ? '' : v);
    t.value = displayName();
    toast('Display name saved');
  });
  on(el, 'change', '[data-template]', (e, t) => { change(t.dataset.template, t.value === t.dataset.default || !t.value.trim() ? '' : t.value); toast('Template saved'); });
  on(el, 'click', '[data-template-reset]', () => { $$('[data-template]', el).forEach(t => { t.value = t.dataset.default; change(t.dataset.template, ''); }); toast('Template reset'); });
  on(el, 'click', '[data-test]', () => play('success'));
  on(el, 'click', '[data-pass]', () => app.changePassword());
  on(el, 'click', '[data-others]', async () => { try { await api('signOutOthers'); toast('All other sessions are signed out'); } catch (err) { toast(err.message, 'error'); } });
  on(el, 'click', '[data-defaults]', async () => {
    if (!await confirmBox('Reset your settings?', 'Appearance, sound, behavior and the broadcast template go back to the defaults.', 'Reset')) return;
    Object.assign(app.prefs, DEFAULT_PREFS);
    change('tourDone', true);
    settingsPage(host);
    toast('Settings reset');
  });
}
