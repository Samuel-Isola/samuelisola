import { html, setHtml, on } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox } from '../core/ui.js';
import { autosave, bindModel, SAVED_SLOT, textIn, selectIn, toggleIn, keepOpen } from '../core/model.js';
import { newId } from '../../shared/content.js';
import { AUTO_SCHEMA, BUSINESS_TYPES, OG_TYPES, SCHEMA_MAX, readJsonLd, cleanSchema, cleanMeta, metaProblem } from '../../shared/advanced.js';

const EXAMPLE = '{\n  "@type": "Event",\n  "name": "Open day",\n  "startDate": "2027-03-12T10:00",\n  "location": "12 Taiwo Road, Ilorin"\n}';

export default async function schemaPage(page, ctx) {
  const { store } = ctx;
  setHtml(page, html`<div class="sk sk-card"></div>`);
  const [s, m] = await Promise.all([store.doc('schema', { fresh: true }), store.doc('meta', { fresh: true })]);
  if (!ctx.alive) return;
  const schema = cleanSchema(s);
  schema.custom = structuredClone(s.custom || []);
  const meta = { pages: structuredClone(m.pages || {}) };
  const pageKeys = [['all', 'Every page'], ...Object.entries(store.pageDefs).map(([k, d]) => [k, d.label])];
  const state = { at: 'all' };
  ctx.top({ title: 'Schema and meta', actions: SAVED_SLOT });
  const saver = autosave(ctx, async () => {
    await store.saveDoc('schema', { auto: schema.auto, businessType: schema.businessType, priceRange: schema.priceRange, custom: schema.custom.map((c) => ({ id: c.id, page: c.page, json: String(c.json || '').slice(0, SCHEMA_MAX) })) });
    await store.saveDoc('meta', { pages: meta.pages });
  });

  const current = () => {
    const p = (meta.pages[state.at] ||= {});
    p.custom ||= [];
    p.ogType ||= 'website';
    return p;
  };
  const jsonNote = (text) => {
    const r = readJsonLd(text);
    if (r.problem) return html`<p class="err-text">${r.problem}</p>`;
    return r.items.length ? html`<p class="tiny muted hint">${icon('checkCircle', 14)}<span>Reads well. Search engines decide for themselves whether to show extras.</span></p>` : '';
  };
  const tagNote = (name) => (name && metaProblem(name) ? html`<p class="err-text">${metaProblem(name)}</p>` : '');

  const draw = () => {
    const restore = keepOpen(page);
    const p = current();
    setHtml(page, html`
      <div class="stack narrow">
        <div class="notice notice-info">${icon('info', 18)}<span>The standard setup already works. Change these only if you know what you want. Titles, descriptions and share pictures are under <a href="#/seo">Search and sharing</a>.</span></div>
        <section class="card stack"><h2 class="h2">Added automatically</h2>
          ${AUTO_SCHEMA.map((a) => toggleIn(`schema.auto.${a.key}`, a.label, schema.auto[a.key], a.sub))}
          <div class="grid2 grid-1m">${selectIn('schema.businessType', 'Kind of business', schema.businessType, BUSINESS_TYPES.map((t) => [t, t.replace(/([a-z])([A-Z])/g, '$1 $2')]))}
            ${textIn('schema.priceRange', 'Price range (optional)', schema.priceRange, { max: 20, placeholder: '₦₦' })}</div>
        </section>
        <section class="card stack"><h2 class="h2">Your own structured data</h2>
          <p class="small muted">JSON-LD from <a href="https://schema.org/docs/full.html" target="_blank" rel="noopener">schema.org</a>. Only describe what is really on the page.</p>
          ${schema.custom.map((c, i) => html`<div class="q-card">
            <div class="row between">${selectIn(`schema.custom.${i}.page`, 'On', c.page, pageKeys)}<button type="button" class="icon-btn" data-act="drop-block" data-i="${i}" aria-label="Remove block">${icon('trash', 18)}</button></div>
            ${textIn(`schema.custom.${i}.json`, 'JSON-LD', c.json, { area: 9, placeholder: EXAMPLE, max: SCHEMA_MAX })}
            <div data-json="${i}">${jsonNote(c.json)}</div>
          </div>`)}
          <div><button type="button" class="btn btn-sm" data-act="add-block">${icon('plus', 16)} Add a block</button></div>
        </section>
        <section class="card stack"><h2 class="h2">Meta tags</h2>
          <div class="chips" role="group" aria-label="Page">${pageKeys.map(([k, label]) => html`<button type="button" class="chip" data-page="${k}" aria-pressed="${state.at === k}">${label}</button>`)}</div>
          ${state.at === 'all' ? '' : html`
            ${textIn('meta.canonical', 'Main address of this page (canonical)', p.canonical, { max: 500, placeholder: 'https://…', help: 'Leave empty unless the same page lives at two addresses.' })}
            ${selectIn('meta.ogType', 'Kind of page when shared', p.ogType, OG_TYPES)}
            ${toggleIn('meta.noindex', 'Hide this page from search engines', p.noindex === true, 'People with the link can still open it.')}
            ${toggleIn('meta.nofollow', 'Ask search engines not to follow its links', p.nofollow === true)}`}
          <p class="small muted">${state.at === 'all' ? 'Extra tags for every page, like a site verification code.' : 'Extra tags for this page only.'}</p>
          ${p.custom.map((c, i) => html`<div class="q-card">
            <div class="grid2 grid-1m">${textIn(`meta.custom.${i}.name`, 'Name', c.name, { max: 60, placeholder: 'google-site-verification' })}${textIn(`meta.custom.${i}.content`, 'Value', c.content, { max: 300 })}</div>
            <div data-tag="${i}">${tagNote(c.name)}</div>
            <div><button type="button" class="btn btn-sm btn-ghost" data-act="drop-tag" data-i="${i}">Remove tag</button></div>
          </div>`)}
          <div><button type="button" class="btn btn-sm" data-act="add-tag">${icon('plus', 16)} Add a tag</button></div>
        </section>
        <div><button type="button" class="btn btn-ghost" data-act="standard">${icon('undo', 18)} Back to the standard setup</button></div>
      </div>`);
    restore();
  };
  draw();

  const model = { get schema() { return schema; }, get meta() { return current(); } };
  const off = bindModel(page, () => model, (key) => {
    saver.touch();
    let m2;
    if ((m2 = /^schema\.custom\.(\d+)\.json$/.exec(key))) setHtml(page.querySelector(`[data-json="${m2[1]}"]`), jsonNote(schema.custom[m2[1]].json));
    if ((m2 = /^meta\.custom\.(\d+)\.name$/.exec(key))) setHtml(page.querySelector(`[data-tag="${m2[1]}"]`), tagNote(current().custom[m2[1]].name));
  });
  const changed = () => { saver.touch(); draw(); };
  ctx.act({
    'add-block': () => { if (schema.custom.length >= 12) return toast('You have 12 blocks already.', { tone: 'bad' }); schema.custom.push({ id: newId(), page: 'all', json: '' }); changed(); },
    'drop-block': async (b) => {
      const i = Number(b.dataset.i);
      if (schema.custom[i].json && !(await confirmBox({ title: 'Remove this block?', ok: 'Remove', danger: true }))) return;
      schema.custom.splice(i, 1);
      changed();
    },
    'add-tag': () => { if (current().custom.length >= 10) return toast('Ten tags per page is the most.', { tone: 'bad' }); current().custom.push({ name: '', content: '' }); changed(); },
    'drop-tag': (b) => { current().custom.splice(Number(b.dataset.i), 1); changed(); },
    standard: async () => {
      if (!(await confirmBox({ title: 'Back to the standard setup?', body: 'Removes your own structured data and meta tags.', ok: 'Use the standard setup', danger: true }))) return;
      const fresh = cleanSchema({});
      Object.assign(schema, fresh);
      meta.pages = cleanMeta({}).pages;
      changed();
      toast('Standard setup is back. Publish to show it.');
    },
  });
  const offPage = on(page, 'click', '[data-page]', (b) => { state.at = b.dataset.page; draw(); });
  return () => { off(); offPage(); };
}
