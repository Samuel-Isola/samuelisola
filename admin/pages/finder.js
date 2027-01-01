import { html, setHtml, on } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, askText, confirmBox } from '../core/ui.js';
import { autosave, SAVED_SLOT } from '../core/model.js';
import { sitePages, pageName, pageUrl } from '../core/site-look.js';
import { newId } from '../../shared/content.js';
import { scanHtml, cleanChanges, segmentKey } from '../../shared/finder.js';

const TAGS = { h1: 'Main heading', h2: 'Heading', h3: 'Heading', h4: 'Heading', p: 'Text', a: 'Link', button: 'Button', li: 'List item', label: 'Form label', option: 'Menu choice', span: 'Text', strong: 'Bold text', em: 'Text', summary: 'Question', figcaption: 'Caption', th: 'Table heading', td: 'Table text', legend: 'Form heading', footer: 'Footer', blockquote: 'Quote' };
const ATTRS = { alt: 'Picture description', placeholder: 'Hint inside a box', title: 'Hover text', 'aria-label': 'Read aloud label' };
export const what = (s) => (s.kind === 'attr' ? ATTRS[s.attr] : TAGS[s.tag] || 'Text');
const same = (a, b) => segmentKey(a) === segmentKey(b) && a.nth === b.nth;

export default async function finder(page, ctx) {
  const { store } = ctx;
  setHtml(page, html`<div class="sk sk-card"></div><div class="sk sk-row"></div>`);
  const [site, saved] = await Promise.all([sitePages(), store.doc('finder', { fresh: true })]);
  if (!ctx.alive) return;
  let changes = cleanChanges(saved.changes);
  const state = { path: site.pages.includes(ctx.query.get('page')) ? ctx.query.get('page') : site.pages[0], q: '', only: false };
  const cache = new Map();
  ctx.top({ title: 'Smart finder', actions: SAVED_SLOT });
  const saver = autosave(ctx, () => store.saveDoc('finder', { changes: cleanChanges(changes) }), 300);

  const segments = async (path) => {
    if (!cache.has(path)) {
      cache.set(path, site.scanned?.[path]
        || fetch(pageUrl(path), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((t) => scanHtml(t)));
    }
    return cache.get(path);
  };

  setHtml(page, html`
    <p class="small muted">Change wording that is fixed in the website's pages. Text that comes from Page text, Site info or your items is edited there, so it is not listed here.</p>
    <div class="row-wrap">
      ${site.pages.length > 1 ? html`<label class="sr-only" for="fp">Page</label><select id="fp" class="input input-auto" data-path>${site.pages.map((p) => html`<option value="${p}" ${p === state.path ? 'selected' : ''}>${pageName(p)}</option>`)}</select>` : ''}
      <label class="sr-only" for="fq">Find text</label><input id="fq" class="input input-auto" type="search" placeholder="Find words on this page" data-q>
      <button type="button" class="chip" data-only aria-pressed="false">Changed only</button>
      <a class="btn btn-sm" href="#/preview" data-try>${icon('eye', 16)} Preview</a>
    </div>
    <div data-list><div class="sk sk-row"></div></div>`);
  const out = page.querySelector('[data-list]');
  let found = [];

  const draw = async () => {
    const all = await segments(state.path);
    if (!ctx.alive) return;
    const mine = changes.filter((c) => c.page === state.path);
    const q = state.q.trim().toLowerCase();
    found = all
      .map((s) => ({ ...s, attr: s.attr || '', change: mine.find((c) => same(c, s)) }))
      .filter((s) => (!state.only || s.change) && (!q || s.text.toLowerCase().includes(q) || s.change?.value.toLowerCase().includes(q)));
    const lost = mine.filter((c) => !all.some((s) => same(c, s)));
    page.querySelector('[data-try]').href = `#/preview?page=${encodeURIComponent(state.path)}`;
    setHtml(out, html`
      ${lost.length ? html`<div class="card card-warn"><p class="small strong">These changes no longer match the page, so they are not being used.</p>${lost.map((c) => html`<div class="row between"><span class="small clip">${c.value}</span><button type="button" class="btn btn-sm" data-act="drop" data-id="${c.id}">Remove</button></div>`)}</div>` : ''}
      ${found.length ? html`<div class="list">${found.slice(0, 200).map((s, i) => html`<button type="button" class="li li-tall" data-act="edit" data-i="${i}">
        <span class="li-main"><span class="tiny muted">${what(s)}${s.change ? html` <span class="pill s-ready">Changed</span>` : ''}</span><span class="li-title">${s.change ? s.change.value : s.text}</span>${s.change ? html`<span class="li-sub">Was: ${s.text}</span>` : ''}</span>${icon('next', 16)}</button>`)}</div>`
        : html`<div class="card empty">${icon('search', 28)}<p>${all.length ? 'Nothing matches that.' : 'No fixed text was found on this page.'}</p></div>`}`);
  };
  await draw();

  ctx.act({
    edit: async (b) => {
      const s = found[Number(b.dataset.i)];
      const next = await askText({ title: what(s), label: 'New wording', value: s.change?.value || s.text, multiline: true, help: `Original: ${s.text.slice(0, 160)}`, ok: 'Use this' });
      if (next === null) return;
      const at = changes.findIndex((c) => c.page === state.path && same(c, s));
      if (next.trim() === s.text) {
        if (at >= 0) changes.splice(at, 1);
      } else if (at >= 0) changes[at].value = next;
      else {
        if (changes.length >= 200) return toast('That is 200 changes. Ask your site maker to move them into the page itself.', { tone: 'bad' });
        changes.push({ id: newId(), page: state.path, kind: s.kind, tag: s.tag, attr: s.attr, text: s.text, nth: s.nth, value: next });
      }
      saver.touch();
      await draw();
    },
    drop: async (b) => {
      if (!(await confirmBox({ title: 'Remove this change?', ok: 'Remove' }))) return;
      changes = changes.filter((c) => c.id !== b.dataset.id);
      saver.touch();
      await draw();
    },
  });
  const offs = [
    on(page, 'change', '[data-path]', (el) => { state.path = el.value; draw(); }),
    on(page, 'input', '[data-q]', (el) => { state.q = el.value; draw(); }),
    on(page, 'click', '[data-only]', (b) => { state.only = !state.only; b.setAttribute('aria-pressed', String(state.only)); draw(); }),
  ];
  return () => offs.forEach((f) => f());
}
