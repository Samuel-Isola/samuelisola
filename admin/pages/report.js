import { html, setHtml } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, copyText } from '../core/ui.js';
import { money, num, dayKey, fmt } from '../core/format.js';
import { buildReport, reportText, shiftMonth } from '../../shared/report.js';
import { cleanSurveys } from '../../shared/surveys.js';
import { cleanLinks } from '../../shared/links.js';
import { cleanCro } from '../../shared/cro.js';

export default async function report(page, ctx) {
  const { store, access } = ctx;
  const tz = store.settings.timezone;
  const monthOf = (ms) => (Number.isFinite(ms) ? dayKey(ms, tz).slice(0, 7) : '');
  const current = monthOf(Date.now());
  const months = [current, shiftMonth(current, -1), shiftMonth(current, -2)];
  const first = `${shiftMonth(current, -3)}-01`;
  const since = Date.parse(`${first}T00:00:00Z`) - 86400000;
  const state = { month: new Date().getDate() < 8 ? months[1] : months[0] };

  ctx.top({ title: 'Monthly report' });
  setHtml(page, html`<div class="sk sk-card"></div><div class="sk sk-row"></div>`);
  const [days, messages, answers, surveyDoc, linkDoc, croDoc] = await Promise.all([
    store.insights(first),
    access.can('inbox') ? store.inboxSince(since).catch(() => []) : [],
    access.can('questions') ? store.answers(since).catch(() => []) : [],
    access.can('questions') ? store.doc('surveys').catch(() => ({})) : {},
    access.can('links') ? store.doc('links').catch(() => ({})) : {},
    store.doc('cro').catch(() => ({})),
  ]);
  if (!ctx.alive) return;
  const data = { days, messages, answers, surveys: cleanSurveys(surveyDoc).items, links: cleanLinks(linkDoc).items, funnel: cleanCro(croDoc).funnels[0], monthOf };
  const label = (month) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString(fmt().locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const business = store.settings.name || store.site?.name || 'Your website';
  const share = (n) => `${Math.round(n * 1000) / 10}%`;

  const kpi = (name, value, was) => html`<div class="kpi"><span class="tiny muted">${name}</span><span class="kpi-n">${value}</span><span class="tiny muted">${was}</span></div>`;
  let shownReport;

  const draw = () => {
    const r = buildReport({ ...data, month: state.month });
    shownReport = r;
    const part = r.month === current;
    setHtml(page, html`
      <div class="seg no-print" role="group" aria-label="Month">${months.map((m, i) => html`<button type="button" data-act="month" data-m="${m}" aria-pressed="${state.month === m}">${i === 0 ? 'This month' : label(m).split(' ')[0]}</button>`)}</div>
      <section class="card stack report">
        <div><p class="tiny muted">${business}</p><h2 class="h2">${label(r.month)}${part ? ' so far' : ''}</h2></div>
        <div class="notice notice-info"><span class="grow"><span class="tiny muted">Fix this first</span><br><strong>${r.fix.title}</strong><br><span class="small">${r.fix.why}</span></span></div>
        <div class="kpis">
          ${kpi('Visits', num(r.now.visits), `Month before: ${num(r.then.visits)}`)}
          ${kpi('Got in touch', num(r.now.contacts), `Month before: ${num(r.then.contacts)}`)}
          ${kpi('Out of every visit', share(r.now.rate), `Month before: ${share(r.then.rate)}`)}
          ${access.can('inbox') ? kpi('Sales marked', num(r.sales.count), r.sales.amount ? money(r.sales.amount) : 'In the Inbox') : ''}
        </div>
        <dl class="kv">
          ${r.sources.length ? html`<dt>Visitors came from</dt><dd>${r.sources.map((s) => `${s.label} (${num(s.visits)})`).join(', ')}</dd>` : ''}
          ${r.link ? html`<dt>Best link</dt><dd>${r.link.name}: ${num(r.link.visits)} came, ${num(r.link.contacts)} got in touch</dd>` : ''}
          ${r.said ? html`<dt>${r.said.question}</dt><dd>${r.said.answer} (${num(r.said.n)} of ${num(r.said.total)})</dd>` : ''}
          ${r.reviews ? html`<dt>New reviews</dt><dd>${num(r.reviews)}</dd>` : ''}
        </dl>
        <p class="tiny muted">Visits and taps are counted on your website. Sales are the messages your team marked as bought.</p>
      </section>
      <div class="row-wrap no-print">
        <button type="button" class="btn btn-primary" data-act="print">${icon('download', 16)} Print or save as PDF</button>
        <button type="button" class="btn" data-act="copy">${icon('copy', 16)} Copy as a message</button>
      </div>`);
  };

  draw();
  ctx.act({
    month: (b) => { state.month = b.dataset.m; draw(); },
    print: () => window.print(),
    copy: async () => {
      const text = reportText(shownReport, { business, label: label(shownReport.month), money, part: shownReport.month === current });
      toast((await copyText(text)) ? 'Report copied. Paste it into a message.' : 'Copying did not work on this phone.');
    },
  });
}
