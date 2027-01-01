import { html, raw, setHtml, on, pct } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox, askText } from '../core/ui.js';
import { dayKey, num, siteZone, fmt, money, plural } from '../core/format.js';
import { autosave, bindModel, SAVED_SLOT, textIn, selectIn, toggleIn, moreBox, keepOpen } from '../core/model.js';
import { CHANNEL_LABEL } from '../../shared/contact.js';
import { newId } from '../../shared/content.js';
import { BUILTIN_FORMS, cleanForms, allQuestions } from '../../shared/forms.js';
import { STEP_KINDS, MAX_STEPS, MAX_FUNNELS, MIN_SAMPLE, cleanCro, stepCounts, analyse, compareRates, bounceByPage, fieldReport, sumMap, sumPath } from '../../shared/cro.js';
import { MIN_PER_SIDE } from '../../shared/experiments.js';
import * as schema from '../../shared/schema.js';

const DAY = 86400000;
const SRC_LABEL = { instagram: 'Instagram', whatsapp: 'WhatsApp', google: 'Google', direct: 'Typed in or saved', facebook: 'Facebook', tiktok: 'TikTok', other: 'Other sites' };
const PAGE_LABEL = { home: 'Home', shop: 'Shop', bulk: 'Bulk orders', contact: 'Contact', faq: 'FAQs', delivery: 'Delivery' };
const BASE_LABEL = { name: 'Name', phone: 'Phone number', email: 'Email', message: 'Message', prefers: 'How to reply', company: 'Company', item: 'Item', size: 'Size', qty: 'How many' };
const TABS = [['', 'Overview'], ['path', 'Where they drop'], ['forms', 'Forms'], ['changes', 'What changed'], ['health', 'Is it counting?']];
const RANGES = [7, 30, 90];

const percent = (v, places = 0) => `${(v * 100).toFixed(places)}%`;

export default async function insights(page, ctx) {
  const { store, access } = ctx;
  const tz = siteZone();
  const tab = TABS.some(([k]) => k === ctx.params[0]) ? ctx.params[0] : '';
  let remembered = 30;
  try { remembered = Number(sessionStorage.getItem('kit:ins:days')) || 30; } catch {}
  const state = { days: RANGES.includes(remembered) ? remembered : 30, funnel: 0, segment: 'all', form: '' };

  setHtml(page, html`<div class="sk sk-card"></div><div class="sk sk-row"></div>`);
  const [rows, lists, croDoc, formsDoc] = await Promise.all([
    store.insights(dayKey(Date.now() - 179 * DAY, tz)),
    Promise.all(store.allowedTypes().map((t) => store.entries(t).then((l) => [t, l]))),
    store.doc('cro', { fresh: true }).catch(() => ({})),
    store.doc('forms').catch(() => ({})),
  ]);
  if (!ctx.alive) return;
  const cro = cleanCro(croDoc);
  const forms = cleanForms(formsDoc);
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const titles = new Map();
  for (const [t, l] of lists) for (const e of l) titles.set(e.id, e[store.types[t].title] || 'Untitled');

  const range = (from, n) => Array.from({ length: n }, (_, i) => {
    const date = dayKey(Date.now() - (from + n - 1 - i) * DAY, tz);
    const r = byDate.get(date) || { date, views: 0, forms: 0 };
    const ch = { ...(r.ch || {}) };
    if (r.wa && !r.taps) ch.whatsapp = (ch.whatsapp || 0) + r.wa;
    return { ...r, taps: r.taps ?? r.wa ?? 0, ch };
  });
  const sum = (rs, k) => rs.reduce((a, r) => a + (r[k] || 0), 0);
  const ranked = (rs, k) => Object.entries(sumMap(rs, k)).sort((a, b) => b[1] - a[1]);
  const change = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
  const dayLabel = (date, opts) => new Date(`${date}T12:00:00Z`).toLocaleDateString(fmt().locale, { timeZone: 'UTC', ...opts });
  const pageName = (k) => store.pageDefs[k]?.label || PAGE_LABEL[k] || `${k.charAt(0).toUpperCase()}${k.slice(1)}`;
  const formName = (id) => BUILTIN_FORMS[id] || forms.applications.find((a) => a.id === id)?.title || id;
  const fieldName = (form, key) => {
    const app = forms.applications.find((a) => a.id === form);
    return (app && allQuestions(app).find((q) => q.id === key)?.label) || BASE_LABEL[key] || key;
  };

  const saver = autosave(ctx, () => store.saveDoc('cro', { funnels: cro.funnels, changes: cro.changes, aov: cro.aov, spend: cro.spend }));
  ctx.top({ title: 'Insights', actions: SAVED_SLOT });

  const head = () => html`
    <nav class="chips" aria-label="Insights">${TABS.map(([k, label]) => html`<a class="chip" href="#/insights${k ? `/${k}` : ''}" ${k === tab ? raw('aria-current="page"') : ''}>${label}</a>`)}</nav>`;
  const ranges = () => html`<div class="seg" role="group" aria-label="Time range">${RANGES.map((n) => html`<button type="button" data-days="${n}" aria-pressed="${state.days === n}">${n} days</button>`)}</div>`;

  const stat = (label, value, help, { tone = '', href = '' } = {}) => {
    const inner = html`<span class="tiny muted">${label}</span><span class="kpi-n">${value}</span><span class="kpi-d ${tone || 'muted'}">${help}</span>`;
    return href ? html`<a class="kpi kpi-link" href="${href}">${inner}</a>` : html`<div class="kpi">${inner}</div>`;
  };

  function overview() {
    const n = state.days;
    const cur = range(0, n);
    const prev = range(n, n);
    const v = sum(cur, 'views');
    const pv = sum(prev, 'views');
    const taps = sum(cur, 'taps');
    const sent = sum(cur, 'forms');
    const leads = taps + sent;
    const prevLeads = sum(prev, 'taps') + sum(prev, 'forms');

    const funnel = cro.funnels[0];
    const path = analyse(stepCounts(cur, funnel));
    const bounces = bounceByPage(cur);
    const top = bounces[0];
    const ctaTotal = Object.values(sumMap(cur, 'cta')).reduce((a, b) => a + b, 0);
    const speed = sumMap(cur, 'speed');
    const speedAll = (speed.good || 0) + (speed.ok || 0) + (speed.poor || 0);
    const good = speedAll ? (speed.good || 0) / speedAll : 0;
    const rate = v ? leads / v : 0;
    const prevRate = pv ? prevLeads / pv : 0;
    const month = dayKey(Date.now(), tz).slice(0, 7);
    const monthRows = range(0, Number(dayKey(Date.now(), tz).slice(8)));
    const monthLeads = sum(monthRows, 'taps') + sum(monthRows, 'forms');
    const spend = cro.spend[month] || 0;

    const sentence = !v
      ? `No visits counted in the last ${n} days yet. Numbers show up here once people visit the site.`
      : `In the last ${n} days, ${num(v)} ${v === 1 ? 'visit' : 'visits'} led to ${num(taps)} ${taps === 1 ? 'tap' : 'taps'} on your contact buttons${sent ? ` and ${num(sent)} form ${sent === 1 ? 'message' : 'messages'}` : ''}.`;
    const fix = path.worst > 0 && path.enough
      ? html`<a class="card card-warn fix-first" href="#/insights/path">${icon('target', 24)}<span class="grow"><span class="strong">Fix this first: ${funnel.steps[path.worst - 1].name} to ${funnel.steps[path.worst].name}</span><span class="small">${percent(path.steps[path.worst].drop)} of people stop here, about ${num(path.steps[path.worst].lost)} of them.</span></span>${icon('next', 18)}</a>`
      : '';

    const delta = (a, b) => {
      const d = change(a, b);
      return d === null ? { help: `Last ${n} days`, tone: '' } : { help: `${d >= 0 ? 'Up' : 'Down'} ${Math.abs(d)}% on the ${n} days before`, tone: d >= 0 ? 'up' : 'down' };
    };
    const max = Math.max(1, ...cur.map((r) => r.views || 0));
    const bars = (pairs, label) => {
      const most = Math.max(1, ...pairs.map((p) => p[1]));
      return pairs.length ? html`<div class="stack-sm">${pairs.map(([k, count]) => html`<div class="hbar"><span class="clip">${label(k)}</span><span class="muted tnum">${num(count)}</span><span class="track"><i data-css="--w:${pct(count, most)}%"></i></span></div>`)}</div>`
        : html`<p class="small muted">Nothing counted yet.</p>`;
    };
    const items = ranked(cur, 'items').filter(([id]) => titles.has(id)).slice(0, 6);
    const lead = store.types[store.allowedTypes()[0]] || {};
    const presses = ranked(cur, 'presses').filter(([k]) => schema.presses?.[k]).slice(0, 8);

    return html`
      <div class="row between row-wrap">${ranges()}</div>
      <p class="lead">${sentence}</p>
      ${fix}
      <section class="stack-sm" aria-labelledby="lead-h">
        <h2 class="eyebrow" id="lead-h">Watch these. They move first</h2>
        <div class="kpis">
          ${stat('Biggest drop', path.worst > 0 && path.enough ? percent(path.steps[path.worst].drop) : '—', path.enough ? (path.worst > 0 ? `at "${funnel.steps[path.worst].name}"` : 'No step is losing people') : `Needs ${MIN_SAMPLE} visits`, { href: '#/insights/path' })}
          ${stat('Left after one look', top ? percent(top.bounce) : '—', top ? (top.bounce >= 0.6 && top.visits >= MIN_SAMPLE ? `High on ${pageName(top.page)}. Check its first screen` : `On ${pageName(top.page)}`) : 'No landings yet', { tone: top && top.bounce >= 0.6 && top.visits >= MIN_SAMPLE ? 'down' : '' })}
          ${stat('Main button taps', v ? percent(ctaTotal / v, 1) : '—', ctaTotal ? `${num(ctaTotal)} taps` : 'Needs buttons marked by your site maker')}
          ${stat('Loads fast', speedAll ? percent(good) : '—', speedAll ? (good < 0.75 ? 'Aim for 75% or more' : 'Good') : 'No loads measured yet', { tone: speedAll && good < 0.75 ? 'down' : '' })}
        </div>
      </section>
      <section class="stack-sm" aria-labelledby="lag-h">
        <h2 class="eyebrow" id="lag-h">Results. They follow</h2>
        <div class="kpis">
          ${stat('Enquiries', num(leads), delta(leads, prevLeads).help, { tone: delta(leads, prevLeads).tone })}
          ${stat('Visits that became one', v ? percent(rate, 1) : '—', prevRate ? `Was ${percent(prevRate, 1)} before` : 'Of all visits', { tone: prevRate ? (rate >= prevRate ? 'up' : 'down') : '' })}
          ${stat('Visits', num(v), delta(v, pv).help, { tone: delta(v, pv).tone })}
          ${spend ? stat('Cost per enquiry', monthLeads ? money(Math.round(spend / monthLeads)) : '—', cro.aov ? `An average order is ${money(cro.aov)}` : 'This month') : ''}
        </div>
      </section>

      <section class="card" aria-labelledby="d-h">
        <div class="row between"><h2 class="h2" id="d-h">Visits each day</h2></div>
        <div class="chart">
          <span class="chart-max tiny muted" aria-hidden="true">${num(max)}</span>
          <div class="bars" role="list" aria-label="Visits each day">${cur.map((r) => html`<span class="bar ${r.views ? '' : 'is-zero'}" role="listitem" tabindex="0" data-css="--h:${pct(r.views || 0, max)}%" data-tip="${dayLabel(r.date, { day: 'numeric', month: 'short' })}: ${num(r.views || 0)}" aria-label="${dayLabel(r.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${r.views || 0} visits"></span>`)}</div>
        </div>
        <div class="bars-axis" aria-hidden="true"><span>${dayLabel(cur[0].date, { day: 'numeric', month: 'short' })}</span><span>Today</span></div>
        <details class="tiny"><summary>Show as a table</summary>
          <table class="tbl"><thead><tr><th scope="col">Day</th><th scope="col">Visits</th><th scope="col">Contact taps</th><th scope="col">Form messages</th></tr></thead>
          <tbody>${[...cur].reverse().map((r) => html`<tr><td>${dayLabel(r.date, { weekday: 'short', day: 'numeric', month: 'short' })}</td><td>${num(r.views)}</td><td>${num(r.taps)}</td><td>${num(r.forms)}</td></tr>`)}</tbody></table>
        </details>
      </section>

      <div class="cards">
        <section class="card"><div><h2 class="h2">${lead.insights?.title || `Most viewed ${lead.label?.toLowerCase() || 'items'}`}</h2><p class="tiny muted">${lead.insights?.note || 'Worth keeping in stock and near the top of the list.'}</p></div>${bars(items, (id) => titles.get(id))}</section>
        <section class="card"><div><h2 class="h2">Where visitors came from</h2><p class="tiny muted">Put your site link where the most people already find you.</p></div>${bars(ranked(cur, 'src').slice(0, 6), (k) => SRC_LABEL[k] || k)}</section>
        <section class="card"><h2 class="h2">How people contacted you</h2>${bars(Object.entries(sumMap(cur, 'ch')).sort((a, b) => b[1] - a[1]), (k) => CHANNEL_LABEL[k] || k)}</section>
        <section class="card"><h2 class="h2">Pages people opened</h2>${bars(ranked(cur, 'pages').slice(0, 6), pageName)}</section>
        ${presses.length ? html`<section class="card"><h2 class="h2">Buttons people pressed</h2>${bars(presses, (k) => schema.presses[k])}</section>` : ''}
      </div>
      ${access.isOwner ? moreBox('Your money numbers (optional)', html`
        <p class="small muted">Add what you spend on adverts and what a normal order is worth, to see what each enquiry costs you. Kept in your admin only.</p>
        <div class="grid2 grid-1m">${textIn('aov', 'Average order value', cro.aov || '', { type: 'number', num: true })}${textIn(`spend.${month}`, 'Advert spend this month', spend || '', { type: 'number', num: true })}</div>`, { id: 'money' }) : ''}
      <p class="tiny muted">Counted by the site itself without cookies. Bots and your own admin visits are left out.</p>`;
  }

  function dropView() {
    const cur = range(0, state.days);
    const funnel = cro.funnels[Math.min(state.funnel, cro.funnels.length - 1)];
    const segments = new Set();
    for (const r of cur) for (const k of Object.keys(r.fn?.[funnel.id]?.[0] || {})) if (k !== 'all' && k !== 'skipped') segments.add(k);
    const segLabel = (k) => (k === 'd_phone' ? 'On phones' : k === 'd_computer' ? 'On computers' : k === 'v_new' ? 'First-time visitors' : k === 'v_return' ? 'Returning visitors' : k.startsWith('s_') ? `From ${SRC_LABEL[k.slice(2)] || k.slice(2)}` : k.startsWith('l_') ? `Landed on ${pageName(k.slice(2))}` : 'Everyone');
    if (state.segment !== 'all' && !segments.has(state.segment)) state.segment = 'all';
    const result = analyse(stepCounts(cur, funnel, state.segment));
    const first = result.steps[0].n;
    const sources = [...segments].filter((s) => s.startsWith('s_'))
      .map((s) => ({ s, r: analyse(stepCounts(cur, funnel, s)) }))
      .sort((a, b) => b.r.steps[0].n - a.r.steps[0].n).slice(0, 3);

    return html`
      <div class="row between row-wrap">${ranges()}
        <div class="row-wrap">
          ${cro.funnels.length > 1 ? html`<label class="sr-only" for="fn">Path</label><select id="fn" class="input input-auto input-sm" data-funnel>${cro.funnels.map((f, i) => html`<option value="${i}" ${i === state.funnel ? 'selected' : ''}>${f.name}</option>`)}</select>` : ''}
          <label class="sr-only" for="seg">Who</label><select id="seg" class="input input-auto input-sm" data-segment>${['all', ...[...segments].sort()].map((k) => html`<option value="${k}" ${k === state.segment ? 'selected' : ''}>${segLabel(k)}</option>`)}</select>
        </div>
      </div>
      <section class="card stack" aria-labelledby="fh">
        <div class="row between row-wrap"><h2 class="h2" id="fh">${funnel.name}</h2><span class="tiny muted">${first ? `${percent(result.overall, 1)} go all the way` : ''}</span></div>
        ${first ? html`<ol class="funnel">${result.steps.map((s, i) => html`<li class="${i === result.worst && result.enough ? 'is-worst' : ''}">
          ${i ? html`<span class="funnel-drop tiny">${icon('down', 12)} ${percent(s.conversion)} carry on · ${num(s.lost)} leave</span>` : ''}
          <span class="funnel-bar" data-css="--w:${pct(s.n, first)}%"><span class="funnel-name">${funnel.steps[i].name}</span><span class="tnum strong">${num(s.n)}</span></span>
        </li>`)}</ol>` : html`<p class="small muted">Nothing counted for this yet. Counting starts after you publish.</p>`}
        ${first && !result.enough ? html`<p class="notice notice-info">${icon('info', 16)}<span>Only ${num(first)} visits so far. Wait for at least ${MIN_SAMPLE} before acting on these.</span></p>` : ''}
        ${result.enough && result.worst > 0 ? html`<div class="notice notice-warn">${icon('target', 18)}<span><strong>Start with "${funnel.steps[result.worst].name}".</strong> It loses the most people. Change one thing there, publish, note it under What changed, and check again in a week.</span></div>` : ''}
      </section>
      ${sources.length > 1 ? html`<section class="card stack"><h2 class="h2">Your top sources, side by side</h2>
        <table class="tbl"><thead><tr><th scope="col">From</th><th scope="col">Visits</th><th scope="col">Go all the way</th><th scope="col">Loses most at</th></tr></thead>
        <tbody>${sources.map(({ s, r }) => html`<tr><td>${SRC_LABEL[s.slice(2)] || s.slice(2)}</td><td>${num(r.steps[0].n)}</td><td>${r.enough ? percent(r.overall, 1) : 'Too few'}</td><td>${r.enough && r.worst > 0 ? funnel.steps[r.worst].name : '—'}</td></tr>`)}</tbody></table></section>` : ''}
      ${access.isOwner ? moreBox('Change the steps', editFunnels(), { id: 'funnels' }) : ''}`;
  }

  function editFunnels() {
    return html`<p class="small muted">Steps run in order, and each visit counts once at each step. Four or five steps are usually enough. New steps start counting after you publish.</p>
      ${cro.funnels.map((f, i) => html`<div class="q-card">
        <div class="row"><div class="grow">${textIn(`funnels.${i}.name`, 'Path name', f.name, { max: 40 })}</div>${cro.funnels.length > 1 ? html`<button type="button" class="icon-btn" data-act="drop-funnel" data-i="${i}" aria-label="Delete path">${icon('trash', 18)}</button>` : ''}</div>
        ${f.steps.map((s, j) => html`<div class="step-row">
          <span class="step-n">${j + 1}</span>
          <div class="grid3">${textIn(`funnels.${i}.steps.${j}.name`, 'Step name', s.name, { max: 40 })}
            ${selectIn(`funnels.${i}.steps.${j}.kind`, 'Counts when someone', s.kind, STEP_KINDS)}
            ${['view', 'scroll', 'click', 'formstart', 'popup', 'submit'].includes(s.kind) ? textIn(`funnels.${i}.steps.${j}.value`, 'Which', s.value, { max: 60, placeholder: STEP_KINDS.find((k) => k.value === s.kind)?.hint }) : html`<span></span>`}</div>
          <button type="button" class="icon-btn" data-act="drop-step" data-i="${i}" data-j="${j}" aria-label="Remove step" ${f.steps.length <= 2 ? 'disabled' : ''}>${icon('x', 16)}</button>
        </div>`)}
        ${toggleIn(`funnels.${i}.strict`, 'Every step must happen, in this order', f.strict, 'Off: a later step also counts the earlier ones, so someone who messages straight away still counts.')}
        ${f.steps.length < MAX_STEPS ? html`<div><button type="button" class="btn btn-sm" data-act="add-step" data-i="${i}">${icon('plus', 16)} Add step</button></div>` : ''}
      </div>`)}
      ${cro.funnels.length < MAX_FUNNELS ? html`<div><button type="button" class="btn btn-sm" data-act="add-funnel">${icon('plus', 16)} Add another path</button></div>` : ''}`;
  }

  function formsView() {
    const cur = range(0, state.days);
    const report = fieldReport(cur);
    const ids = [...new Set([...Object.keys(sumMapDeep(cur, 'frm')), ...Object.keys(report)])];
    if (!ids.length) return html`<div class="row">${ranges()}</div><div class="card empty">${icon('file', 28)}<p>No one has started a form in this time yet.</p></div>`;
    return html`<div class="row">${ranges()}</div>
      ${ids.map((id) => {
        const started = sumPath(cur, ['frm', id, 'start']);
        const sentCount = sumPath(cur, ['frm', id, 'sent']);
        const fields = Object.entries(report[id] || {}).sort((a, b) => b[1].reach - a[1].reach);
        const worst = fields.filter(([, f]) => f.left > 0).sort((a, b) => b[1].left - a[1].left)[0];
        return html`<section class="card stack">
          <div class="row between row-wrap"><h2 class="h2">${formName(id)}</h2><span class="small">${started ? `${percent(Math.min(1, sentCount / started))} who start it, send it` : 'No starts yet'}</span></div>
          <div class="kpis">${stat('Started', num(started), `Last ${state.days} days`)}${stat('Sent', num(sentCount), `Last ${state.days} days`)}</div>
          ${worst && started >= 10 ? html`<div class="notice notice-warn">${icon('alert', 18)}<span><strong>Most people who give up stop at "${fieldName(id, worst[0])}".</strong> Ask whether you need it, or explain why you do.</span></div>` : ''}
          ${fields.length ? moreBox('Field by field', html`<table class="tbl"><thead><tr><th scope="col">Field</th><th scope="col">Reached</th><th scope="col">Gave up here</th><th scope="col">Mistakes</th></tr></thead>
            <tbody>${fields.map(([k, f]) => html`<tr><td>${fieldName(id, k)}</td><td>${num(f.reach)}</td><td>${num(f.left)}</td><td>${num(f.error)}</td></tr>`)}</tbody></table>`, { id: `fld-${id}` }) : ''}
        </section>`;
      })}`;
  }

  function sumMapDeep(days, key) {
    const out = {};
    for (const d of days) for (const k of Object.keys(d[key] || {})) out[k] = true;
    return out;
  }

  const VERDICT = {
    better: ['ok', 'Higher than before.'],
    worse: ['bad', 'Lower than before.'],
    unsure: ['info', 'Could still be chance. Leave it running.'],
    same: ['info', 'No difference.'],
    few: ['info', `Not enough visits yet. Each side needs ${MIN_SAMPLE}.`],
  };
  function measure(c) {
    const funnel = cro.funnels.find((f) => f.id === c.funnel) || cro.funnels[0];
    const step = Math.min(c.step, funnel.steps.length - 1);
    const age = Math.floor((Date.parse(`${dayKey(Date.now(), tz)}T12:00:00Z`) - Date.parse(`${c.date}T12:00:00Z`)) / DAY);
    const span = Math.max(1, Math.min(28, age));
    const after = range(Math.max(0, age - span), span);
    const before = range(age + 1, span);
    const a = stepCounts(before, funnel);
    const b = stepCounts(after, funnel);
    const small = Math.min(a[step - 1], b[step - 1]) < MIN_PER_SIDE;
    return { funnel, step, span, age, small, result: compareRates(a[step], a[step - 1], b[step], b[step - 1]) };
  }
  function changesView() {
    if (!access.can('experiments')) return html`<div class="card stack"><h2 class="h2">Change log with proof</h2><p class="small">Note what you changed and when, and see whether the numbers really moved or it was chance. Comes with Pro.</p><a class="btn" href="#/plan">See plans</a></div>`;
    const list = [...cro.changes].sort((a, b) => b.date.localeCompare(a.date));
    return html`
      <div class="row between row-wrap"><p class="small muted grow">Change one thing at a time and note it here. Each note compares the same number of days before and after.</p>
        ${access.isOwner ? html`<button type="button" class="btn btn-primary btn-sm" data-act="add-change">${icon('plus', 16)} Note a change</button>` : ''}</div>
      ${list.length ? list.map((c) => {
        const m = measure(c);
        const [mood, text] = VERDICT[m.result.verdict];
        const moved = ['better', 'worse'].includes(m.result.verdict);
        const tone = moved && m.small ? 'info' : mood;
        const caution = moved ? ` ${m.small ? 'These numbers are small, so treat it as an early sign only.' : 'The gap is unlikely to be luck.'} An advert, holiday or busy week could also be the reason, so check that before you act.` : '';
        return html`<section class="card stack">
          <div class="row between"><div><h2 class="h3">${c.title}</h2><p class="tiny muted">${dayLabel(c.date, { day: 'numeric', month: 'long', year: 'numeric' })} · step "${m.funnel.steps[m.step].name}" · ${plural(m.span, 'day')} each side</p></div>
            ${access.isOwner ? html`<button type="button" class="icon-btn" data-act="drop-change" data-id="${c.id}" aria-label="Delete note">${icon('trash', 16)}</button>` : ''}</div>
          ${m.result.p !== null && m.result.verdict !== 'few' ? html`<div class="kpis">${stat('Before', percent(m.result.before, 1), 'carried on')}${stat('After', percent(m.result.after, 1), 'carried on')}</div>` : ''}
          <p class="notice notice-${tone}">${icon(tone === 'ok' ? 'checkCircle' : tone === 'bad' ? 'alert' : 'info', 16)}<span>${text}${caution}${m.span < 7 ? ' Give it at least a full week so weekends are included.' : ''}</span></p>
        </section>`;
      }) : html`<div class="card empty">${icon('calendar', 28)}<p>Nothing noted yet. Next time you change a headline, a photo or a button, write it down here.</p></div>`}
      <p class="tiny muted">Seasons, adverts and holidays move numbers too. Read a result beside what else happened.</p>`;
  }

  async function healthView() {
    const recent = range(0, 3);
    const week = range(0, 7);
    const visits = sum(recent, 'views');
    const steps = sumPath(week, ['fn', cro.funnels[0].id, '0', 'all']);
    const started = Object.keys(sumMapDeep(range(0, 30), 'frm')).length;
    const speed = sumMap(week, 'speed');
    const [last] = await store.recentPublishes(1).catch(() => []);
    const stale = (croDoc.updatedAt || 0) > (last?.startedAt || 0);
    const tools = access.isOwner ? Object.entries(store.tracking || {}).filter(([, v]) => v?.id).length : 0;
    const check = (ok, title, help) => html`<div class="check ${ok ? 'ok' : 'no'}">${icon(ok ? 'checkCircle' : 'alert', 18)}<span><strong>${title}</strong><br><span class="muted">${help}</span></span></div>`;
    return html`<section class="card stack">
        ${check(visits > 0, 'Visits are being counted', visits > 0 ? `${num(visits)} in the last 3 days.` : 'None in the last 3 days. Open your website on a phone that is not signed in here, then look again tomorrow.')}
        ${check(steps > 0, 'The drop-off path is recording', steps > 0 ? `${num(steps)} visits followed this week.` : 'Publish once, then visit the site. If it stays empty, tell your site maker.')}
        ${check(started > 0, 'Forms report starts and sends', started > 0 ? 'Working.' : 'No form started in 30 days. Send a test message yourself to check.')}
        ${check((speed.good || 0) + (speed.ok || 0) + (speed.poor || 0) > 0, 'Page speed is measured', 'Taken from real visitors’ phones.')}
        ${stale ? check(false, 'Your path changed since the last publish', 'Publish so the new steps start counting.') : ''}
        ${access.isOwner ? check(tools > 0, 'Other tracking tools', tools > 0 ? `${plural(tools, 'tool')} connected under Tracking and ads.` : 'None connected. That is fine; this page works without them.') : ''}
      </section>
      <p class="tiny muted">Check this page every three months, and after big changes to the website. Broken counting looks like bad results.</p>`;
  }

  const draw = async () => {
    const restore = keepOpen(page);
    const body = tab === 'path' ? dropView() : tab === 'forms' ? formsView() : tab === 'changes' ? changesView() : tab === 'health' ? await healthView() : overview();
    if (!ctx.alive) return;
    setHtml(page, html`${head()}${body}`);
    restore();
  };
  await draw();

  const changed = () => { saver.touch(); return draw(); };
  ctx.act({
    'add-step': (b) => { cro.funnels[b.dataset.i].steps.push({ name: 'New step', kind: 'click', value: '' }); return changed(); },
    'drop-step': (b) => { cro.funnels[b.dataset.i].steps.splice(Number(b.dataset.j), 1); return changed(); },
    'add-funnel': () => { cro.funnels.push({ id: newId(8), name: 'New path', strict: false, steps: [{ name: 'Visited', kind: 'view', value: '' }, { name: 'Got in touch', kind: 'lead', value: '' }] }); state.funnel = cro.funnels.length - 1; return changed(); },
    'drop-funnel': async (b) => {
      if (!(await confirmBox({ title: 'Delete this path?', ok: 'Delete', danger: true }))) return;
      cro.funnels.splice(Number(b.dataset.i), 1);
      state.funnel = 0;
      return changed();
    },
    'add-change': async () => {
      const title = await askText({ title: 'Note a change', label: 'What did you change?', placeholder: 'New headline on the home page', ok: 'Save' });
      if (!title) return;
      const funnel = cro.funnels[0];
      const worst = analyse(stepCounts(range(0, 30), funnel)).worst;
      cro.changes.push({ id: newId(8), date: dayKey(Date.now(), tz), title, funnel: funnel.id, step: worst > 0 ? worst : funnel.steps.length - 1 });
      await changed();
    },
    'drop-change': async (b) => {
      if (!(await confirmBox({ title: 'Delete this note?', ok: 'Delete', danger: true }))) return;
      cro.changes = cro.changes.filter((c) => c.id !== b.dataset.id);
      return changed();
    },
  });
  const offs = [
    on(page, 'click', '[data-days]', (b) => {
      state.days = Number(b.dataset.days);
      try { sessionStorage.setItem('kit:ins:days', String(state.days)); } catch {}
      draw();
    }),
    on(page, 'change', '[data-funnel]', (el) => { state.funnel = Number(el.value); draw(); }),
    on(page, 'change', '[data-segment]', (el) => { state.segment = el.value; draw(); }),
    bindModel(page, () => cro, (key) => { saver.touch(); if (key.endsWith('.kind')) draw(); }),
  ];
  return () => offs.forEach((f) => f());
}
