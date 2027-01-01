import { html } from './dom.js';
import { money, num } from './format.js';

export const SALES_DAYS = 90;

export function salesCard(summary) {
  const rows = summary.rows.slice(0, 8);
  return html`<section class="card stack">
    <h2 class="h2">Where sales came from</h2>
    ${summary.sales ? html`
      <p class="small">Last ${SALES_DAYS} days: <strong>${num(summary.sales)}</strong> bought out of ${num(summary.messages)} messages${summary.amount ? html`, <strong>${money(summary.amount)}</strong> recorded` : ''}.</p>
      <dl class="kv">${rows.map((r) => html`<dt>${r.label}</dt><dd>${num(r.sales)} of ${num(r.messages)} bought${r.amount ? ` · ${money(r.amount)}` : ''}</dd>`)}</dl>
      ${summary.sales < 10 ? html`<p class="tiny muted">Only a few sales so far, so do not drop a place yet just because it looks weak.</p>` : ''}`
    : html`<p class="small muted">Open a message in the Inbox and tap Mark as bought when someone pays. This then shows which places bring buyers.</p>`}
    <p class="tiny muted">It counts messages sent through your website only. A sale agreed straight on WhatsApp or by phone does not show.</p>
  </section>`;
}
