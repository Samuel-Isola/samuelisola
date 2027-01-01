import { html, raw, setHtml, on, pct } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox } from '../core/ui.js';
import { fieldHtml, bindFields, setImageCloud } from '../core/fields.js';
import { selectIn, textIn, bindModel } from '../core/model.js';
import { uploadPhotos } from '../core/photo-ui.js';
import { sitePages, pageName, pageUrl } from '../core/site-look.js';
import { dayKey, num, siteZone, plural, fmt } from '../core/format.js';
import { newId, getPath, sectionFields, isEmpty } from '../../shared/content.js';
import { validateSections } from '../../shared/checks.js';
import { imageUrl } from '../../shared/cloudinary.js';
import { types } from '../../shared/schema.js';
import { cleanTests, estimate, readTest, recentVisits, pageKeyFor, isVariant, MAX_TEXT, GOALS, LIFTS, FIELD_TYPES, DEFAULT_MIN_VISITS, WARN_DAYS, MAX_DAYS, MAX_TESTS, MIN_DAYS } from '../../shared/experiments.js';

const DAY = 86400000;
const OUTCOME = { better: 'Version B did better', worse: 'Version A did better', unsure: 'No clear difference' };
const percent = (v) => `${(v * 100).toFixed(1)}%`;
const weeks = (days) => plural(Math.ceil(days / 7), 'week');
const same = (a, b) => (a && typeof a === 'object' ? a.id === b?.id && a.src === b?.src : String(a ?? '') === String(b ?? ''));

export default async function testsPage(page, ctx) {
  const { store } = ctx;
  const today = () => dayKey(Date.now(), siteZone());
  setHtml(page, html`<div class="sk sk-card"></div><div class="sk sk-row"></div>`);
  const doc = await store.doc('experiments', { fresh: true });
  const since = Math.min(Date.now() - 179 * DAY, ...cleanTests(doc).filter((t) => t.status === 'running').map((t) => t.startedAt - 2 * DAY));
  let [rows, site, last] = await Promise.all([
    store.insights(dayKey(since, siteZone())),
    sitePages(),
    store.lastLive().catch(() => null),
  ]);
  if (!ctx.alive) return;
  let tests = cleanTests(doc);
  ctx.top({ title: 'Tests' });
  setImageCloud(store.kit.cloudinary.cloudName);

  const choices = [];
  for (const [pageKey, def] of Object.entries(store.pageDefs)) {
    for (const { path, field, section } of sectionFields(def)) {
      if (FIELD_TYPES.includes(field.type)) choices.push({ id: `${pageKey}|${path}`, pageKey, path, field, label: `${def.label}: ${section.label}, ${field.label}` });
    }
  }
  const docs = {};
  const needed = new Set([...choices.map((c) => c.pageKey)]);
  await Promise.all([...needed].map(async (k) => { docs[k] = await store.page(k, { fresh: true }); }));
  if (!ctx.alive) return;

  const templates = new Set(Object.values(types).map((t) => t.detail?.template).filter(Boolean));
  const usable = site.pages.filter((p) => p !== '404.html' && !templates.has(p));
  const firstPages = usable.filter((p) => !isVariant(p));
  const secondPages = usable.filter(isVariant);

  const needVisits = store.plan.limits.testVisits ?? DEFAULT_MIN_VISITS;
  const visits = recentVisits(rows, today());
  const buttons = () => {
    const names = new Set(['contact']);
    for (const r of rows.slice(-28)) for (const k of [...Object.keys(r.cta || {}), ...Object.keys(r.presses || {})]) names.add(k);
    return [...names];
  };

  let form = null;
  let formOff = [];
  const blank = () => ({ type: 'ab', what: choices[0]?.id || '', b: choices[0]?.field.type === 'image' ? null : '', pageA: firstPages[0] || '', pageB: secondPages[0] || '', goal: 'lead', button: 'contact', lift: '0.5' });

  const choice = () => choices.find((c) => c.id === form.what);
  const goal = () => ({ kind: form.goal, value: form.goal === 'click' ? form.button : '' });
  const plan = () => {
    const pageKey = form.type === 'split' ? pageKeyFor(form.pageA) : choice()?.pageKey;
    return estimate(rows, today(), { page: pageKey, goal: goal(), lift: Number(form.lift) });
  };

  const show = (v) => {
    if (v && typeof v === 'object') return html`<img class="img-prev is-wide" data-css="--ratio:1.6" src="${imageUrl(store.kit.cloudinary.cloudName, v, { w: 400, h: 250 })}" alt="${v.alt || ''}">`;
    return isEmpty(v) ? html`<span class="muted">(empty)</span>` : html`<span>${v}</span>`;
  };

  function estimateBox() {
    if (form.type === 'split' && !form.pageB) return '';
    const e = plan();
    const impossible = e.days > MAX_DAYS;
    const length = Number.isFinite(e.days) ? weeks(e.days) : 'longer than we can measure';
    return html`
      <div class="notice notice-${impossible || e.days > WARN_DAYS ? 'warn' : 'info'}">${icon(impossible || e.days > WARN_DAYS ? 'alert' : 'clock', 18)}<span>
        <strong>${Number.isFinite(e.days) ? `About ${length}` : 'No visits to that page lately'}</strong>${Number.isFinite(e.days) ? `, or ${num(e.perSide)} visitors for each version.` : '.'}
        ${impossible ? ` A test longer than ${weeks(MAX_DAYS)} can't be started. Pick a busier page, a bigger improvement or something visitors do more often.` : e.days > WARN_DAYS ? ' That is a long wait. Test a bolder change, or make the change and note it under Insights, What changed.' : ''}
        ${e.guessed && Number.isFinite(e.days) ? ' Nobody has done this in the last 28 days, so this is a rough guess.' : ''}
      </span></div>`;
  }

  const startable = () => form && (form.type === 'ab' ? !!choice() : !!form.pageA && !!form.pageB) && plan().days <= MAX_DAYS;

  function formHtml() {
    const c = choice();
    const current = c ? getPath(docs[c.pageKey], c.path) : '';
    const names = buttons();
    return html`<form class="card stack" novalidate autocomplete="off" data-new>
      <h2 class="h2">New test</h2>
      ${selectIn('type', 'What kind', form.type, [['ab', 'Change one thing on a page (A/B)'], ['split', 'Try a second version of a whole page (split)']])}
      ${form.type === 'ab' ? (c ? html`
        ${selectIn('what', 'What to change', form.what, choices.map((x) => [x.id, x.label]))}
        <div class="card card-soft stack"><span class="eyebrow">Version A, on the site now</span>${show(current)}</div>
        ${fieldHtml('b', { ...c.field, label: 'Version B', required: true }, form.b)}
        <p class="help">Make it clearly different. Small changes of a word or two are very hard to measure.</p>` : html`<p class="notice notice-info">${icon('info', 16)}<span>There is no page text to test yet. Ask your site maker.</span></p>`)
      : secondPages.length ? html`
        ${selectIn('pageA', 'Version A: the page you have now', form.pageA, firstPages.map((p) => [p, pageName(p)]))}
        ${selectIn('pageB', 'Version B: the second page', form.pageB, secondPages.map((p) => [p, pageName(p)]), { help: 'Visitors sent to this page see its address change.' })}`
      : html`<p class="notice notice-info">${icon('info', 16)}<span>A split test needs a second version of the page. Ask your site maker to add it with a name ending in -b, such as home-b.html, then publish.</span></p>`}
      ${selectIn('goal', 'Success means a visitor', form.goal, GOALS.map((g) => [g.value, g.label]))}
      ${form.goal === 'click' ? selectIn('button', 'Which button', form.button, names.map((n) => [n, n === 'contact' ? 'Any contact button' : n])) : ''}
      ${form.type === 'split' && form.goal === 'click' && form.button !== 'contact' ? warn('Page B needs the same button with the same words. If it says something else, its taps are not counted.') : ''}
      ${selectIn('lift', 'Smallest improvement worth finding', form.lift, LIFTS.map((l) => [String(l.value), l.label]), { help: 'Bigger improvements need fewer visitors to prove.' })}
      <div data-estimate>${estimateBox()}</div>
      <p class="small muted">Start when no sale, holiday or big advert is about to begin or end, and leave what you are testing alone until it finishes.</p>
      <p class="err-text" data-err role="alert" hidden></p>
      <div class="row-wrap">
        <button type="submit" class="btn btn-primary" data-start ${raw(startable() ? '' : 'disabled')}>${icon('rocket', 16)} Start test</button>
        <button type="button" class="btn" data-act="cancel">Cancel</button>
      </div>
    </form>`;
  }

  const versions = (t, published) => {
    const links = t.type === 'ab'
      ? (() => { const path = site.pages.find((p) => pageKeyFor(p) === t.page) || 'index.html'; return [`${pageUrl(path)}?kitv=a`, `${pageUrl(path)}?kitv=b`]; })()
      : [`${pageUrl(t.pageA)}?kitv=a`, pageUrl(t.pageB)];
    const what = t.type === 'ab' ? [show(t.a), show(t.b)] : [pageName(t.pageA), pageName(t.pageB)];
    return html`<div class="grid2 grid-1m">${['A', 'B'].map((label, i) => html`<div class="card card-soft stack">
      <span class="eyebrow">Version ${label}</span>${what[i]}
      ${published ? html`<div><a class="btn btn-sm" href="${links[i]}" target="_blank" rel="noopener">${icon('external', 14)} See it</a></div>` : ''}</div>`)}</div>`;
  };

  const meter = (label, value, max) => html`<div class="stack-sm"><div class="row between"><span class="small strong">${label}</span><span class="small muted tnum">${num(value)} of ${num(max)} visitors</span></div><div class="meter"><i data-css="--w:${pct(Math.min(value, max), max)}%"></i></div></div>`;
  const warn = (text) => html`<div class="notice notice-warn">${icon('alert', 16)}<span>${text}</span></div>`;
  const changedA = (t, published) => t.type === 'ab' && !same(t.a, getPath((published && docs[t.page]?._live) || docs[t.page], t.field));

  function running(t) {
    const r = readTest(rows, t, today());
    const published = !!last && last.startedAt >= t.startedAt;
    const spoiled = changedA(t, published);
    const shown = r.a.see + r.b.see;
    const quiet = published && !shown && Date.now() - last.startedAt > 2 * DAY;
    const trusted = !spoiled && !r.lopsided && !r.silent;
    const overdue = !r.done && Date.now() - t.startedAt > MAX_DAYS * DAY;
    const gone = t.type === 'split' && site.scanned && [t.pageA, t.pageB].some((p) => !site.pages.includes(p));
    const better = r.done && r.verdict === 'better' && trusted;
    return html`<section class="card stack" aria-labelledby="run-h">
      <div class="row between row-wrap"><h2 class="h2" id="run-h">${t.name}</h2><span class="tag">${r.done ? 'Finished' : 'Running'}</span></div>
      <p class="small muted">Success means: ${GOALS.find((g) => g.value === t.goal.kind)?.label.toLowerCase()}${t.goal.value && t.goal.value !== 'contact' ? ` (${t.goal.value})` : ''}.</p>
      ${!published ? warn('Not on the website yet. Publish to start the test.') : ''}
      ${quiet ? warn('No visitors counted since you published. Look at Insights, Is it counting?, or tell your site maker.') : ''}
      ${spoiled ? warn('The text on the page changed after this test started, so the result can\'t be trusted. Stop it and start a new one.') : ''}
      ${r.lopsided ? warn('One version is getting far more visitors than the other. Counting may be broken, so don\'t act on this test. Tell your site maker.') : ''}
      ${r.silent ? warn(`Version ${r.silent.toUpperCase()} has not recorded a single success while the other has many. It is probably not being counted, so don't act on this test. Check that both versions have the same button or form, or tell your site maker.`) : ''}
      ${gone ? warn('A page in this test is no longer on the website, so nothing is being tested. Stop the test.') : ''}
      ${overdue ? warn(`This test has run for more than ${weeks(MAX_DAYS)} without enough visitors. Stop it and try a bolder change or a busier page.`) : ''}
      ${versions(t, published)}
      ${r.done ? html`
        <div class="kpis">${['a', 'b'].map((s) => html`<div class="kpi"><span class="tiny muted">Version ${s.toUpperCase()}</span><span class="kpi-n">${percent(r[s].see ? r[s].win / r[s].see : 0)}</span><span class="kpi-d muted">${num(r[s].win)} of ${num(r[s].see)} visitors</span></div>`)}</div>
        ${trusted ? html`<div class="notice notice-info">${icon('target', 18)}<span><strong>${OUTCOME[r.verdict]}.</strong> ${r.verdict === 'better' ? `The gap is unlikely to be luck.${t.type === 'split' ? ' Ask your site maker to make page B your main page.' : ''}` : r.verdict === 'worse' ? 'The gap is unlikely to be luck. Keep what you had.' : r.few ? 'Too few people did it to tell the versions apart.' : 'The difference could easily be chance. A bolder change is more likely to show one.'}</span></div>` : ''}
        ${trusted ? html`<p class="tiny muted">Visits are counted on your public website, so they can be faked. If a number looks odd, compare it with the messages and calls you actually got.</p>` : ''}
        <p class="tiny muted">Counted over the ${num(r.days)} days it took to reach the target. Visits after that don't change the result.</p>
        <div class="row-wrap">
          ${better && t.type === 'ab' ? html`<button type="button" class="btn btn-primary" data-act="use-b">${icon('check', 16)} Use version B</button>` : ''}
          <button type="button" class="btn" data-act="finish">${better && t.type === 'ab' ? 'Keep version A' : 'End test'}</button>
        </div>`
      : html`
        ${meter('Version A', r.a.see, t.target)}
        ${meter('Version B', r.b.see, t.target)}
        <p class="small muted">${r.days ? `Day ${num(r.days)}. ` : ''}The result appears once both versions reach their target, and not before day ${MIN_DAYS}. Showing a leader earlier would mislead you.</p>
        <div><button type="button" class="btn" data-act="stop">${icon('x', 16)} Stop test</button></div>`}
    </section>`;
  }

  function past() {
    const list = tests.filter((t) => t.status !== 'running');
    if (!list.length) return '';
    return html`<h2 class="eyebrow">Earlier tests</h2><div class="list">${list.map((t) => html`<div class="li li-tall">
      ${icon(t.ended === 'early' ? 'x' : 'check')}
      <span class="li-main"><span class="li-title">${t.name}</span><span class="li-sub">${t.ended === 'early' ? 'Stopped early, no result' : OUTCOME[t.outcome] || 'Ended'}${t.ended === 'b' ? ' · version B kept' : t.ended === 'a' ? ' · version A kept' : ''}${t.stoppedOn ? ` · ${new Date(`${t.stoppedOn}T12:00:00Z`).toLocaleDateString(fmt().locale, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</span></span>
    </div>`)}</div>`;
  }

  function locked() {
    return html`<section class="card stack">
      <div class="row">${icon('lock', 22)}<h2 class="h2">Tests open at ${num(needVisits)} visits in 28 days</h2></div>
      <div class="meter"><i data-css="--w:${pct(Math.min(visits, needVisits), needVisits)}%"></i></div>
      <p class="small">You had ${num(visits)} in the last 28 days. With fewer visitors, a test can't tell a real difference from luck.</p>
      <p class="small muted">Until then, change one thing at a time and note it under Insights, What changed.</p>
      <div><a class="btn" href="#/insights/changes">Open What changed</a></div>
    </section>`;
  }

  function draw() {
    formOff.forEach((f) => f());
    formOff = [];
    const run = tests.find((t) => t.status === 'running');
    setHtml(page, html`
      <p class="small muted">Show two versions to real visitors, half each, and see which one does better. One test runs at a time.</p>
      ${run ? running(run) : visits < needVisits ? locked() : form ? formHtml() : html`<div class="card empty">${icon('target', 28)}<p>No test is running.</p><button type="button" class="btn btn-primary" data-act="new">${icon('plus', 16)} New test</button></div>`}
      ${past()}`);
    const el = page.querySelector('[data-new]');
    if (el) wire(el);
  }

  const redrawEstimate = () => {
    const box = page.querySelector('[data-estimate]');
    if (box) setHtml(box, estimateBox());
    const start = page.querySelector('[data-start]');
    if (start) start.disabled = !startable();
  };

  function wire(el) {
    const c = choice();
    if (form.type === 'ab' && c) {
      formOff.push(bindFields(el, { b: { ...c.field, label: 'Version B' } }, {
        get: () => form.b,
        set: (_, v) => { form.b = v; },
        upload: async (file, f, say) => {
          const { done, failed } = await uploadPhotos(store, [file], { prep: { ratio: f.ratio }, onState: (_, t) => say(t) });
          if (failed.length) throw new Error(failed[0].message || 'Upload failed');
          return done[0];
        },
      }));
    }
    formOff.push(bindModel(el, () => form, (key) => {
      if (key === 'what') form.b = choice()?.field.type === 'image' ? null : '';
      if (key === 'pageA' && form.pageB === form.pageA) form.pageB = '';
      if (['type', 'what', 'goal', 'button', 'pageA'].includes(key)) draw();
      else redrawEstimate();
    }));
    const submit = (ev) => { ev.preventDefault(); start().catch((e) => toast(e.message, { tone: 'bad' })); };
    el.addEventListener('submit', submit);
    formOff.push(() => el.removeEventListener('submit', submit));
  }

  const save = async (change) => {
    const next = change(cleanTests(await store.doc('experiments', { fresh: true }))).slice(0, MAX_TESTS);
    await store.saveDoc('experiments', { tests: next });
    tests = cleanTests({ tests: next });
  };

  async function start() {
    if (!startable()) return;
    const err = page.querySelector('[data-err]');
    const fail = (message) => { err.textContent = message; err.hidden = false; };
    const e = plan();
    const test = { id: newId(8), type: form.type, status: 'running', goal: goal(), lift: Number(form.lift), target: e.perSide, startedAt: Date.now(), stoppedOn: '', ended: '', outcome: '' };
    if (form.type === 'ab') {
      const c = choice();
      const a = getPath(docs[c.pageKey], c.path) ?? '';
      if (isEmpty(form.b)) return fail('Write version B first.');
      if (same(a, form.b)) return fail('Version B is the same as what is on the site now.');
      if ([a, form.b].some((v) => typeof v === 'string' && v.length > MAX_TEXT)) return fail('This text is too long to test.');
      const [sKey, fKey] = c.path.split('.');
      const problem = validateSections({ sections: { [sKey]: { fields: { [fKey]: c.field } } } }, { [sKey]: { [fKey]: form.b } })[0];
      if (problem) return fail(problem.message);
      Object.assign(test, { name: `${c.field.label} on ${store.pageDefs[c.pageKey].label}`, page: c.pageKey, field: c.path, a, b: form.b });
    } else {
      Object.assign(test, { name: `${pageName(form.pageB)} against ${pageName(form.pageA)}`, pageA: form.pageA, pageB: form.pageB });
    }
    if (!(await confirmBox({ title: 'Start this test?', body: `After you publish, half of your visitors see version B. It should take about ${weeks(e.days)}.`, ok: 'Start test' }))) return;
    let taken = false;
    await save((now) => (taken = now.some((t) => t.status === 'running')) ? now : [test, ...now]);
    form = null;
    toast(taken ? 'Another test was started while you were here, so this one was not saved.' : 'Test saved. Publish to start it.', taken ? { tone: 'bad' } : undefined);
    draw();
  }

  const current = () => {
    const t = tests.find((x) => x.status === 'running');
    const r = readTest(rows, t, today());
    const published = !!last && last.startedAt >= t.startedAt;
    return { t, r, trusted: !r.lopsided && !r.silent && !changedA(t, published) };
  };

  const end = async (ended, outcome) => {
    const id = tests.find((t) => t.status === 'running')?.id;
    await save((now) => now.map((t) => (t.id === id ? { ...t, status: 'stopped', stoppedOn: today(), ended, outcome } : t)));
    draw();
  };

  draw();
  ctx.act({
    new: () => { form = blank(); draw(); },
    cancel: () => { form = null; draw(); },
    stop: async () => {
      if (!(await confirmBox({ title: 'Stop before it finishes?', body: 'There will be no winner. Publish afterwards so everyone sees version A again.', ok: 'Stop test', danger: true }))) return;
      await end('early', '');
      toast('Stopped. Publish to take it off the website.');
    },
    finish: async () => {
      const { t, r, trusted } = current();
      await end(t.type === 'ab' ? 'a' : '', trusted ? r.verdict : '');
      toast(t.type === 'split' ? 'Test ended. Publish to stop sending visitors to page B.' : 'Test ended. Publish so everyone sees version A.');
    },
    'use-b': async () => {
      const { t, r, trusted } = current();
      if (!r.done || r.verdict !== 'better' || !trusted || t.type !== 'ab') return;
      if (!(await confirmBox({ title: 'Use version B for everyone?', body: 'It replaces the text in Page text. Publish to put it on the website.', ok: 'Use version B' }))) return;
      await store.savePage(t.page, { [t.field]: t.b });
      docs[t.page] = await store.page(t.page, { fresh: true });
      await end('b', r.verdict);
      toast('Version B saved. Publish to show it to everyone.');
    },
  });
  const off = store.on(async (what) => {
    if (what !== 'published') return;
    last = await store.lastLive().catch(() => last);
    for (const k of needed) docs[k] = await store.page(k, { fresh: true }).catch(() => docs[k]);
    if (ctx.alive) draw();
  });
  return () => { off(); formOff.forEach((f) => f()); };
}
