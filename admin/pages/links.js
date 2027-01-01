import { html, setHtml, raw, download } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox, askText, copyText } from '../core/ui.js';
import { autosave, bindModel, SAVED_SLOT, textIn, selectIn } from '../core/model.js';
import { num, money, dayKey } from '../core/format.js';
import { sitePages, pageName, pageUrl } from '../core/site-look.js';
import { salesCard, SALES_DAYS } from '../core/sales.js';
import { newId } from '../../shared/content.js';
import { sumPath } from '../../shared/cro.js';
import { cleanPersonas } from '../../shared/personas.js';
import { qrMatrix, qrSvg } from '../../shared/qr.js';
import { LINK_LIMIT, CHANNELS, channelLabel, cleanLink, cleanLinks, freeCode, linkUrl, salesSummary, wasSold } from '../../shared/links.js';

const DAY = 86400000;
const QUIET = 4;

function qrPng(url) {
  const grid = qrMatrix(url);
  const side = grid.length + QUIET * 2;
  const scale = Math.max(8, Math.floor(1200 / side));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side * scale;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#000';
  grid.forEach((row, y) => row.forEach((on, x) => { if (on) pen.fillRect((x + QUIET) * scale, (y + QUIET) * scale, scale, scale); }));
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('The picture could not be made.'))), 'image/png'));
}

export default async function links(page, ctx) {
  const { store, access } = ctx;
  setHtml(page, html`<div class="sk sk-card"></div>`);
  const since = Date.now() - SALES_DAYS * DAY;
  const [doc, rows, messages, personaDoc, site] = await Promise.all([
    store.doc('links', { fresh: true }),
    access.can('insights') ? store.insights(dayKey(since, store.settings.timezone)).catch(() => []) : [],
    access.can('inbox') ? store.inboxSince(since).catch(() => []) : [],
    access.can('personas') ? store.doc('personas', { fresh: true }).catch(() => ({})) : {},
    sitePages(),
  ]);
  if (!ctx.alive) return;
  const items = cleanLinks(doc).items;
  const env = {
    items,
    messages,
    personas: cleanPersonas(personaDoc).items,
    site,
    base: String(store.settings.url || location.origin).replace(/\/*$/, '/'),
    write: () => store.saveDoc('links', { items }),
    stats: (link) => {
      const mine = messages.filter((m) => m.via === link.code);
      const sold = mine.filter(wasSold);
      return { seen: sumPath(rows, ['ln', link.code, 'see']), won: sumPath(rows, ['ln', link.code, 'win']), sold: sold.length, amount: sold.reduce((n, m) => n + m.sale, 0) };
    },
  };
  const id = ctx.params[0];
  if (!id) return list(page, ctx, env);
  if (!items.some((l) => l.id === id)) {
    setHtml(page, html`<div class="card empty"><p class="h2">That link is gone</p><a class="btn" href="#/links">All links</a></div>`);
    return;
  }
  return editor(page, ctx, env, id);
}

function list(page, ctx, { items, messages, write, stats }) {
  ctx.top({ title: 'Links and QR codes' });
  setHtml(page, html`
    <p class="small muted">Make a link or a QR code for each place you share your website, such as a flyer, your bio or a WhatsApp status. Each one is counted on its own.</p>
    ${items.length < LINK_LIMIT ? html`<button type="button" class="btn btn-primary btn-block" data-act="add">${icon('plus', 18)} New link</button>` : ''}
    ${items.length ? html`<div class="list">${items.map((l) => {
      const s = stats(l);
      return html`<a class="li li-tall li-link" href="#/links/${l.id}"><span class="li-main"><span class="li-title">${l.name}</span><span class="li-sub">${channelLabel(l.channel)} · ${num(s.seen)} came, ${num(s.won)} got in touch${s.sold ? `, ${num(s.sold)} bought` : ''}</span></span>${icon('next', 16)}</a>`;
    })}</div>` : ''}
    ${ctx.access.can('inbox') ? salesCard(salesSummary(messages, items)) : ''}`);

  ctx.act({
    add: async () => {
      const name = await askText({ title: 'New link', label: 'Where will you share it?', placeholder: 'Flyer at the gate', ok: 'Create' });
      if (!name) return;
      const made = cleanLink({ id: newId(), name, code: freeCode(name, items), path: '/', channel: 'other' });
      items.push(made);
      try {
        await write();
        ctx.nav(`#/links/${made.id}`);
      } catch (e) {
        items.pop();
        toast(e.message, { tone: 'bad' });
      }
    },
  });
}

function editor(page, ctx, env, id) {
  const { items, personas, site, base, write, stats } = env;
  const link = () => items.find((l) => l.id === id);
  const draft = { ...link() };
  const saver = autosave(ctx, write);
  ctx.top({ title: link().name, back: '#/links', actions: SAVED_SLOT });

  const places = site.pages.filter((p) => !/(^|\/)404\.html$/.test(p)).map((p) => [pageUrl(p).replace(/\.html$/, ''), pageName(p)]);
  if (!places.some(([path]) => path === draft.path)) places.push([draft.path, draft.path]);
  const persona = () => personas.find((p) => p.id === link().persona);
  const url = () => linkUrl(base, link(), persona()?.key || '');
  const s = stats(link());

  setHtml(page, html`
    <section class="card stack">
      ${textIn('name', 'Name (only you see this)', draft.name, { max: 60 })}
      ${selectIn('channel', 'Where you will share it', draft.channel, CHANNELS)}
      ${places.length > 1 ? selectIn('path', 'Page it opens', draft.path, places) : ''}
      ${personas.length ? selectIn('persona', 'Show them the wording for', draft.persona, [['', 'Everyone (your normal site)'], ...personas.map((p) => [p.id, p.name])]) : ''}
    </section>
    <section class="card stack" data-share></section>
    <section class="card stack">
      <h2 class="h2">Last ${SALES_DAYS} days</h2>
      <div class="kpis">
        <div class="kpi"><span class="tiny muted">Came</span><span class="kpi-n">${num(s.seen)}</span></div>
        <div class="kpi"><span class="tiny muted">Got in touch</span><span class="kpi-n">${num(s.won)}</span></div>
        <div class="kpi"><span class="tiny muted">Bought</span><span class="kpi-n">${num(s.sold)}</span>${s.amount ? html`<span class="tiny muted">${money(s.amount)}</span>` : ''}</div>
      </div>
      <p class="tiny muted">"Got in touch" includes WhatsApp and call taps. "Bought" counts the messages you marked in the Inbox.</p>
    </section>
    <button type="button" class="btn btn-danger" data-act="remove">${icon('trash', 16)} Delete</button>`);

  const drawShare = () => {
    const address = url();
    const chosen = persona();
    setHtml(page.querySelector('[data-share]'), html`
      <h2 class="h2">Share it</h2>
      <input class="input" readonly value="${address}" aria-label="Link address" data-link>
      <button type="button" class="btn" data-act="copy">${icon('copy', 16)} Copy link</button>
      ${chosen && !chosen.on ? html`<p class="notice notice-info small">${chosen.name} is switched off, so this link shows your normal site. Switch it on in Personas and publish.</p>` : ''}
      <div class="qr-box" role="img" aria-label="QR code for this link">${raw(qrSvg(address, { pixels: 220 }))}</div>
      <div class="row-wrap">
        <button type="button" class="btn btn-sm" data-act="png">${icon('download', 16)} Picture (PNG)</button>
        <button type="button" class="btn btn-sm btn-ghost" data-act="svg">For a printer (SVG)</button>
      </div>
      <p class="tiny muted">Print it at least 3 cm wide, keep the white edge, and scan it once with your phone before you print many.</p>`);
  };
  drawShare();

  const offModel = bindModel(page, () => draft, () => {
    if (!draft.name.trim()) return;
    items[items.findIndex((l) => l.id === id)] = cleanLink({ ...draft, id, code: link().code });
    saver.touch();
    drawShare();
  });

  ctx.act({
    copy: async () => {
      if (await copyText(url())) toast('Link copied.');
      else page.querySelector('[data-link]').select();
    },
    png: async () => {
      try { download(`${link().code}-qr.png`, await qrPng(url())); }
      catch (e) { toast(e.message, { tone: 'bad' }); }
    },
    svg: () => download(`${link().code}-qr.svg`, qrSvg(url()), 'image/svg+xml'),
    remove: async () => {
      if (!(await confirmBox({ title: 'Delete this link?', body: 'The address still opens your website, but visits through it stop being counted. Anything already printed keeps working.', ok: 'Delete', danger: true }))) return;
      const at = items.findIndex((l) => l.id === id);
      if (at < 0) return;
      const [gone] = items.splice(at, 1);
      try {
        await write();
        ctx.nav('#/links');
      } catch (e) {
        items.splice(at, 0, gone);
        toast(e.message, { tone: 'bad' });
      }
    },
  });
  return offModel;
}
