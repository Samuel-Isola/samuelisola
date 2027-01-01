import { html, setHtml, on, pct } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox, askText } from '../core/ui.js';
import { autosave, bindModel, SAVED_SLOT, textIn, toggleIn } from '../core/model.js';
import { num, dayKey, plural } from '../core/format.js';
import { sitePages, pageName, pageUrl } from '../core/site-look.js';
import { newId, sectionFields } from '../../shared/content.js';
import { sumPath } from '../../shared/cro.js';
import { pageKeyFor } from '../../shared/experiments.js';
import { scanHtml, cleanChanges, segmentKey } from '../../shared/finder.js';
import { PERSONA_LIMITS, PERSONA_TEXT_TYPES, cleanPersona, cleanPersonas, personaProblems, freeKey, textId, sameSegment, changeCount } from '../../shared/personas.js';
import { LINK_LIMIT, cleanLink, cleanLinks, freeCode } from '../../shared/links.js';
import { what } from './finder.js';

const DAY = 86400000;
const RANGE = 90;
const FEW = 30;
const SHOWN = 40;

export default async function personas(page, ctx) {
  const { store } = ctx;
  setHtml(page, html`<div class="sk sk-card"></div>`);
  const tz = store.settings.timezone;
  const [doc, rows] = await Promise.all([
    store.doc('personas', { fresh: true }),
    ctx.access.can('insights') ? store.insights(dayKey(Date.now() - RANGE * DAY, tz)).catch(() => []) : [],
  ]);
  if (!ctx.alive) return;
  const items = cleanPersonas(doc).items;
  const write = () => store.saveDoc('personas', { items });
  const counts = (id) => ({ seen: sumPath(rows, ['ps', id, 'see']), won: sumPath(rows, ['ps', id, 'win']) });
  const id = ctx.params[0];
  if (!id) return list(page, ctx, { items, write, counts });
  if (!items.some((p) => p.id === id)) {
    setHtml(page, html`<div class="card empty"><p class="h2">That persona is gone</p><a class="btn" href="#/personas">All personas</a></div>`);
    return;
  }
  return editor(page, ctx, { items, id, write, counts });
}

function list(page, ctx, { items, write, counts }) {
  ctx.top({ title: 'Personas' });
  const draw = () => setHtml(page, html`
    <p class="small muted">Show each audience its own wording, such as students or bulk buyers. Each persona has its own link. Everyone else sees your normal site.</p>
    ${items.length < PERSONA_LIMITS.items ? html`<button type="button" class="btn btn-primary btn-block" data-act="add">${icon('plus', 18)} New persona</button>` : ''}
    ${items.length ? html`<div class="list">${items.map((p) => {
      const c = counts(p.id);
      return html`<div class="li li-tall">
        <a class="li-link" href="#/personas/${p.id}"><span class="li-main"><span class="li-title">${p.name}</span><span class="li-sub">${plural(changeCount(p), 'change')}${c.seen ? ` · ${num(c.seen)} came, ${num(c.won)} got in touch` : ''}</span></span></a>
        <label class="switch switch-sm" title="On or off"><input type="checkbox" role="switch" data-on="${p.id}" ${p.on ? 'checked' : ''} aria-label="${p.name} on"><span class="switch-ui"></span></label>
      </div>`;
    })}</div>` : ''}`);

  const off = on(page, 'change', '[data-on]', async (input) => {
    const at = items.findIndex((p) => p.id === input.dataset.on);
    const before = items[at];
    const next = { ...before, on: input.checked };
    const problem = next.on ? personaProblems({ items: [next] })[0] : '';
    if (problem) { input.checked = false; return toast(problem, { tone: 'bad' }); }
    items[at] = next;
    try {
      await write();
      toast(next.on ? 'Switched on. Publish to use it.' : 'Switched off. Publish to remove it.');
    } catch (e) {
      items[at] = before;
      input.checked = before.on;
      toast(e.message, { tone: 'bad' });
    }
  });

  ctx.act({
    add: async () => {
      const name = await askText({ title: 'New persona', label: 'Who is it for?', placeholder: 'Students', ok: 'Create' });
      if (!name) return;
      const made = cleanPersona({ id: newId(), name, key: freeKey(name, items), on: false });
      items.push(made);
      await write();
      ctx.nav(`#/personas/${made.id}`);
    },
  });

  draw();
  return off;
}

async function editor(page, ctx, { items, id, write, counts }) {
  const { store } = ctx;
  const persona = () => items.find((p) => p.id === id);
  const draft = { name: persona().name, on: persona().on };
  const saver = autosave(ctx, write);
  const [site, finderDoc] = await Promise.all([sitePages(), store.doc('finder', { fresh: true }).catch(() => ({}))]);
  const keys = Object.keys(store.pageDefs);
  const values = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, (await store.page(k).catch(() => null)) || {}])));
  if (!ctx.alive) return;
  const everyone = cleanChanges(finderDoc?.changes);
  const loose = keys.filter((k) => !site.pages.some((p) => pageKeyFor(p) === k));
  const places = [...site.pages.map((p) => [p, pageName(p)]), ...loose.map((k) => [`text:${k}`, store.pageDefs[k].label])];
  const state = { place: places[0][0], q: '' };
  const cache = new Map();
  const segments = (path) => {
    if (!cache.has(path)) cache.set(path, Promise.resolve(site.scanned?.[path] || fetch(pageUrl(path), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then(scanHtml)).catch(() => []));
    return cache.get(path);
  };
  const base = String(store.settings.url || location.origin).replace(/\/*$/, '/');
  const link = `${base}?for=${persona().key}`;
  ctx.top({ title: persona().name, back: '#/personas', actions: SAVED_SLOT });

  const textFields = (key) => (store.pageDefs[key] ? [...sectionFields(store.pageDefs[key])].filter(({ field }) => PERSONA_TEXT_TYPES.includes(field.type)) : [])
    .map(({ sKey, fKey, section, field }) => ({ type: 'text', page: key, section: sKey, field: fKey, def: field, label: `${section.label}: ${field.label}`, current: String(values[key]?.[sKey]?.[fKey] || '') }));

  const itemsFor = async (place) => {
    const path = place.startsWith('text:') ? '' : place;
    const words = textFields(path ? pageKeyFor(path) : place.slice(5));
    const fixed = path ? (await segments(path)).map((s) => {
      const c = { page: path, kind: s.kind, tag: s.tag, attr: s.attr || '', text: s.text, nth: s.nth };
      return { type: 'fixed', ...c, label: what(s), current: everyone.find((x) => sameSegment(x, c))?.value || s.text };
    }) : [];
    return [...words, ...fixed];
  };

  const mineFor = (item) => (item.type === 'text' ? persona().text.find((t) => textId(t) === textId(item)) : persona().swaps.find((s) => sameSegment(s, item)));

  const changes = () => [
    ...persona().text.map((t) => {
      const item = textFields(t.page).find((x) => textId(x) === textId(t));
      return { key: `t:${textId(t)}`, where: item ? item.label : 'No longer on the site', value: t.value, was: item?.current || '' };
    }),
    ...persona().swaps.map((s) => ({ key: `s:${s.id}`, where: `${pageName(s.page)}: ${what(s)}`, value: s.value, was: s.text })),
  ];

  let shown = [];

  const drawStats = () => {
    const c = counts(id);
    return c.seen ? html`
      <div class="kpis"><div class="kpi"><span class="tiny muted">Came through the link</span><span class="kpi-n">${num(c.seen)}</span></div><div class="kpi"><span class="tiny muted">Got in touch</span><span class="kpi-n">${num(c.won)}</span><span class="tiny muted">${pct(c.won, c.seen)}% of them</span></div></div>
      <p class="tiny muted">Last ${RANGE} days, each visitor once.${c.seen < FEW ? ` Too few to judge yet: wait for at least ${FEW}.` : ''} Different audiences behave differently, so this is not a test against your normal site.</p>` : '';
  };

  setHtml(page, html`
    <section class="card stack">
      ${textIn('name', 'Name (only you see this)', draft.name, { max: 40 })}
      ${toggleIn('on', 'Use it on the website', draft.on, 'Takes effect when you publish.')}
    </section>
    ${drawStats()}
    <section class="card stack"><h2 class="h2">Their link</h2>
      <input class="input" readonly value="${link}" aria-label="Persona link" data-link>
      <button type="button" class="btn" data-act="copy">${icon('copy', 16)} Copy link</button>
      ${ctx.access.can('links') ? html`<button type="button" class="btn" data-act="counted">${icon('qr', 16)} Counted link and QR code</button>` : ''}
      <p class="tiny muted">Share it only with this audience. Their phone keeps the persona for 30 days. Adding ?for=all to your address brings back the normal site.</p>
    </section>
    <section class="card stack"><h2 class="h2">What they see differently</h2><div data-changes></div></section>
    <section class="card stack"><h2 class="h2">Change something</h2>
      ${places.length > 1 ? html`<label class="sr-only" for="pp">Page</label><select id="pp" class="input" data-place>${places.map(([v, label]) => html`<option value="${v}">${label}</option>`)}</select>` : ''}
      <label class="sr-only" for="pq">Find words</label><input id="pq" class="input" type="search" placeholder="Find words on this page" data-q>
      <div data-found><div class="sk sk-row"></div></div>
    </section>
    <button type="button" class="btn" data-act="see">${icon('eye', 16)} See it as this persona</button>
    <button type="button" class="btn btn-danger" data-act="remove">${icon('trash', 16)} Delete</button>`);

  const drawChanges = () => {
    const all = changes();
    setHtml(page.querySelector('[data-changes]'), all.length
      ? html`<div class="list">${all.map((c) => html`<button type="button" class="li li-tall" data-act="change" data-key="${c.key}"><span class="li-main"><span class="tiny muted">${c.where}</span><span class="li-title">${c.value}</span>${c.was ? html`<span class="li-sub">Everyone else: ${c.was}</span>` : ''}</span>${icon('next', 16)}</button>`)}</div>`
      : html`<p class="small muted">Nothing yet. Pick some wording below, starting with the main headline.</p>`);
  };

  const drawFound = async () => {
    const place = state.place;
    const all = await itemsFor(place);
    if (!ctx.alive || place !== state.place) return;
    const q = state.q.trim().toLowerCase();
    const hits = all.filter((s) => !q || s.current.toLowerCase().includes(q) || s.label.toLowerCase().includes(q) || mineFor(s)?.value.toLowerCase().includes(q));
    shown = hits.slice(0, SHOWN);
    setHtml(page.querySelector('[data-found]'), shown.length
      ? html`<div class="list">${shown.map((s, i) => html`<button type="button" class="li li-tall" data-act="pick" data-i="${i}"><span class="li-main"><span class="tiny muted">${s.label}${mineFor(s) ? html` <span class="pill s-ready">Changed</span>` : ''}</span><span class="li-title">${mineFor(s)?.value || s.current || 'Empty'}</span></span>${icon('next', 16)}</button>`)}</div>${hits.length > SHOWN ? html`<p class="tiny muted">Showing ${SHOWN} of ${num(hits.length)}. Search to find the rest.</p>` : ''}`
      : html`<p class="small muted">${all.length ? 'Nothing matches that.' : 'No wording found on this page.'}</p>`);
  };

  const save = async (next) => {
    items[items.findIndex((p) => p.id === id)] = cleanPersona(next);
    saver.touch();
    drawChanges();
    await drawFound();
  };

  const edit = async (item) => {
    const mine = mineFor(item);
    const next = await askText({
      title: item.label,
      label: 'What this persona sees',
      value: mine?.value ?? item.current,
      multiline: item.type === 'fixed' || item.def.type === 'textarea',
      required: false,
      ok: 'Use this',
      help: `${item.current ? `Everyone else: ${item.current.slice(0, 160)}. ` : ''}Leave it the same, or empty, to remove the change.`,
    });
    if (next === null) return;
    if (item.def?.max && next.length > item.def.max) return toast(`Keep this to ${item.def.max} characters. It is ${next.length}.`, { tone: 'bad' });
    const gone = !next || next === item.current;
    const p = persona();
    const field = item.type === 'text' ? 'text' : 'swaps';
    const list = [...p[field]];
    const at = list.indexOf(mine);
    if (gone) {
      if (at < 0) return;
      list.splice(at, 1);
    } else if (at >= 0) list[at] = { ...list[at], value: next };
    else {
      if (list.length >= PERSONA_LIMITS.changes) return toast(`That is ${PERSONA_LIMITS.changes} changes, the most one persona can hold.`, { tone: 'bad' });
      list.push(item.type === 'text'
        ? { page: item.page, section: item.section, field: item.field, value: next }
        : { id: newId(), page: item.page, kind: item.kind, tag: item.tag, attr: item.attr, text: item.text, nth: item.nth, value: next });
    }
    await save({ ...p, [field]: list });
  };

  const changedItem = (key) => {
    if (key.startsWith('t:')) {
      const t = persona().text.find((x) => textId(x) === key.slice(2));
      return textFields(t.page).find((x) => textId(x) === key.slice(2)) || { type: 'text', ...t, def: { type: 'textarea' }, label: 'No longer on the site', current: '' };
    }
    const s = persona().swaps.find((x) => x.id === key.slice(2));
    return { type: 'fixed', ...s, attr: s.attr || '', label: `${pageName(s.page)}: ${what(s)}`, current: everyone.find((x) => segmentKey(x) === segmentKey(s) && x.page === s.page && x.nth === s.nth)?.value || s.text };
  };

  ctx.act({
    counted: async () => {
      try {
        const links = cleanLinks(await store.doc('links', { fresh: true })).items;
        let mine = links.find((l) => l.persona === id);
        if (!mine) {
          if (links.length >= LINK_LIMIT) return toast(`That is ${LINK_LIMIT} links, the most there can be. Delete one first.`, { tone: 'bad' });
          const name = `${persona().name} link`;
          mine = cleanLink({ id: newId(), name, code: freeCode(persona().name, links), path: '/', persona: id });
          await store.saveDoc('links', { items: [...links, mine] });
        }
        ctx.nav(`#/links/${mine.id}`);
      } catch (e) { toast(e.message, { tone: 'bad' }); }
    },
    pick: (b) => edit(shown[Number(b.dataset.i)]),
    change: (b) => edit(changedItem(b.dataset.key)),
    copy: async () => {
      try {
        await navigator.clipboard.writeText(link);
        toast('Link copied.');
      } catch {
        page.querySelector('[data-link]').select();
        toast('Press and hold the link to copy it.');
      }
    },
    see: async () => {
      await saver.flush();
      const p = persona();
      const first = p.swaps[0]?.page || site.pages.find((x) => pageKeyFor(x) === p.text[0]?.page);
      ctx.nav(`#/preview?persona=${id}${first ? `&page=${encodeURIComponent(first)}` : ''}`);
    },
    remove: async () => {
      if (!(await confirmBox({ title: 'Delete this persona?', body: 'Its link will show the normal site after you publish.', ok: 'Delete', danger: true }))) return;
      const at = items.findIndex((p) => p.id === id);
      if (at < 0) return;
      items.splice(at, 1);
      saver.touch();
      await saver.flush();
      ctx.nav('#/personas');
    },
  });

  const offModel = bindModel(page, () => draft, () => {
    const next = { ...persona(), name: draft.name || persona().name, on: draft.on };
    items[items.findIndex((p) => p.id === id)] = cleanPersona(next);
    saver.touch();
    if (draft.on) {
      const problem = personaProblems({ items: [persona()] })[0];
      if (problem) toast(problem, { tone: 'bad' });
    }
  });
  const offs = [
    offModel,
    on(page, 'change', '[data-place]', (el) => { state.place = el.value; drawFound(); }),
    on(page, 'input', '[data-q]', (el) => { state.q = el.value; drawFound(); }),
  ];
  drawChanges();
  drawFound();
  return () => offs.forEach((off) => off());
}
