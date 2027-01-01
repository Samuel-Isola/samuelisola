import { html, setHtml, on, pct } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox } from '../core/ui.js';
import { autosave, bindModel, SAVED_SLOT, textIn, selectIn, toggleIn } from '../core/model.js';
import { num, dayKey, dateShort } from '../core/format.js';
import { newId } from '../../shared/content.js';
import { sumPath } from '../../shared/cro.js';
import { PRESETS, QUESTION_KINDS, SURVEY_TRIGGERS, SURVEY_LIMITS, MIN_ANSWERS, cleanSurvey, cleanSurveys, surveyProblems, surveyResults } from '../../shared/surveys.js';

const DAY = 86400000;
const RANGE = 90;
const lines = (v) => String(v || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, SURVEY_LIMITS.options);
const whenText = (s) => ({ exit: 'When they are about to leave', scroll: `After scrolling ${s.trigger.value}%`, delay: `After ${s.trigger.value} seconds`, click: 'When a button is tapped' })[s.trigger.on];
const toDraft = (s) => ({ ...s, trigger: { ...s.trigger }, pagesText: s.pages.join(', '), questions: s.questions.map((q) => ({ ...q, optionsText: q.options.map((o) => o.label).join('\n') })) });
const fromDraft = (d, before, first) => cleanSurvey({
  ...d,
  pages: String(d.pagesText || '').split(/[\s,]+/).filter(Boolean),
  questions: d.questions.map((q) => {
    const old = [first, before].flatMap((s) => s.questions.find((x) => x.id === q.id)?.options || []);
    return { ...q, options: q.kind === 'one' ? lines(q.optionsText).map((label) => old.find((o) => o.label === label) || { id: newId(), label }) : [] };
  }),
});

export default async function questions(page, ctx) {
  const { store } = ctx;
  setHtml(page, html`<div class="sk sk-card"></div>`);
  const [doc] = await Promise.all([store.doc('surveys', { fresh: true })]);
  if (!ctx.alive) return;
  let items = cleanSurveys(doc).items;
  const write = () => store.saveDoc('surveys', { items });
  const [id, sub] = ctx.params;

  if (id && !items.some((s) => s.id === id)) {
    setHtml(page, html`<div class="card empty"><p class="h2">Those questions are gone</p><a class="btn" href="#/questions">All questions</a></div>`);
    return;
  }
  if (id && sub !== 'answers') return editor(page, ctx, { items, id, write });

  const tz = store.settings.timezone;
  const from = Date.now() - RANGE * DAY;
  const [records, rows] = await Promise.all([
    store.answers(from).catch(() => []),
    ctx.access.can('insights') ? store.insights(dayKey(from, tz)).catch(() => []) : [],
  ]);
  if (!ctx.alive) return;
  if (id) return results(page, ctx, { survey: items.find((s) => s.id === id), records, rows, tz });
  return list(page, ctx, { items, write, records, rows });
}

function list(page, ctx, { items, write, records, rows }) {
  ctx.top({ title: 'Questions' });
  let all = items;
  const draw = () => setHtml(page, html`
    <p class="small muted">Ask visitors a short question and find out why they hesitate. Turn one on, then publish.</p>
    ${all.length ? html`<div class="list">${all.map((s) => {
      const answered = surveyResults(s, records).answered;
      const shown = sumPath(rows, ['ask', s.id, 'show']);
      return html`<div class="li li-tall">
        <a class="li-link" href="#/questions/${s.id}/answers">
          <span class="li-main"><span class="li-title">${s.name}</span><span class="li-sub">${num(answered)} ${answered === 1 ? 'answer' : 'answers'} · ${whenText(s)}</span></span>
        </a>
        <a class="icon-btn" href="#/questions/${s.id}" aria-label="Edit ${s.name}">${icon('edit', 18)}</a>
        <label class="switch switch-sm" title="On or off"><input type="checkbox" role="switch" data-on="${s.id}" ${s.on ? 'checked' : ''} aria-label="${s.name} on"><span class="switch-ui"></span></label>
      </div>`;
    })}</div>` : ''}
    ${all.length < SURVEY_LIMITS.items ? html`<section class="card stack"><h2 class="h2">Add questions</h2>
      ${Object.entries(PRESETS).map(([key, p]) => html`<div class="stack-sm"><button type="button" class="btn btn-block" data-act="add" data-preset="${key}">${p.label}</button><p class="tiny muted">${p.why}</p></div>`)}
      <button type="button" class="btn btn-block btn-ghost" data-act="add" data-preset="">${icon('plus', 16)} Write my own</button>
    </section>` : ''}`);

  const offSwitch = on(page, 'change', '[data-on]', async (input) => {
    const s = all.find((x) => x.id === input.dataset.on);
    const next = { ...s, on: input.checked };
    const problem = next.on ? surveyProblems([next])[0] : '';
    if (problem) { input.checked = false; return toast(problem, { tone: 'bad' }); }
    all = all.map((x) => (x.id === s.id ? next : x));
    items.splice(0, items.length, ...all);
    try {
      await write();
      toast(next.on ? 'Switched on. Publish to show it.' : 'Switched off. Publish to remove it.');
    } catch (e) {
      all = all.map((x) => (x.id === s.id ? s : x));
      items.splice(0, items.length, ...all);
      input.checked = s.on;
      toast(e.message, { tone: 'bad' });
    }
  });

  ctx.act({
    add: async (b) => {
      const key = b.dataset.preset;
      const preset = PRESETS[key];
      const base = preset ? structuredClone(preset.survey) : { name: 'My questions', trigger: { on: 'exit', value: 50 }, questions: [{ id: newId(), text: '', kind: 'one', options: [] }] };
      const made = cleanSurvey({ ...base, id: newId(), preset: preset ? key : '', on: false });
      items.push(made);
      all = [...items];
      await write();
      ctx.nav(`#/questions/${made.id}`);
    },
  });

  draw();
  return offSwitch;
}

function editor(page, ctx, { items, id, write }) {
  let survey = items.find((s) => s.id === id);
  const first = survey;
  let draft = toDraft(survey);
  const saver = autosave(ctx, write);
  ctx.top({ title: survey.name, back: '#/questions', actions: SAVED_SLOT });

  const keep = () => {
    survey = fromDraft(draft, survey, first);
    items.splice(items.findIndex((s) => s.id === id), 1, survey);
    saver.touch();
  };

  const draw = () => setHtml(page, html`
    <section class="card stack">
      ${textIn('name', 'Name (only you see this)', draft.name, { max: 60 })}
      ${toggleIn('on', 'Show it on the website', draft.on, 'Takes effect when you publish.')}
    </section>
    ${draft.questions.map((q, i) => html`<section class="card stack">
      <div class="row between"><h2 class="h2">Question ${i + 1}</h2>${draft.questions.length > 1 ? html`<button type="button" class="icon-btn" data-act="drop-q" data-i="${i}" aria-label="Remove question ${i + 1}">${icon('trash', 16)}</button>` : ''}</div>
      ${textIn(`questions.${i}.text`, 'Question', q.text, { max: 120 })}
      ${selectIn(`questions.${i}.kind`, 'How they answer', q.kind, QUESTION_KINDS.map((k) => [k.value, k.label]))}
      ${q.kind === 'one' ? textIn(`questions.${i}.optionsText`, 'Answers, one on each line', q.optionsText, { area: 5, help: `Up to ${SURVEY_LIMITS.options}. If you reword an answer, its count starts again.` }) : ''}
      ${draft.questions.length > 1 ? toggleIn(`questions.${i}.optional`, 'They can skip this one', q.optional === true) : ''}
    </section>`)}
    ${draft.questions.length < SURVEY_LIMITS.questions ? html`<div class="stack-sm"><button type="button" class="btn btn-block" data-act="add-q">${icon('plus', 16)} Add a question</button><p class="tiny muted">Every extra question loses some people. One or two is best.</p></div>` : ''}
    <section class="card stack"><h2 class="h2">When it shows</h2>
      ${selectIn('trigger.on', 'Show it', draft.trigger.on, SURVEY_TRIGGERS.map((t) => [t.value, t.label]))}
      ${draft.trigger.on === 'scroll' ? textIn('trigger.value', 'How far down the page, in percent', draft.trigger.value, { type: 'number', num: true }) : ''}
      ${draft.trigger.on === 'delay' ? textIn('trigger.value', 'Seconds', draft.trigger.value, { type: 'number', num: true }) : ''}
      ${draft.trigger.on === 'click' ? textIn('selector', 'Button name', draft.selector, { max: 40, help: 'Your site maker adds data-ask="this name" to the button.' }) : ''}
      ${textIn('pagesText', 'Only on these pages', draft.pagesText, { help: 'Page names such as home, with commas between. Leave empty for every page.' })}
      ${toggleIn('skipContacted', 'Skip people who already got in touch', draft.skipContacted)}
      ${textIn('thanks', 'Thank you message', draft.thanks, { max: 120 })}
      <p class="tiny muted">Each visitor sees it at most once in 30 days.</p>
    </section>
    <a class="btn" href="#/questions/${id}/answers">${icon('chart', 16)} See answers</a>
    <button type="button" class="btn btn-danger" data-act="remove">${icon('trash', 16)} Delete</button>`);

  const offModel = bindModel(page, () => draft, (key) => {
    keep();
    if (key === 'on' && draft.on) {
      const problem = surveyProblems([survey])[0];
      if (problem) toast(problem, { tone: 'bad' });
    }
    if (key === 'trigger.on' || key.endsWith('.kind')) { draft = toDraft(survey); draw(); }
  });

  ctx.act({
    'add-q': () => {
      draft.questions.push({ id: newId(), text: '', kind: 'one', optionsText: '', options: [], optional: false });
      keep();
      draw();
    },
    'drop-q': (b) => {
      draft.questions.splice(Number(b.dataset.i), 1);
      keep();
      draw();
    },
    remove: async () => {
      if (!(await confirmBox({ title: 'Delete these questions?', body: 'Publish afterwards to take them off the website.', ok: 'Delete', danger: true }))) return;
      const at = items.findIndex((s) => s.id === id);
      if (at < 0) return;
      items.splice(at, 1);
      saver.touch();
      await saver.flush();
      ctx.nav('#/questions');
    },
  });

  draw();
  return offModel;
}

function results(page, ctx, { survey, records, rows, tz }) {
  ctx.top({ title: survey.name, back: '#/questions' });
  let mine = records.filter((r) => r.survey === survey.id);
  const tips = PRESETS[survey.preset]?.tips || {};

  const draw = () => {
    const r = surveyResults(survey, mine);
    const shown = sumPath(rows, ['ask', survey.id, 'show']);
    setHtml(page, html`
      <div class="kpis"><div class="kpi"><span class="tiny muted">Saw it</span><span class="kpi-n">${num(shown)}</span></div><div class="kpi"><span class="tiny muted">Answered</span><span class="kpi-n">${num(r.answered)}</span></div></div>
      ${r.answered < MIN_ANSWERS ? html`<div class="notice notice-info">${icon('info', 18)}<span>Fewer than ${MIN_ANSWERS} answers so far. Read them, but don't rebuild your page on them yet.</span></div>` : ''}
      ${r.questions.map((q) => {
        if (q.kind === 'text') {
          return html`<section class="card stack"><h2 class="h2">${q.text}</h2>${q.said.length
            ? q.said.map((a) => html`<div><p>${a.text}</p><p class="tiny muted">${dateShort(a.at, tz)}${a.page ? ` · ${a.page}` : ''}</p></div>`)
            : html`<p class="small muted">Nothing typed yet.</p>`}</section>`;
        }
        const top = q.options[0];
        return html`<section class="card stack"><h2 class="h2">${q.text}</h2>
          ${q.options.map((o) => html`<div class="stack-sm"><div class="row between"><span class="small">${o.label}</span><span class="small muted tnum">${num(o.n)} · ${pct(o.n, q.total)}%</span></div><div class="meter"><i data-css="--w:${pct(o.n, q.total)}%"></i></div></div>`)}
          ${top?.n && tips[top.id] && r.answered >= MIN_ANSWERS ? html`<div class="notice notice-ok">${icon('sparkle', 18)}<span><strong>Try this:</strong> ${tips[top.id]}</span></div>` : ''}
        </section>`;
      })}
      <p class="tiny muted">Answers from the last ${RANGE} days. Only some visitors answer, so treat this as clues, not a verdict.</p>
      <a class="btn" href="#/questions/${survey.id}">${icon('edit', 16)} Edit the questions</a>
      ${mine.length ? html`<button type="button" class="btn btn-ghost" data-act="clear">${icon('trash', 16)} Delete these answers</button>` : ''}`);
  };

  ctx.act({
    clear: async () => {
      if (!(await confirmBox({ title: 'Delete these answers?', body: 'This cannot be undone.', ok: 'Delete', danger: true }))) return;
      await ctx.store.removeAnswers(mine.map((r) => r.id));
      mine = [];
      draw();
    },
  });

  draw();
}
