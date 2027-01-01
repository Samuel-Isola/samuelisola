import { html, setHtml } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox, askText, sheet } from '../core/ui.js';
import { ago, dateTime } from '../core/format.js';

const PARTS = [
  ['Everything', 'Page text, design, popups, forms, questions, personas and settings', null],
  ['Colours, fonts and seasons', 'The look of the website', ['theme', 'seasons']],
  ['Popups, forms and questions', '', ['popups', 'forms', 'surveys']],
  ['Personas', 'Wording for each audience', ['personas']],
  ['Page text', '', ['pages']],
  ['Site info and settings', 'Contacts, hours, search and sharing', ['site', 'settings', 'seo']],
  ['Smart finder, schema and meta', 'The advanced changes', ['finder', 'schema', 'meta']],
];
const KIND = { locked: 'Kept for good', auto: 'Saved for you', manual: 'You saved this' };

export default async function restorePage(page, ctx) {
  const { store } = ctx;
  setHtml(page, html`<div class="sk sk-card"></div><div class="sk sk-row"></div>`);
  await store.ensureStartingPoint();
  let [list, start] = await Promise.all([store.versions({ fresh: true }), store.startingPoint()]);
  if (!ctx.alive) return;

  const row = (v) => html`<div class="li li-tall">
    ${icon(v.kind === 'locked' ? 'lock' : v.kind === 'auto' ? 'clock' : 'tag')}
    <span class="li-main"><span class="li-title">${v.label}</span><span class="li-sub" title="${dateTime(v.at)}">${KIND[v.kind] || 'Saved'} · ${dateTime(v.at)} · ${ago(v.at)}${v.byName ? ` · ${v.byName}` : ''}</span></span>
    <button type="button" class="btn btn-sm" data-act="back" data-id="${v.id}">Go back</button>
    ${v.kind === 'manual' ? html`<button type="button" class="icon-btn" data-act="drop" data-id="${v.id}" aria-label="Delete ${v.label}">${icon('trash', 16)}</button>` : ''}
  </div>`;

  const draw = () => {
    const rest = list.filter((v) => v.id !== 'starting-point');
    setHtml(page, html`
      <p class="small muted">Experiment freely. A restore point is saved before every publish, and you can save one yourself before a big change. Your items and photos are not touched: their history is under History.</p>
      ${start ? html`<section class="card card-soft stack">
        <div class="row">${icon('shield', 22)}<div class="grow"><p class="h3">Starting point</p><p class="tiny muted">How the site was set up on ${dateTime(start.at)}. It cannot be changed or deleted.</p></div></div>
        <div><button type="button" class="btn" data-act="back" data-id="starting-point">${icon('undo', 18)} Go back to how it started</button></div>
      </section>` : ''}
      <div class="row between row-wrap"><h2 class="eyebrow">Restore points</h2><button type="button" class="btn btn-primary btn-sm" data-act="save">${icon('plus', 16)} Save one now</button></div>
      ${rest.length ? html`<div class="list">${rest.map(row)}</div>` : html`<div class="card empty">${icon('undo', 28)}<p>No restore points yet. One is saved the next time you publish.</p></div>`}`);
  };
  draw();

  const reload = async () => {
    list = await store.versions({ fresh: true });
    if (ctx.alive) draw();
  };
  const restore = async (v, label, parts) => {
    if (!(await confirmBox({ title: `Go back to "${v.label}"?`, body: `${parts ? label : 'Everything listed'} returns to how it was then. What you have now is saved first, so you can undo this.${(!parts || parts.includes('pages')) && store.plan.features.abtests ? ' A running test is stopped.' : ''}`, ok: 'Go back' }))) return;
    const n = await store.restoreVersion(v, parts);
    toast(n ? 'Done. Publish to show it on the website.' : 'Nothing was different, so nothing changed.');
    await reload();
  };

  ctx.act({
    save: async () => {
      const label = await askText({ title: 'Save a restore point', label: 'Name it', placeholder: 'Before the sale redesign' });
      if (!label) return;
      await store.saveRestorePoint(label);
      toast('Saved.');
      await reload();
    },
    back: (b) => {
      const v = b.dataset.id === 'starting-point' ? start : list.find((x) => x.id === b.dataset.id);
      if (!v) return;
      sheet('What should go back?', PARTS.map(([label, sub, parts]) => ({ label, sub, run: () => restore(v, label, parts).catch((e) => toast(e.message, { tone: 'bad' })) })));
    },
    drop: async (b) => {
      const v = list.find((x) => x.id === b.dataset.id);
      if (!v || !(await confirmBox({ title: `Delete "${v.label}"?`, ok: 'Delete', danger: true }))) return;
      await store.deleteRestorePoint(v.id);
      await reload();
    },
  });
}
