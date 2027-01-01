import { html, setHtml, on } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox, askText, copyText } from '../core/ui.js';
import { autosave, bindModel, SAVED_SLOT, textIn, selectIn, toggleIn, dateTimeIn, moreBox, keepOpen } from '../core/model.js';
import { dateShort } from '../core/format.js';
import { newId } from '../../shared/content.js';
import { safeId, clip } from '../../shared/safe.js';
import { BUILTIN_FORMS, QUESTION_KINDS, FORM_LIMITS, cleanGate, gateState, cleanApplication, starterApplication, applicationProblems, splitOptions } from '../../shared/forms.js';

const pill = (gate) => {
  const s = gateState(gate);
  if (s === 'open') return gate.closes ? html`<span class="pill s-ready">Open until ${dateShort(gate.closes)}</span>` : html`<span class="pill s-live">Open</span>`;
  if (s === 'soon') return html`<span class="pill s-ready">Opens ${dateShort(gate.opens)}</span>`;
  return html`<span class="pill s-sold">Closed</span>`;
};

const gateFields = (prefix, g, { limit = true } = {}) => html`
  ${toggleIn(`${prefix}open`, 'Taking new messages', g.open !== false, 'Turn off to close the form without removing it.')}
  <div class="grid2 grid-1m">${dateTimeIn(`${prefix}opens`, 'Opens on', g.opens)}${dateTimeIn(`${prefix}closes`, 'Closes on', g.closes)}</div>
  ${limit ? textIn(`${prefix}limit`, 'Stop after this many (0 means no limit)', g.limit || 0, { type: 'number', num: true }) : ''}
  ${textIn(`${prefix}closedMessage`, 'What people see when it is closed', g.closedMessage, { max: 200, placeholder: 'This form is closed for now.' })}
  ${textIn(`${prefix}success`, 'Message after sending', g.success, { max: 200, placeholder: 'Thanks. We will reply soon.' })}
  ${textIn(`${prefix}redirect`, 'Then send them to (optional)', g.redirect, { max: 500, placeholder: '/thank-you or https://…' })}`;

const keepApp = (a) => ({
  ...cleanApplication(a),
  title: clip(a.title, 80),
  redirect: clip(a.redirect, 500),
  sections: (a.sections || []).map((s) => ({
    title: clip(s.title, 80),
    questions: s.questions.map((q) => ({
      id: q.id,
      label: clip(q.label, 120),
      kind: q.kind,
      required: q.required === true,
      help: clip(q.help, 160),
      ...(q.kind === 'choice' || q.kind === 'multi' ? { options: splitOptions(q.options) } : {}),
      ...(q.kind === 'consent' ? { text: String(q.text || '').slice(0, 600) } : {}),
    })),
  })),
});

export default async function formsPage(page, ctx) {
  const { store, access } = ctx;
  setHtml(page, html`<div class="sk sk-card"></div>`);
  const saved = await store.doc('forms', { fresh: true });
  if (!ctx.alive) return;
  const forms = {};
  for (const key of Object.keys(BUILTIN_FORMS)) forms[key] = cleanGate(saved.forms?.[key] || {});
  const applications = structuredClone(saved.applications || []);
  const write = () => store.saveDoc('forms', {
    forms: Object.fromEntries(Object.entries(forms).map(([k, g]) => [k, cleanGate(g)])),
    applications: applications.map(keepApp),
  });

  const id = ctx.params[0];
  if (id) return editor(page, ctx, { applications, write, id });

  ctx.top({ title: 'Forms', actions: SAVED_SLOT });
  const saver = autosave(ctx, write);
  const draw = () => {
    const restore = keepOpen(page);
    setHtml(page, html`
      <section class="stack-sm">
        <div class="row between row-wrap"><h2 class="eyebrow">Application forms</h2><button type="button" class="btn btn-primary btn-sm" data-act="new-app">${icon('plus', 16)} New form</button></div>
        ${applications.length ? html`<div class="list">${applications.map((a) => html`<a class="li li-tall" href="#/forms/${a.id}">
          ${icon('file')}<span class="li-main"><span class="li-title">${a.title || 'Untitled form'}</span><span class="li-sub">/apply/${a.id}/</span></span>${pill(cleanGate(a))}</a>`)}</div>`
          : html`<div class="card empty">${icon('file', 28)}<p>For admissions, job or vendor applications, bookings: your own questions, on their own page. Answers land in the Inbox, where you can move each one from New to Accepted.</p></div>`}
      </section>
      <section class="stack-sm">
        <h2 class="eyebrow">Forms already on your website</h2>
        ${Object.entries(BUILTIN_FORMS).map(([key, label]) => html`<details class="card more" data-more="${key}">
          <summary><span class="h3 grow">${label}</span><span data-pill="${key}">${pill(cleanGate(forms[key]))}</span></summary>
          <div class="stack">${gateFields(`${key}.`, forms[key])}</div>
        </details>`)}
        <p class="tiny muted">Closing and deadlines take effect at once. New messages shown to visitors appear after you publish.</p>
      </section>`);
    restore();
  };
  draw();

  const off = bindModel(page, () => forms, () => {
    saver.touch();
    for (const key of Object.keys(BUILTIN_FORMS)) setHtml(page.querySelector(`[data-pill="${key}"]`), pill(cleanGate(forms[key])));
  });
  ctx.act({
    'new-app': async () => {
      if (applications.length >= FORM_LIMITS.apps) return toast(`You have ${FORM_LIMITS.apps} application forms. Delete one first.`, { tone: 'bad' });
      const name = await askText({ title: 'New application form', label: 'What is it for?', placeholder: '2027 admissions', ok: 'Create' });
      if (!name) return;
      let base = safeId(name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)) || 'form';
      let newKey = base;
      for (let n = 2; applications.some((a) => a.id === newKey) || Object.hasOwn(BUILTIN_FORMS, newKey); n++) newKey = `${base}-${n}`;
      applications.push({ ...starterApplication(newKey), title: clip(name, 80) });
      await write();
      ctx.nav(`#/forms/${newKey}`);
    },
  });
  return off;
}

async function editor(page, ctx, { applications, write, id }) {
  const { store } = ctx;
  const app = applications.find((a) => a.id === id);
  if (!app) {
    setHtml(page, html`<div class="card empty"><p class="h2">That form is gone</p><a class="btn" href="#/forms">All forms</a></div>`);
    return;
  }
  app.sections ||= [];
  for (const s of app.sections) for (const q of s.questions) if (Array.isArray(q.options)) q.options = q.options.join('\n');
  ctx.top({ title: app.title || 'Form', back: '#/forms', actions: SAVED_SLOT });
  const saver = autosave(ctx, write);
  const link = () => `${String(store.settings.url || '').replace(/\/$/, '')}/apply/${app.id}/`;

  const problems = () => {
    const list = applicationProblems([cleanApplication(app)]);
    return list.length ? html`<div class="notice notice-warn">${icon('alert', 18)}<span>${list[0]}</span></div>` : '';
  };

  const question = (q, si, qi, count) => html`<div class="q-card">
    <div class="row between"><span class="tiny muted">Question ${qi + 1}</span><span class="row">
      <button type="button" class="icon-btn icon-sm" data-act="q-up" data-s="${si}" data-q="${qi}" aria-label="Move up" ${qi === 0 ? 'disabled' : ''}>${icon('up', 16)}</button>
      <button type="button" class="icon-btn icon-sm" data-act="q-down" data-s="${si}" data-q="${qi}" aria-label="Move down" ${qi === count - 1 ? 'disabled' : ''}>${icon('down', 16)}</button>
      <button type="button" class="icon-btn icon-sm" data-act="q-remove" data-s="${si}" data-q="${qi}" aria-label="Remove question">${icon('trash', 16)}</button></span></div>
    ${textIn(`sections.${si}.questions.${qi}.label`, 'Question', q.label, { max: 120 })}
    <div class="grid2 grid-1m">${selectIn(`sections.${si}.questions.${qi}.kind`, 'Answer type', q.kind, QUESTION_KINDS)}
      ${textIn(`sections.${si}.questions.${qi}.help`, 'Hint (optional)', q.help, { max: 160 })}</div>
    ${q.kind === 'choice' || q.kind === 'multi' ? textIn(`sections.${si}.questions.${qi}.options`, 'Choices, one per line', q.options, { area: 4 }) : ''}
    ${q.kind === 'consent' ? textIn(`sections.${si}.questions.${qi}.text`, 'What they are agreeing to', q.text, { area: 3, max: 600 }) : ''}
    ${toggleIn(`sections.${si}.questions.${qi}.required`, 'Must be answered', q.required === true)}
  </div>`;

  const draw = () => {
    const restore = keepOpen(page);
    setHtml(page, html`
      <div class="stack narrow">
        <div data-problems>${problems()}</div>
        <section class="card stack">
          ${textIn('title', 'Title', app.title, { max: 80 })}
          ${textIn('intro', 'Short introduction', app.intro, { max: 600, area: 3, help: 'Say what it is for and how long it takes. People finish forms when they know what to expect.' })}
          ${textIn('button', 'Words on the send button', app.button, { max: 40, placeholder: 'Send application' })}
        </section>
        ${app.sections.map((s, si) => html`<section class="card stack">
          <div class="row">
            <div class="grow">${textIn(`sections.${si}.title`, `Step ${si + 1} heading`, s.title, { max: 80, placeholder: 'About you' })}</div>
            ${app.sections.length > 1 ? html`<button type="button" class="icon-btn" data-act="s-remove" data-s="${si}" aria-label="Remove step">${icon('trash', 18)}</button>` : ''}
          </div>
          ${s.questions.map((q, qi) => question(q, si, qi, s.questions.length))}
          <div><button type="button" class="btn btn-sm" data-act="q-add" data-s="${si}">${icon('plus', 16)} Add question</button></div>
        </section>`)}
        ${app.sections.length < FORM_LIMITS.sections ? html`<div><button type="button" class="btn" data-act="s-add">${icon('plus', 16)} Add a step</button></div>` : ''}
        ${moreBox('Opening, closing and after sending', gateFields('', app), { id: 'gate' })}
        <section class="card stack">
          <h2 class="h2">Where people find it</h2>
          <p class="small">After you publish, it has its own page:</p>
          <div class="row-wrap"><code class="small clip">${link()}</code><button type="button" class="btn btn-sm" data-act="copy-link">${icon('copy', 16)} Copy link</button></div>
          <div class="row-wrap"><button type="button" class="btn btn-sm" data-act="try">${icon('eye', 16)} Try it now</button></div>
          ${moreBox('For your site maker', html`<p class="tiny muted">To place the form inside a page instead, add this where it should appear:</p><code class="small">&lt;div data-kit-application="${app.id}"&gt;&lt;/div&gt;</code>`, { id: 'embed' })}
        </section>
        <div><button type="button" class="btn btn-sm btn-ghost btn-danger" data-act="remove">${icon('trash', 16)} Delete form</button></div>
      </div>`);
    restore();
  };
  draw();

  const off = bindModel(page, () => app, (key) => {
    saver.touch();
    if (key.endsWith('.kind')) draw();
    else setHtml(page.querySelector('[data-problems]'), problems());
  });
  const changed = () => { saver.touch(); draw(); };
  const move = (b, by) => {
    const list = app.sections[Number(b.dataset.s)].questions;
    const i = Number(b.dataset.q);
    const [q] = list.splice(i, 1);
    list.splice(i + by, 0, q);
    changed();
  };
  const count = () => app.sections.reduce((n, s) => n + s.questions.length, 0);
  const blank = () => ({ id: `q_${newId(8)}`, label: '', kind: 'short', required: false, help: '' });

  ctx.act({
    'q-add': (b) => {
      if (count() >= FORM_LIMITS.questions) return toast(`A form can have ${FORM_LIMITS.questions} questions. Shorter forms get finished more.`, { tone: 'bad' });
      app.sections[Number(b.dataset.s)].questions.push(blank());
      changed();
    },
    'q-up': (b) => move(b, -1),
    'q-down': (b) => move(b, 1),
    'q-remove': (b) => { app.sections[Number(b.dataset.s)].questions.splice(Number(b.dataset.q), 1); changed(); },
    's-add': () => { app.sections.push({ title: '', questions: [blank()] }); changed(); },
    's-remove': async (b) => {
      if (!(await confirmBox({ title: 'Remove this step and its questions?', ok: 'Remove', danger: true }))) return;
      app.sections.splice(Number(b.dataset.s), 1);
      changed();
    },
    'copy-link': async () => { if (await copyText(link())) toast('Link copied.'); },
    try: async () => { await saver.flush(); ctx.nav(`#/preview?apply=${app.id}`); },
    remove: async () => {
      if (!(await confirmBox({ title: `Delete ${app.title || 'this form'}?`, body: 'Its page leaves the website at the next publish. Answers already in your Inbox stay.', ok: 'Delete', danger: true }))) return;
      const at = applications.indexOf(app);
      if (at < 0) return;
      applications.splice(at, 1);
      await write();
      ctx.guard(async () => true);
      ctx.nav('#/forms');
    },
  });
  return off;
}
