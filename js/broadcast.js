// Broadcast text for one vendor, made from the latest Work Summary. Each user can change the template in Settings.
import { app, html, $, $$, on, dialog, toast, day } from './core.js';
import { LEVELS, totals } from './model.js';

export const MESSAGE = 'Cx Activity for {vendor}:\n\n{levels}\n\nNotable Issue:\n- ';
export const LEVEL = '*{level}*\nCompleted:\nPlan: *{total}*\nActual: *{completed}/{total}*\n\nIn Progress:\nPlan: *{total}*\nActual: *{in_progress}/{total}*\n\nNot Started: *{not_started}/{total}*';
export const FIELDS = {
  message: ['{vendor}', '{date}', '{levels}'],
  level: ['{level}', '{name}', '{total}', '{completed}', '{in_progress}', '{not_started}', '{percent}']
};
export const LIMIT = 1500;

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (all, k) => k in values ? values[k] : all);
const items = vendor => app.model.eq.filter(e => e.vendor === vendor && (!app.disc.size || app.disc.has(e.disc)));

/** The message for one vendor and the chosen levels (0 to 2). Plan is the vendor's total at that level. */
export function broadcastText(vendor, levels) {
  const list = items(vendor), d = day(app.model.date).replaceAll('-', ' ');
  const blocks = levels.map(i => {
    const t = totals(i, list);
    return fill(app.prefs.broadcastLevel || LEVEL, {
      level: LEVELS[i], name: app.model.levels[i].name, total: t.total, completed: t.done, in_progress: t.active, not_started: t.idle,
      percent: t.total ? (t.done / t.total * 100).toFixed(1) + '%' : '0.0%'
    });
  });
  return fill(app.prefs.broadcastTemplate || MESSAGE, { vendor, date: d, levels: blocks.join('\n\n') });
}

async function copy(area) {
  try { await navigator.clipboard.writeText(area.value); return; } catch { /* older browsers: copy the selection */ }
  area.select();
  if (!document.execCommand('copy')) throw new Error('Copying is blocked by the browser. Select the text and copy it.');
}

/** Opens the broadcast dialog. vendor: the one to start with. */
export function openBroadcast(vendor) {
  const m = app.model, names = m.vendors.filter(v => items(v).length);
  const start = names.includes(vendor) ? vendor : names[0];
  const body = html`<div class="bc-pick"><label class="field">Vendor<select name="vendor">${names.map(v => html`<option ${v === start ? html`selected` : ''}>${v}</option>`)}</select></label>
    <div class="field"><span>Cx levels</span><div class="bc-levels" role="group" aria-label="Cx levels">${[0, 1, 2].map(i => html`<label class="check"><input type="checkbox" data-bc-level="${i}">${LEVELS[i]}</label>`)}</div></div></div>
    <label class="field">Message<textarea name="text" rows="16" spellcheck="false"></textarea></label>
    <p class="note">Numbers are from the data of ${day(m.date)}${app.disc.size ? ', for ' + [...app.disc].join(', ') : ''}. Write the issues under “Notable Issue”. Changing the vendor or the levels writes the message again. The template is in Settings.</p>`;
  const done = dialog({
    title: 'Create broadcast', kind: 'wide', body, actions: [['Close', ''], ['Copy text', 'copy', 'primary']],
    onSubmit: async () => { await copy($('dialog.wide textarea')); toast('Copied. Paste it in the chat.'); }
  });
  const d = $$('dialog.wide').pop(), select = $('select', d), area = $('textarea', d);
  const write = (fresh) => {
    const list = items(select.value);
    $$('[data-bc-level]', d).forEach(b => {
      const n = totals(+b.dataset.bcLevel, list).total;
      b.disabled = !n;
      if (fresh || !n) b.checked = n > 0;
    });
    area.value = broadcastText(select.value, $$('[data-bc-level]:checked', d).map(b => +b.dataset.bcLevel));
  };
  write(true);
  select.addEventListener('change', () => write(true));
  on(d, 'change', '[data-bc-level]', () => write(false));
  return done;
}
