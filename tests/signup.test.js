import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { env, reset, docs, post } from './_mock.js';
import { defaultPlan } from '../shared/plans.js';
import { types } from '../shared/schema.js';
import { questionList, readAnswers, signupState, checkQuestions } from '../shared/signup.js';
import { validateEntry } from '../shared/checks.js';
import { toCsvRow, fromCsvRow, isShown } from '../shared/content.js';
import { safeCell } from '../shared/csv.js';
import form from '../server/handlers/form.js';

const events = {
  label: 'Events', one: 'event', title: 'name',
  signup: { when: { field: 'entry', equals: 'form' }, questions: 'questions', open: { field: 'stage', equals: 'open' }, closes: 'closes' },
  fields: {
    name: { type: 'text', label: 'Name', required: true },
    stage: { type: 'select', label: 'Stage', options: ['open', 'closed'] },
    starts: { type: 'datetime', label: 'Starts', required: true },
    closes: { type: 'datetime', label: 'Closes' },
    entry: { type: 'select', label: 'How people join', options: ['form', 'elsewhere'] },
    link: { type: 'url', label: 'Link', required: true, showIf: { field: 'entry', equals: 'elsewhere' } },
    questions: questionList({ required: true, showIf: { field: 'entry', equals: 'form' } }),
  },
};
types.zz_events = events;

const questions = [
  { label: 'Team name', kind: 'short', required: true },
  { label: 'Captain phone', kind: 'phone', required: true },
  { label: 'Players', kind: 'roster', rows: 4, required: true },
  { label: 'Platform', kind: 'choice', choices: 'Android, iOS' },
];
const event = (over = {}) => ({ status: 'live', name: 'Cup', stage: 'open', starts: Date.now() + 86400000, entry: 'form', questions, ...over });
const answers = { 'Team name': 'Night Owls', 'Captain phone': '+234 801 234 5678', Players: '1. A - 1\n2. B - 2', Platform: '' };
const send = (over = {}) => form(post({ type: 'signup', list: 'zz_events', id: 'e1', answers, elapsed: 9000, ...over }), env);
const saved = () => [...docs.entries()].filter(([k]) => k.startsWith('inbox/')).map(([, v]) => v);

beforeEach(() => reset({ 'config/plan': defaultPlan('pro'), 'zz_events/e1': event(), 'zz_events/e2': event({ status: 'draft' }) }));

test('signup: open, closed and switched off', () => {
  const cfg = events.signup;
  assert.equal(signupState(cfg, event()), 'open');
  assert.equal(signupState(cfg, event({ stage: 'closed' })), 'closed');
  assert.equal(signupState(cfg, event({ closes: Date.now() - 1000 })), 'closed');
  assert.equal(signupState(cfg, event({ entry: 'elsewhere' })), 'off');
  assert.equal(signupState(cfg, event({ questions: [] })), 'off');
  assert.equal(signupState(undefined, event()), 'off');
});

test('signup: answers are checked and the reply details picked out', () => {
  const ok = readAnswers(questions, answers);
  assert.equal(ok.contact.name, 'Night Owls');
  assert.equal(ok.contact.phone, '+2348012345678');
  assert.deepEqual(ok.answers.map((a) => a.label), ['Team name', 'Captain phone', 'Players']);
  assert.match(ok.answers[2].value, /\n/);
  assert.match(readAnswers(questions, { ...answers, 'Team name': ' ' }).problem, /Team name/);
  assert.match(readAnswers(questions, { ...answers, 'Captain phone': '12' }).problem, /country code/);
  assert.ok(readAnswers(questions, {}).problem);
  assert.ok(readAnswers(questions, { ...answers, 'Payment status': 'PAID' }).answers.every((a) => a.label !== 'Payment status'));
  assert.match(readAnswers(questions, { 'Team name': 'x' }).problem, /Please fill in/);
});

test('signup: the question list explains its own mistakes', () => {
  assert.equal(checkQuestions(questions), null);
  assert.match(checkQuestions([{ label: 'A' }, { label: 'a' }]), /both called/);
  assert.match(checkQuestions([{ label: 'Pick', kind: 'choice', choices: 'One' }]), /two choices/);
});

test('signup: a sign-up lands in the inbox with its answers', async () => {
  assert.equal((await send()).status, 200);
  const [m] = saved();
  assert.equal(m.type, 'signup');
  assert.equal(m.item, 'Cup');
  assert.equal(m.itemId, 'e1');
  assert.equal(m.name, 'Night Owls');
  assert.equal(m.answers.length, 3);
  assert.equal(m.status, 'new');
});

test('signup: closed, unpublished and unknown forms are refused', async () => {
  assert.equal((await send({ id: 'e2' })).status, 404);
  assert.equal((await send({ id: 'nope' })).status, 404);
  assert.equal((await send({ list: '__proto__' })).status, 400);
  assert.equal((await send({ id: '../config' })).status, 400);
  docs.get('zz_events/e1').stage = 'closed';
  assert.equal((await send()).status, 409);
  assert.equal(saved().length, 0);
});

test('signup: bots are ignored, and a phone with a fast clock is not treated as one', async () => {
  assert.equal((await send({ elapsed: 100 })).status, 200);
  assert.equal((await send({ website: 'x' })).status, 200);
  assert.equal(saved().length, 0);
  await form(post({ name: 'Bisi', phone: '08012345678', startedAt: Date.now() + 600000 }), env);
  assert.equal(saved().length, 1);
});

test('fields that are switched off are not checked', () => {
  assert.equal(isShown(events.fields.link, { entry: 'form' }), false);
  assert.deepEqual(validateEntry(events, event()), []);
  const elsewhere = validateEntry(events, event({ entry: 'elsewhere', questions: [] }));
  assert.deepEqual(elsewhere.map((p) => p.field), ['link']);
  assert.deepEqual(validateEntry(events, event({ starts: 'soon' })).map((p) => p.field), ['starts']);
});

test('csv: dates survive the trip and formulas are defused', () => {
  const e = event({ starts: Date.UTC(2027, 0, 2, 18, 30) });
  assert.equal(fromCsvRow(events, toCsvRow(events, e)).starts, e.starts);
  assert.equal(safeCell('=HYPERLINK("x")'), '\'=HYPERLINK("x")');
  assert.equal(safeCell('+2348012345678'), '+2348012345678');
  assert.equal(safeCell('@cmd'), "'@cmd");
});
