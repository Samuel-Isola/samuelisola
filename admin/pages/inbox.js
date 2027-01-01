import { html, setHtml, on, download } from '../core/dom.js';
import { objectsToCsv, safeCell } from '../../shared/csv.js';
import { icon } from '../core/icons.js';
import { toast, copyText, askText } from '../core/ui.js';
import { makerLink, replyLinks } from '../core/contact-ui.js';
import { ago, dateTime, dayKey, money, moneySymbol } from '../core/format.js';
import { salesCard, SALES_DAYS } from '../core/sales.js';
import { cleanLinks, cleanFrom, salesSummary, wasSold, readAmount, SOURCE_LABEL } from '../../shared/links.js';
import { cleanPersonas } from '../../shared/personas.js';
import { stars } from '../../shared/reviews.js';
import { channelsFor, contactHref, CHANNEL_ICON } from '../../shared/contact.js';
import { FEATURES, TIER_LABEL, tierFor } from '../../shared/plans.js';
import { CRMS } from '../../shared/connections.js';
import { STAGES } from '../../shared/forms.js';

const TYPE_LABEL = { order: 'Order', bulk: 'Bulk order', enquiry: 'Enquiry', signup: 'Sign-up', application: 'Application', popup: 'Popup sign-up', review: 'Review' };
const WITH_ANSWERS = ['signup', 'application'];
const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.value, s.label]));
const PREFERS = { whatsapp: 'WhatsApp', call: 'a phone call', sms: 'a text message', email: 'email' };
const FILTERS = [['new', 'New'], ['replied', 'Replied'], ['done', 'Done'], ['bought', 'Bought'], ['all', 'All']];
const inFilter = (m, k) => k === 'all' || (k === 'bought' ? wasSold(m) : (m.status || 'new') === k);

export default async function inbox(page, ctx) {
  const { store, access, kit } = ctx;

  if (!access.can('inbox')) {
    const url = store.site.forms?.formsUrl;
    const tier = TIER_LABEL[tierFor('inbox')];
    setHtml(page, html`
      <section class="card stack">
        <h2 class="h2">Your form messages</h2>
        <p class="small">On your plan, orders and enquiries from the site go to your form tool.</p>
        ${url ? html`<a class="btn btn-primary" href="${url}" target="_blank" rel="noopener">${icon('external', 18)} Open form responses</a>`
          : html`<p class="small muted">${access.isOwner ? html`Add your form responses link in <a href="#/site">Site info</a> to open it from here.` : 'The owner can add the form responses link in Site info.'}</p>`}
      </section>
      <section class="card card-soft stack">
        <div class="row"><span class="tag t-growth">${icon('lock', 11)} ${tier}</span></div>
        <h2 class="h2">Get messages here instead</h2>
        <p class="small">${FEATURES.inbox.adds} Each message shows the item and size at the top, so you can answer in seconds.</p>
        ${access.isOwner ? makerLink(store, { text: access.upgradeText('inbox'), subject: `Moving to ${tier}`, label: `Ask about ${tier}` }) : ''}
      </section>`);
    return;
  }

  const [list, linkDoc, personaDoc] = await Promise.all([
    store.inbox({ fresh: true }),
    access.can('links') ? store.doc('links').catch(() => ({})) : {},
    access.can('personas') ? store.doc('personas').catch(() => ({})) : {},
  ]);
  if (!ctx.alive) return;
  const links = cleanLinks(linkDoc).items;
  const linkName = new Map(links.map((l) => [l.code, l.name]));
  const personaName = new Map(cleanPersonas(personaDoc).items.map((p) => [p.id, p.name]));
  let older = null;
  const reviewAsk = (m) => {
    if (!access.can('reviews') || m.type === 'review' || !(wasSold(m) || m.status === 'done')) return '';
    const channel = channelsFor(m).find((c) => c !== 'call');
    if (!channel) return '';
    const url = `${String(store.settings.url || location.origin).replace(/\/*$/, '/')}review/${m.item ? `?item=${encodeURIComponent(m.item)}` : ''}`;
    const who = String(m.name || '').split(' ')[0];
    const text = `Hi${who ? ` ${who}` : ''}, thank you for choosing ${store.settings.name || 'us'}. Would you leave a short review? It takes a minute: ${url}`;
    return html`<a class="btn btn-sm" href="${contactHref(channel, m, { text, subject: 'How was it?' })}" target="_blank" rel="noopener">${icon(CHANNEL_ICON[channel], 16)} Ask for a review</a>`;
  };
  const cameFrom = (m) => {
    const from = cleanFrom(m);
    return [
      linkName.has(from.via) ? `the link "${linkName.get(from.via)}"` : SOURCE_LABEL[from.src],
      personaName.has(from.persona) && `${personaName.get(from.persona)} persona`,
    ].filter(Boolean).join(' · ');
  };
  const state = { filter: ctx.query.get('f') || (list.some((m) => m.status === 'new') ? 'new' : 'all'), event: ctx.query.get('signup') || '' };

  const head = (m) => m.type === 'review' ? stars(Math.max(1, Math.min(5, Math.round(m.rating) || 1))) : WITH_ANSWERS.includes(m.type) ? m.item || TYPE_LABEL[m.type] : [m.item, m.size && `Size ${m.size}`, m.qty > 1 && `${m.qty} pieces`].filter(Boolean).join(' · ') || TYPE_LABEL[m.type] || 'Message';
  const first = (name) => String(name || '').split(/\s+/)[0] || 'there';
  const replyText = (m) => {
    const biz = store.settings.name;
    if (m.type === 'signup') return `Hi, about your sign-up for ${m.item} with ${biz}.\n\n`;
    if (m.type === 'application') return `Hi ${first(m.name)}, thanks for your application (${m.item}) to ${biz}.\n\n`;
    if (m.type === 'popup') return `Hi ${first(m.name === 'Popup sign-up' ? '' : m.name)}, thanks for signing up with ${biz}.\n\n`;
    if (m.item) return `Hi ${first(m.name)}, thanks for your ${m.type === 'bulk' ? 'bulk order enquiry' : 'order'} at ${biz}: ${head(m)}.${m.message ? `\n\n> ${m.message}` : ''}\n\n`;
    return `Hi ${first(m.name)}, thanks for your message to ${biz}.${m.message ? `\n\n> ${m.message}` : ''}\n\n`;
  };

  const crmLine = (m) => {
    if (!m.crm) return '';
    const label = CRMS[m.crmKind]?.label || 'your CRM';
    if (m.crm === 'sent') return html`<p class="tiny muted row">${icon('checkCircle', 14)}<span>Sent to ${label}</span></p>`;
    const again = access.can('crm') ? html`<button type="button" class="btn btn-sm" data-act="crm-again" data-id="${m.id}">Send again</button>` : '';
    return html`<div class="row-wrap">${icon('alert', 14)}<span class="tiny">Not sent to ${label}. ${m.crmNote || ''}</span>${m.crm === 'failed' ? again : ''}</div>`;
  };

  const events = () => {
    const out = new Map();
    for (const m of list) if (WITH_ANSWERS.includes(m.type)) out.set(m.itemId, { name: m.item, n: (out.get(m.itemId)?.n || 0) + 1 });
    return [...out];
  };
  const answerText = (m) => (m.answers || []).map((a) => `${a.label}: ${a.value.includes('\n') ? `\n${a.value}` : a.value}`).join('\n');

  const exportSignups = async () => {
    const all = await store.signups(state.event === '*' ? '' : state.event);
    if (!all.length) return toast('Nothing to download yet.');
    const labels = [...new Set(all.flatMap((m) => (m.answers || []).map((a) => safeCell(a.label))))];
    const keys = ['Received', 'Status', 'Stage', 'For', ...labels, 'Notes'];
    const rows = all.map((m) => ({
      Received: dateTime(m.createdAt),
      Status: m.status || 'new',
      Stage: m.type === 'application' ? STAGE_LABEL[m.stage || 'new'] : '',
      Notes: safeCell(m.notes || ''),
      For: safeCell(m.item),
      ...Object.fromEntries((m.answers || []).map((a) => [safeCell(a.label), safeCell(a.value)])),
    }));
    const name = state.event === '*' ? 'sign-ups' : String(all[0].item || 'sign-ups').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sign-ups';
    download(`${name}-${dayKey(Date.now())}.csv`, `\ufeff${objectsToCsv(rows, keys)}`, 'text/csv');
    toast(`${all.length} ${all.length === 1 ? 'row' : 'rows'} downloaded.`);
  };

  const draw = () => {
    const found = events();
    if (state.event && state.event !== '*' && !found.some(([id]) => id === state.event)) state.event = '';
    const pool = !state.event ? list : list.filter((m) => WITH_ANSWERS.includes(m.type) && (state.event === '*' || m.itemId === state.event));
    const counts = Object.fromEntries(FILTERS.map(([k]) => [k, pool.filter((m) => inFilter(m, k)).length]));
    const rows = pool.filter((m) => inFilter(m, state.filter));
    setHtml(page, html`
      ${found.length ? html`<div class="row-wrap">
        <label class="sr-only" for="signup-pick">Show</label>
        <select id="signup-pick" class="input input-auto" data-event>
          <option value="" ${state.event === '' ? 'selected' : ''}>All messages</option>
          <option value="*" ${state.event === '*' ? 'selected' : ''}>All sign-ups and applications</option>
          ${found.map(([id, e]) => html`<option value="${id}" ${state.event === id ? 'selected' : ''}>${e.name} (${e.n})</option>`)}
        </select>
        ${state.event ? html`<button type="button" class="btn" data-act="signups-csv">${icon('download', 16)} Download CSV</button>` : ''}
      </div>` : ''}
      <div class="chips" role="group" aria-label="Filter messages">${FILTERS.map(([k, label]) => html`<button type="button" class="chip" data-filter="${k}" aria-pressed="${state.filter === k}">${label} <span class="n">${counts[k]}</span></button>`)}</div>
      ${state.filter === 'bought' && older ? salesCard(salesSummary(older, links)) : ''}
      ${rows.length ? html`<div class="stack-sm">${rows.map((m) => html`
        <article class="card msg-card ${m.status === 'new' ? 'is-new' : ''}" aria-label="${head(m)} from ${m.name || 'someone'}">
          <div class="row between"><span class="tag">${TYPE_LABEL[m.type] || 'Message'}</span><span class="tiny muted" title="${dateTime(m.createdAt)}">${ago(m.createdAt)}</span></div>
          <h2 class="h2">${head(m)}</h2>
          <p class="small"><strong>${m.name || (WITH_ANSWERS.includes(m.type) ? `New ${TYPE_LABEL[m.type].toLowerCase()}` : 'No name')}</strong>${m.company ? ` · ${m.company}` : ''}${m.phone ? html` · <button type="button" class="linkish" data-act="copy" data-v="${m.phone}" title="Copy number">${m.phone}</button>` : ''}${m.email ? html` · <button type="button" class="linkish" data-act="copy" data-v="${m.email}" title="Copy email">${m.email}</button>` : ''}</p>
          ${m.prefers ? html`<p class="tiny muted">Prefers ${PREFERS[m.prefers] || m.prefers}</p>` : ''}
          ${cameFrom(m) ? html`<p class="tiny muted">Came from: ${cameFrom(m)}</p>` : ''}
          ${wasSold(m) ? html`<p class="small row">${icon('checkCircle', 16)}<span><strong>Bought${m.sale ? ` · ${money(m.sale)}` : ''}</strong></span><button type="button" class="linkish" data-act="unsell" data-id="${m.id}">Undo</button></p>` : ''}
          ${m.type === 'application' ? html`<div class="row-wrap">
            <label class="tiny muted" for="stage-${m.id}">Stage</label>
            <select id="stage-${m.id}" class="input input-sm input-auto" data-stage="${m.id}">${STAGES.map((s) => html`<option value="${s.value}" ${(m.stage || 'new') === s.value ? 'selected' : ''}>${s.label}</option>`)}</select>
          </div>` : ''}
          ${WITH_ANSWERS.includes(m.type)
            ? html`<details class="answers" ${m.status === 'new' ? 'open' : ''}><summary class="small strong">Their answers</summary>
                <dl class="kv">${(m.answers || []).map((a) => html`<dt>${a.label}</dt><dd>${a.value}</dd>`)}</dl>
                <button type="button" class="btn btn-sm" data-act="copy-answers" data-id="${m.id}">${icon('copy', 16)} Copy all answers</button></details>`
            : m.message ? html`<blockquote class="quote">${m.message}</blockquote>` : ''}
          ${m.type === 'application' ? html`<details class="answers"><summary class="small strong">${m.notes ? 'Team notes' : 'Add a team note'}</summary>
            <textarea class="input" rows="3" maxlength="2000" data-notes="${m.id}" aria-label="Team notes">${m.notes || ''}</textarea>
            <p class="tiny muted">Only your team sees this.</p></details>` : ''}
          ${crmLine(m)}
          <div class="row-wrap">
            ${replyLinks(m, { text: replyText(m), subject: `Re: ${head(m)}`, id: m.id })}
            ${!['application', 'review'].includes(m.type) && !wasSold(m) ? html`<button type="button" class="btn btn-sm" data-act="sell" data-id="${m.id}">${icon('plus', 16)} Mark as bought</button>` : ''}
            ${reviewAsk(m)}
            ${m.status !== 'done' ? html`<button type="button" class="btn btn-sm" data-act="status" data-id="${m.id}" data-s="done">${icon('check', 16)} Done</button>`
              : html`<button type="button" class="btn btn-sm btn-ghost" data-act="status" data-id="${m.id}" data-s="new">Move back to new</button>`}
            ${m.handledBy && m.status !== 'new' ? html`<span class="tiny muted end">${m.status === 'done' ? 'Done' : 'Replied'} by ${m.handledBy}</span>` : ''}
          </div>
        </article>`)}</div>`
      : html`<div class="card empty">${icon('inbox', 32)}<p class="h2">${state.filter === 'new' ? 'You’re all caught up' : state.filter === 'bought' ? 'No sales marked yet' : 'Nothing here'}</p><p class="small">New orders, enquiries and applications from the site land here.</p></div>`}`);
  };
  draw();

  const find = (id) => list.find((m) => m.id === id);
  const setStatus = async (m, status, undoTo) => {
    await store.updateInbox(m, { status });
    draw();
    if (undoTo) toast(status === 'done' ? 'Marked done.' : 'Marked replied.', { action: { label: 'Undo', run: async () => { await store.updateInbox(m, { status: undoTo }); draw(); } } });
  };

  const setSale = async (m, sale) => {
    try {
      await store.updateInbox(m, sale === null ? { sale: null, saleAt: null } : { sale, saleAt: Date.now(), status: (m.status || 'new') === 'new' ? 'replied' : m.status });
      older = older && older.map((x) => (x.id === m.id ? m : x));
      draw();
      toast(sale === null ? 'No longer marked as bought.' : 'Marked as bought.');
    } catch (e) { toast(e.message, { tone: 'bad' }); }
  };

  ctx.act({
    sell: async (b) => {
      const m = find(b.dataset.id);
      const text = await askText({ title: 'Mark as bought', label: `How much did they pay? (${moneySymbol()})`, ok: 'Save', required: false, help: 'Leave it empty if you do not want to record the amount.' });
      if (text === null) return;
      const amount = readAmount(text);
      if (amount === null) return toast('Write the amount in numbers, like 15000.', { tone: 'bad' });
      await setSale(m, amount);
    },
    unsell: (b) => setSale(find(b.dataset.id), null),
    reply: (b) => {
      const m = find(b.dataset.id);
      window.open(b.href, '_blank', 'noopener');
      if ((m.status || 'new') === 'new') setStatus(m, 'replied', 'new');
    },
    status: (b) => { const m = find(b.dataset.id); setStatus(m, b.dataset.s, m.status || 'new'); },
    'crm-again': async (b) => {
      const m = find(b.dataset.id);
      b.disabled = true;
      try {
        const r = await store.resendLead(m);
        toast(r.status === 'sent' ? 'Sent.' : r.note || 'It could not be sent.', { tone: r.status === 'sent' ? undefined : 'bad' });
      } catch (e) { toast(e.message, { tone: 'bad' }); }
      draw();
    },
    copy: async (b) => { if (await copyText(b.dataset.v)) toast(b.dataset.v.includes('@') ? 'Email copied.' : 'Number copied.'); },
    'copy-answers': async (b) => { const m = find(b.dataset.id); if (await copyText(`${m.item}\n${answerText(m)}`)) toast('Answers copied.'); },
    'signups-csv': () => exportSignups().catch((e) => toast(e.message || 'The download did not work. Try again.', { tone: 'bad' })),
  });
  const offs = [
    on(page, 'click', '[data-filter]', async (b) => {
      state.filter = b.dataset.filter;
      draw();
      if (state.filter !== 'bought' || older) return;
      const found = await store.inboxSince(Date.now() - SALES_DAYS * 86400000).catch(() => null);
      if (!ctx.alive || !found) return;
      older = found.map((x) => find(x.id) || x);
      draw();
    }),
    on(page, 'change', '[data-event]', (el) => { state.event = el.value; state.filter = 'all'; draw(); }),
    on(page, 'change', '[data-stage]', async (el) => {
      const m = find(el.dataset.stage);
      try {
        await store.updateInbox(m, { stage: el.value, status: el.value === 'new' ? 'new' : ['accepted', 'declined'].includes(el.value) ? 'done' : 'replied' });
        draw();
        toast(`Moved to ${STAGE_LABEL[el.value]}.`);
      } catch (e) { toast(e.message, { tone: 'bad' }); }
    }),
    on(page, 'change', '[data-notes]', async (el) => {
      try {
        await store.updateInbox(find(el.dataset.notes), { notes: el.value });
        toast('Note saved.');
      } catch (e) { toast(e.message, { tone: 'bad' }); }
    }),
  ];
  return () => offs.forEach((f) => f());
}
