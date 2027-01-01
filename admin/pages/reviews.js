import { html, setHtml } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, copyText } from '../core/ui.js';
import { dateShort, num } from '../core/format.js';
import { cleanReviews, fromMessage, stars, REVIEW_LIMITS } from '../../shared/reviews.js';

export default async function reviews(page, ctx) {
  const { store } = ctx;
  ctx.top({ title: 'Customer reviews' });
  setHtml(page, html`<div class="sk sk-card"></div>`);
  const [found, doc] = await Promise.all([store.reviews(), store.doc('reviews', { fresh: true })]);
  if (!ctx.alive) return;
  let items = cleanReviews(doc).items;
  const messages = [...found].sort((a, b) => b.createdAt - a.createdAt);
  const link = `${String(store.settings.url || location.origin).replace(/\/*$/, '/')}review/`;
  const shown = (id) => items.some((r) => r.id === id);

  const card = (r, action) => html`<article class="card stack-sm">
    <div class="row between"><span class="strong" role="img" aria-label="${r.rating} out of 5">${stars(r.rating)}</span><span class="tiny muted">${r.at ? dateShort(r.at) : ''}</span></div>
    <p class="quote">${r.text}</p>
    <p class="tiny muted">${[r.name, r.item].filter(Boolean).join(' · ')}</p>
    ${action}
  </article>`;

  const draw = () => {
    const gone = items.filter((r) => !messages.some((m) => m.id === r.id));
    setHtml(page, html`
      <section class="card stack-sm">
        <h2 class="h2">Ask for reviews</h2>
        <input class="input" readonly value="${link}" aria-label="Review page address" data-link>
        <button type="button" class="btn" data-act="copy">${icon('copy', 16)} Copy link</button>
        <p class="tiny muted">Send it after a sale. In the Inbox, a message you marked as bought has an Ask for a review button. The page appears after your next publish.</p>
      </section>
      <p class="small">${num(items.length)} on your website. A change shows after you publish.</p>
      ${messages.map((m) => card({ ...fromMessage(m), name: m.name }, shown(m.id)
        ? html`<div class="row between"><span class="pill s-ready">On your website</span><button type="button" class="btn btn-sm" data-act="hide" data-id="${m.id}">Hide</button></div>`
        : m.consent
          ? html`<button type="button" class="btn btn-sm btn-primary" data-act="show" data-id="${m.id}">Show on website</button>`
          : html`<p class="tiny muted">They did not agree to have this shown on the website.</p>`))}
      ${gone.map((r) => card(r, html`<div class="row between"><span class="pill s-ready">On your website</span><button type="button" class="btn btn-sm" data-act="hide" data-id="${r.id}">Hide</button></div>`))}
      ${!messages.length && !gone.length ? html`<div class="card empty"><p class="h2">No reviews yet</p><p class="small muted">Send the link to someone who has bought from you.</p></div>` : ''}
      <p class="tiny muted">You choose which reviews show, and their words stay as they were written. No star average is shown, since an average of chosen reviews would mislead.</p>`);
  };

  const save = async (next, done) => {
    const before = items;
    items = next;
    try {
      await store.saveDoc('reviews', { items });
      toast(done);
    } catch (e) {
      items = before;
      toast(e.message, { tone: 'bad' });
    }
    draw();
  };

  draw();
  ctx.act({
    copy: async () => {
      if (await copyText(link)) toast('Link copied.');
      else page.querySelector('[data-link]').select();
    },
    show: (b) => {
      const m = messages.find((x) => x.id === b.dataset.id);
      if (!m?.consent) return;
      if (items.length >= REVIEW_LIMITS.shown) return toast(`Your website holds ${REVIEW_LIMITS.shown} reviews at most. Hide an older one first.`, { tone: 'bad' });
      return save([...items, fromMessage(m)], 'Added. Publish to put it on your website.');
    },
    hide: (b) => save(items.filter((r) => r.id !== b.dataset.id), 'Hidden. Publish to take it off your website.'),
  });
}
