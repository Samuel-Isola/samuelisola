import { html, setHtml } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { sectionForm } from '../core/section-form.js';
import { toast } from '../core/ui.js';
import { CRMS, crmShows, crmMissing } from '../../shared/connections.js';

export default function connectionsPage(page, ctx) {
  const { store } = ctx;
  const conn = (v) => ({ crm: Object.fromEntries(Object.entries(v).filter(([p]) => p.startsWith('crm.')).map(([p, x]) => [p.slice(4), x])) });
  const kindOf = (v) => (CRMS[v['crm.kind']] ? v['crm.kind'] : 'none');

  const live = {
    status: (v) => {
      const kind = kindOf(v);
      if (kind === 'none') return html`<p class="small muted row">${icon('info', 16)}<span>Leads stay in your Inbox. Pick a tool below to also send a copy to it.</span></p>`;
      const missing = crmMissing(conn(v));
      return missing.length
        ? html`<p class="small row warn-text">${icon('alert', 16)}<span>Still needed for ${CRMS[kind].label}: ${missing.join(', ')}.</span></p>`
        : html`<p class="small row">${icon('checkCircle', 16)}<span>Ready. New enquiries and orders are sent to ${CRMS[kind].label} a moment after they reach your Inbox.</span></p>`;
    },
    test: (v) => {
      const kind = kindOf(v);
      if (kind === 'none') return '';
      const ready = crmMissing(conn(v)).length === 0;
      return html`<div class="stack-sm">
        <p class="small muted">Send one test lead to check it works. It uses your own email address (${store.user.email}), so ${CRMS[kind].label} accepts it. ${kind === 'webhook' ? 'The request is marked as a test.' : 'You may see yourself added as a contact, which you can delete.'}</p>
        <div class="row-wrap"><button type="button" class="btn" data-act="crm-test" ${ready ? '' : 'disabled'}>${icon('send', 16)} Send a test lead</button><span class="small" data-test-result role="status" aria-live="polite"></span></div>
      </div>`;
    },
  };

  const form = sectionForm(page, ctx, {
    def: store.connectionsDef,
    doc: store.connections,
    title: 'CRM',
    intro: 'Every enquiry and order lands in your Inbox first. Pick a tool here and each one is also sent to it, a moment later. If that tool is down, the Inbox keeps the lead, marks it “Not sent” and gives you a Send again button.',
    save: (p) => store.saveConfig('connections', p),
    hidden: (p, v) => !crmShows(kindOf(v), p.split('.')[1]),
    secret: (path, value) => store.saveCrmKey(path, value),
    top: html`<section class="card stack-sm narrow" aria-live="polite"><div data-live="status"></div></section>`,
    bottom: html`<section class="card stack-sm narrow" data-live-wrap><div data-live="test"></div></section>`,
    live,
  });

  ctx.act({
    'crm-test': async (b) => {
      const out = page.querySelector('[data-test-result]');
      b.disabled = true;
      if (out) { out.textContent = 'Sending…'; out.classList.remove('err-text'); }
      try {
        await form.flush();
        const r = await store.testCrm();
        const ok = r.status === 'sent';
        if (out) { out.textContent = ok ? 'Sent. Check your CRM for it.' : r.note || 'It could not be sent.'; out.classList.toggle('err-text', !ok); }
        if (ok) toast('Test lead sent.');
      } catch (e) {
        if (out) { out.textContent = e.message; out.classList.add('err-text'); }
      }
      b.disabled = false;
    },
  });
  return form.cleanup;
}
