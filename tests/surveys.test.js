import { test } from 'node:test';
import assert from 'node:assert/strict';
import { env, docs, reset, post, calls } from './_mock.js';
import answer, { resetAnswerLimits, PER_SENDER, PER_DAY } from '../server/handlers/answer.js';
import track, { resetTrackCache } from '../server/handlers/track.js';
import { PRESETS, SURVEY_LIMITS, cleanSurvey, cleanSurveys, surveyProblems, readSurveyAnswers, surveyResults } from '../shared/surveys.js';
import { prepareContent } from '../shared/publish-check.js';
import { addRuntime } from '../scripts/_site-extras.js';
import { buildRules } from '../scripts/rules.js';
import { loadPlan, loadSettings } from '../server/core.js';
import { defaultPlan } from '../shared/plans.js';
import kit from '../shared/site.config.js';

const site = 'https://perfect-fit.pages.dev';
const stopped = { ...PRESETS.stopped.survey, id: 'stopped', preset: 'stopped', on: true };

test('questions: odd saved data is tidied, never thrown', () => {
  for (const junk of [null, 5, 'x', [], {}, { items: 'x' }, { items: [null, 1, 'a', {}, { questions: 'x', trigger: 7, pages: 3 }] }]) {
    assert.doesNotThrow(() => cleanSurveys(junk));
    assert.doesNotThrow(() => surveyProblems(junk?.items));
    for (const s of cleanSurveys(junk).items) assert.doesNotThrow(() => surveyResults(s, [null, 5, { answers: 7 }, { survey: s.id, answers: null }]));
  }
  const s = cleanSurvey({ id: '__proto__', preset: 'constructor', trigger: { on: 'x', value: 1e9 }, selector: 'a"><b', pages: ['../x', {}], questions: [{ id: 'a', options: [{ id: 'o', label: 1 }, null, { id: 'o', label: 'again' }] }, { id: 'a' }] });
  assert.equal(s.preset, '');
  assert.equal(s.trigger.on, 'exit');
  assert.ok(s.trigger.value <= 600);
  assert.match(s.selector, /^[A-Za-z0-9_-]*$/);
  assert.equal(s.questions.length, 1);
  assert.equal(cleanSurveys({ items: Array(20).fill(stopped) }).items.length, SURVEY_LIMITS.items);
});

test('questions: every ready-made set is complete, and unfinished ones are named', () => {
  for (const [key, p] of Object.entries(PRESETS)) assert.deepEqual(surveyProblems([{ ...p.survey, id: key, on: true }]), []);
  assert.equal(surveyProblems([{ on: true, questions: [] }]).length, 1);
  assert.match(surveyProblems([{ on: true, questions: [{ id: 'a', text: 'Why?', options: [{ id: 'x', label: 'One' }] }] }]).join(), /two answers/);
  assert.deepEqual(surveyProblems([{ on: false, questions: [] }]), []);
});

test('questions: only real choices and trimmed text are kept, and results add up', () => {
  const s = cleanSurvey(stopped);
  assert.deepEqual(readSurveyAnswers(s, { stopped: 'price', more: '  a\u0000b  ', other: 'x' }), { stopped: 'price', more: 'a b' });
  assert.deepEqual(readSurveyAnswers(s, { stopped: 'nope', more: ['x'] }), {});
  assert.equal(readSurveyAnswers(s, { more: 'x'.repeat(999) }).more.length, SURVEY_LIMITS.textChars);
  const r = surveyResults(s, [
    { survey: 'stopped', answers: { stopped: 'trust' }, createdAt: 2 },
    { survey: 'stopped', answers: { stopped: 'trust', more: 'Where are you?' }, createdAt: 3 },
    { survey: 'stopped', answers: { stopped: 'price' }, createdAt: 1 },
    { survey: 'else', answers: { stopped: 'price' } },
  ]);
  assert.equal(r.answered, 3);
  assert.equal(r.questions[0].options[0].id, 'trust');
  assert.equal(r.questions[0].options[0].n, 2);
  assert.equal(r.questions[1].said[0].text, 'Where are you?');
});

async function seed({ plan = defaultPlan('growth'), items = [stopped] } = {}) {
  resetAnswerLimits();
  resetTrackCache();
  reset({ 'config/plan': plan, 'config/settings': { site: { url: site } }, 'config/surveys': { items } });
  await loadPlan(env, { fresh: true });
  await loadSettings(env, { fresh: true });
}
const saved = () => [...docs.entries()].filter(([k]) => k.startsWith('answers/')).map(([, v]) => v);
const send = (body, headers = {}) => answer(post({ survey: 'stopped', answers: { stopped: 'price' }, page: 'home', source: 'instagram', ...body }, { Origin: site, ...headers }), env);

test('server: a real answer is saved without anything that names the visitor', async () => {
  await seed();
  const res = await send({ answers: { stopped: 'price', more: 'Too far', extra: 'x' }, page: '<home>', source: 'x'.repeat(90) }, { 'CF-Connecting-IP': '203.0.113.7' });
  assert.equal(res.status, 200);
  const [a] = saved();
  assert.deepEqual(a.answers, { stopped: 'price', more: 'Too far' });
  assert.equal(a.page, 'home');
  assert.equal(a.source.length, 20);
  assert.deepEqual(Object.keys(a).sort(), ['answers', 'createdAt', 'page', 'source', 'survey']);
  assert.doesNotMatch(JSON.stringify([...docs.values()]), /203\.0\.113/);
});

test('server: answers are refused when switched off, off-plan, empty or from another site', async () => {
  await seed({ items: [{ ...stopped, on: false }] });
  assert.equal((await send({})).status, 404);
  await seed({ plan: defaultPlan('starter') });
  assert.equal((await send({})).status, 403);
  await seed();
  assert.equal((await send({}, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await send({ answers: { stopped: 'made-up' } })).status, 400);
  assert.equal((await send({ website: 'spam' })).status, 200);
  assert.equal((await send({}, { 'User-Agent': 'Googlebot' })).status, 200);
  assert.equal(saved().length, 0);
});

test('server: one sender and one day both have a limit', async () => {
  await seed();
  const from = { 'CF-Connecting-IP': '198.51.100.4' };
  for (let i = 0; i < PER_SENDER; i++) assert.equal((await send({}, from)).status, 200);
  assert.equal((await send({}, from)).status, 429);
  assert.equal(saved().length, PER_SENDER);
  await seed();
  const day = [];
  for (let i = 0; i < PER_DAY + 3; i++) day.push((await send({}, { 'CF-Connecting-IP': `198.51.${i % 250}.${(i % 9) + 1}` })).status);
  assert.equal(saved().length, PER_DAY);
  assert.equal(day.at(-1), 429);
});

test('server: the sender limit survives a restart and refused requests stop reading', async () => {
  await seed();
  const from = { 'CF-Connecting-IP': '198.51.100.9' };
  for (let i = 0; i < PER_SENDER; i++) await send({}, from);
  resetAnswerLimits();
  assert.equal((await send({}, from)).status, 429);
  assert.equal(saved().length, PER_SENDER);
  const before = calls.length;
  assert.equal((await send({}, from)).status, 429);
  assert.equal(calls.slice(before).filter((c) => c.url.includes('/config/surveys')).length, 0);
  for (let i = 0; i < 40; i++) await send({}, from);
  const after = calls.length;
  await send({}, from);
  assert.equal(calls.length, after);
});

test('server: showings are counted only for questions that exist on a plan that has them', async () => {
  const counted = () => [...docs.entries()].find(([k]) => k.startsWith('insights/'))?.[1]?.ask;
  const show = (i, a = 'show') => track(post({ e: 'ask', i, a }), env);
  await seed();
  await show('stopped');
  await show('other');
  await show('stopped', '__proto__');
  assert.deepEqual(counted(), { stopped: { show: 1 } });
  await seed({ plan: defaultPlan('starter') });
  await show('stopped');
  assert.equal(counted(), undefined);
});

test('publish: only switched-on questions go out, without their private names', () => {
  const surveys = { items: [{ ...stopped, name: 'Private note' }, { ...PRESETS.heard.survey, id: 'heard', on: false }] };
  const out = prepareContent({ plan: defaultPlan('growth'), surveys, kit });
  assert.equal(out.content.surveys.length, 1);
  assert.equal(out.content.surveys[0].id, 'stopped');
  assert.doesNotMatch(JSON.stringify(out.content.surveys), /Private note|"preset"/);
  assert.equal(prepareContent({ plan: defaultPlan('starter'), surveys, kit }).content.surveys.length, 0);
  const bad = prepareContent({ plan: defaultPlan('growth'), surveys: { items: [{ on: true, questions: [] }] }, kit });
  assert.ok(bad.errors.some((e) => e.settings === 'questions'));
});

test('website: the question card is added only when something is switched on', () => {
  const page = '<html><head></head><body></body></html>';
  const extras = { theme: {}, seasons: [], popups: [], surveys: [{ id: 'a' }] };
  assert.match(addRuntime(extras, page, { cloudName: '' }), /kit-ask\.js/);
  assert.doesNotMatch(addRuntime({ ...extras, surveys: [] }, page, { cloudName: '' }), /kit-ask\.js/);
});

test('rules: only the owner writes questions, and nobody writes answers from a browser', () => {
  const rules = buildRules(kit);
  const config = rules.slice(rules.indexOf('match /config/surveys'), rules.indexOf('match /config/surveys') + 400);
  assert.match(config, /isOwner\(\)[^;]*has\('questions'\)/);
  const block = rules.slice(rules.indexOf('match /answers/'), rules.indexOf('match /answers/') + 200);
  assert.doesNotMatch(block, /allow (create|write|update)/);
  assert.match(block, /allow delete: if isOwner\(\)/);
});
