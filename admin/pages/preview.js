import { html, setHtml, on } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { plural } from '../core/format.js';
import { sitePages, pageName, pageUrl } from '../core/site-look.js';
import { prepareContent, contentFiles } from '../../shared/publish-check.js';
import { themeCss, themeFontsHref, cleanTheme, publicSeasons, cleanSeason, SEASONS } from '../../shared/design.js';
import { cleanPopup } from '../../shared/popups.js';
import { cleanForms } from '../../shared/forms.js';
import { cleanPersonas, applyText, mergeSwaps } from '../../shared/personas.js';

const published = () => fetch('/content/advanced.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

function finderForPreview(drafts, live = []) {
  const before = new Map(live.map((c) => [c.id, c]));
  const out = drafts.map((c) => (before.has(c.id) ? { ...c, text: before.get(c.id).value, nth: 0 } : c));
  const kept = new Set(drafts.map((c) => c.id));
  for (const c of live) if (!kept.has(c.id)) out.push({ ...c, text: c.value, value: c.text, nth: 0 });
  return out;
}

async function build(ctx, opts) {
  const { store, kit, access } = ctx;
  const types = store.allowedTypes();
  const entries = {};
  await Promise.all(types.map(async (t) => {
    const rows = await store.entries(t, { fresh: true });
    entries[t] = opts.drafts ? rows.map((e) => ({ ...e, status: 'live' })) : rows;
  }));
  const pageKeys = Object.keys(store.pageDefs);
  const pages = Object.fromEntries(await Promise.all(pageKeys.map(async (k) => [k, (await store.page(k)) || {}])));
  const names = ['theme', 'seasons', 'popups', 'forms', 'schema', 'meta', 'finder', 'cro', 'personas', 'reviews'];
  const docs = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await store.doc(n, { fresh: true }).catch(() => ({}))])));
  const result = prepareContent({ ...docs, plan: store.plan, entries, pages, site: store.site, settings: store.settingsDoc, seo: store.seo, tracking: {}, kit });
  const files = contentFiles(result.content, { cloudName: kit.cloudinary.cloudName, entries: result.live });

  if (opts.popup) {
    const item = (docs.popups.items || []).find((p) => p.id === opts.popup);
    if (item) files.popups = [cleanPopup({ ...item, on: true })];
  }
  if (opts.season && SEASONS[opts.season]) {
    const s = cleanSeason(opts.season, docs.seasons.list?.[opts.season] || {});
    files.seasons = publicSeasons({ list: { [opts.season]: { ...s, mode: 'now' } } });
  }
  if (opts.apply) {
    const app = cleanForms(docs.forms).applications.find((a) => a.id === opts.apply);
    if (app) files.forms = { ...files.forms, applications: [{ ...app, open: true, opens: null, closes: null }] };
  }

  const persona = opts.persona && access.can('personas') ? cleanPersonas(docs.personas).items.find((p) => p.id === opts.persona) : null;
  if (persona) files.pages = applyText(files.pages, persona.text);
  const theme = access.can('design') ? cleanTheme(docs.theme) : { vars: {}, fonts: {} };
  const live = access.can('advanced') ? (await published())?.finder || [] : [];
  return {
    data: {
      files,
      finder: access.can('advanced') ? finderForPreview(mergeSwaps(result.content.advanced.finder, persona?.swaps || []), live) : [],
      themeCss: themeCss(theme),
      fontsHref: themeFontsHref(theme),
      popup: opts.popup || '',
      apply: opts.apply || '',
    },
    errors: result.errors,
    docs,
  };
}

export default async function preview(page, ctx) {
  const { store, access } = ctx;
  const { pages } = await sitePages();
  if (!ctx.alive) return;
  const opts = {
    path: pages.includes(ctx.query.get('page')) ? ctx.query.get('page') : pages[0],
    device: window.innerWidth < 900 ? 'phone' : 'computer',
    drafts: false,
    popup: ctx.query.get('popup') || '',
    season: ctx.query.get('season') || '',
    apply: ctx.query.get('apply') || '',
    persona: ctx.query.get('persona') || '',
  };

  setHtml(page, html`<div class="sk sk-card"></div>`);
  let built = await build(ctx, opts);
  if (!ctx.alive) return;

  const popups = access.can('popups') ? built.docs.popups.items || [] : [];
  const seasons = access.can('seasons') ? Object.entries(SEASONS) : [];
  const personas = access.can('personas') ? cleanPersonas(built.docs.personas).items : [];
  const select = (name, label, value, options) => html`<label class="field field-inline"><span class="tiny muted">${label}</span><select class="input input-sm" data-opt="${name}">${options.map(([v, t]) => html`<option value="${v}" ${v === value ? 'selected' : ''}>${t}</option>`)}</select></label>`;

  setHtml(page, html`
    <div class="preview-bar">
      <div class="seg" role="group" aria-label="Screen size">
        <button type="button" data-device="phone" aria-pressed="${opts.device === 'phone'}">${icon('smartphone', 16)} Phone</button>
        <button type="button" data-device="computer" aria-pressed="${opts.device === 'computer'}">Computer</button>
      </div>
      ${pages.length > 1 ? select('path', 'Page', opts.path, pages.map((p) => [p, pageName(p)])) : ''}
      ${popups.length ? select('popup', 'Try a popup', opts.popup, [['', 'As set up'], ...popups.map((p) => [p.id, p.name || 'Popup'])]) : ''}
      ${personas.length ? select('persona', 'See it as', opts.persona, [['', 'Everyone'], ...personas.map((p) => [p.id, p.name])]) : ''}
      ${seasons.length ? select('season', 'Try a season', opts.season, [['', 'As set up'], ...seasons.map(([k, s]) => [k, s.label])]) : ''}
      <label class="switch switch-sm"><input type="checkbox" role="switch" data-drafts ${opts.drafts ? 'checked' : ''}><span class="switch-ui"></span><span class="switch-text"><span class="small">Show items not live yet</span></span></label>
    </div>
    <div data-problems></div>
    <div class="preview-stage" data-device-now="${opts.device}"><iframe title="Preview of your website" data-frame></iframe></div>
    <div class="row between row-wrap">
      <p class="tiny muted">Nothing here is live. Forms don't send and visits aren't counted.</p>
      <div class="row">
        <button type="button" class="btn btn-sm" data-act="reload">${icon('refresh', 16)} Reload</button>
        ${access.canPublish ? html`<button type="button" class="btn btn-primary btn-sm" data-act="publish">${icon('rocket', 16)} Publish</button>` : ''}
      </div>
    </div>`);

  const frame = page.querySelector('[data-frame]');
  const stage = page.querySelector('.preview-stage');
  const fit = () => {
    const wide = opts.device === 'computer';
    const room = stage.clientWidth;
    const scale = wide && room < 1100 ? room / 1100 : 1;
    frame.style.width = wide ? `${Math.max(room, 1100)}px` : `${Math.min(390, room)}px`;
    frame.style.height = `${Math.round((wide ? 640 : 700) / scale)}px`;
    frame.style.transform = scale < 1 ? `scale(${scale})` : 'none';
    stage.style.height = `${wide ? 640 : 700}px`;
    stage.dataset.deviceNow = opts.device;
  };
  const problems = () => {
    const n = built.errors.length;
    setHtml(page.querySelector('[data-problems]'), n
      ? html`<div class="notice notice-warn">${icon('alert', 18)}<span><strong>${plural(n, 'thing')} to fix before this can publish.</strong> ${built.errors[0].message}</span></div>`
      : '');
  };
  const show = () => {
    window.kitPreviewData = built.data;
    frame.src = `${pageUrl(opts.path)}?kit-preview=1&at=${Date.now()}`;
    problems();
  };
  const rebuild = async () => {
    built = await build(ctx, opts);
    if (ctx.alive) show();
  };
  fit();
  show();

  const observer = new ResizeObserver(fit);
  observer.observe(stage);
  ctx.act({ reload: rebuild });
  const offs = [
    on(page, 'click', '[data-device]', (b) => {
      opts.device = b.dataset.device;
      page.querySelectorAll('[data-device]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.device === opts.device)));
      fit();
    }),
    on(page, 'change', '[data-opt]', (el) => { opts[el.dataset.opt] = el.value; rebuild(); }),
    on(page, 'change', '[data-drafts]', (el) => { opts.drafts = el.checked; rebuild(); }),
  ];
  return () => {
    offs.forEach((f) => f());
    observer.disconnect();
    delete window.kitPreviewData;
  };
}
