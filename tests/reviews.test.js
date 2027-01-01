import { test } from 'node:test';
import assert from 'node:assert/strict';
import { env, docs, reset, post, PROJECT } from './_mock.js';
import form, { resetFormLimits } from '../server/handlers/form.js';
import { REVIEW_LIMITS, readReview, publicName, cleanReviews, fromMessage, publicReviews } from '../shared/reviews.js';
import { buildReport, fixFirst, reportText, shiftMonth } from '../shared/report.js';
import { prepareContent } from '../shared/publish-check.js';
import { buildRules } from '../scripts/rules.js';
import { loadPlan, loadSettings } from '../server/core.js';
import { defaultPlan } from '../shared/plans.js';
import { PRESETS } from '../shared/surveys.js';
import kit from '../shared/site.config.js';
import { createFirestore } from '../shared/firestore.js';
import dates from '../migrations/0002-review-dates.js';
import { contentFiles, KIT_FILES } from '../shared/publish-check.js';
import { typeKeys } from '../shared/schema.js';

const good = { type: 'review', name: 'Bisi Ade', rating: 4, message: 'Lovely work.', consent: true };

const seed = async (plan) => {
  resetFormLimits();
  reset({ 'config/plan': defaultPlan(plan), 'config/settings': {} });
  await loadPlan(env, { fresh: true });
  await loadSettings(env, { fresh: true });
};
const saved = () => [...docs.entries()].filter(([k]) => k.startsWith('inbox/')).map(([, v]) => v);

test('reviews: a review needs a name, one to five stars and words', () => {
  for (const bad of [{ name: '' }, { rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: 'five' }, { message: 'ok' }]) assert.ok(readReview({ ...good, ...bad }).error, JSON.stringify(bad));
  assert.equal(readReview({ ...good, consent: 'no' }).value.consent, false);
  assert.equal(readReview({ ...good, message: 'x'.repeat(5000) }).value.message.length, REVIEW_LIMITS.text);
});

test('reviews: the website gets a first name and an initial, never contact details', () => {
  assert.deepEqual(['Bisi Ade', 'Bisi', '  Bisi  van  der ade ', ''].map(publicName), ['Bisi A.', 'Bisi', 'Bisi A.', '']);
  const shown = fromMessage({ id: 'r1', name: 'Bisi Ade', rating: 4, message: 'Lovely work.', phone: '2348012345678', email: 'b@example.com', createdAt: 5 });
  assert.deepEqual(publicReviews({ items: [shown] }), [{ name: 'Bisi A.', rating: 4, text: 'Lovely work.', item: '', at: 5 }]);
  assert.equal(cleanReviews({ items: [shown, shown, { id: 'x', rating: 9, text: 'no' }] }).items.length, 1);
});

test('reviews: publishing includes them only on a plan that has them', () => {
  const reviews = { items: [{ id: 'r1', name: 'Bisi A.', rating: 5, text: 'Good', at: 1 }] };
  assert.equal(prepareContent({ plan: defaultPlan('growth'), reviews, kit }).content.reviews.length, 1);
  assert.equal(prepareContent({ plan: defaultPlan('starter'), reviews, kit }).content.reviews, null);
});

test('reviews: a content type of the same name keeps its own file', () => {
  const content = prepareContent({ plan: defaultPlan('growth'), reviews: { items: [{ id: 'r1', name: 'Bisi A.', rating: 5, text: 'Good', at: 1 }] }, kit }).content;
  content.types.reviews = [{ id: 'mine' }];
  const files = contentFiles(content);
  assert.deepEqual(files.reviews, [{ id: 'mine' }]);
  assert.equal(files['customer-reviews'][0].name, 'Bisi A.');
  assert.deepEqual(typeKeys.filter((t) => KIT_FILES.includes(t)), []);
});

test('server: a review is saved without counting as a lead, and only on a plan with reviews', async () => {
  await seed('growth');
  assert.equal((await form(post({ ...good, phone: '999', sale: 5 }), env)).status, 200);
  assert.deepEqual(saved().map((m) => [m.type, m.rating, m.consent, m.phone, 'sale' in m]), [['review', 4, true, '', false]]);
  assert.equal([...docs.keys()].some((k) => k.startsWith('insights/')), false);
  assert.equal((await form(post({ ...good, rating: 9 }), env)).status, 400);
  await seed('starter');
  assert.equal((await form(post(good), env)).status, 403);
  assert.equal(saved().length, 0);
});

test('rules: only the owner chooses which reviews show', () => {
  const rules = buildRules(kit);
  const block = rules.slice(rules.indexOf('match /config/reviews'), rules.indexOf('match /config/reviews') + 300);
  assert.match(block, /isOwner\(\)[^;]*has\('reviews'\)/);
});

test('report: months, totals and sales are read for the month picked', () => {
  assert.deepEqual([shiftMonth('2026-01', -1), shiftMonth('2026-12', 1)], ['2025-12', '2027-01']);
  const monthOf = (ms) => new Date(ms).toISOString().slice(0, 7);
  const at = Date.parse('2026-12-10T12:00:00Z');
  const r = buildReport({
    month: '2026-12', monthOf,
    days: [{ date: '2026-12-01', views: 200, taps: 10, forms: 2, src: { instagram: 150, google: 50 }, ln: { bio: { see: 40, win: 4 } } }, { date: '2026-11-01', views: 100, taps: 8, forms: 0 }],
    messages: [{ type: 'order', sale: 500, saleAt: at, createdAt: 0 }, { type: 'order', sale: 900, saleAt: Date.parse('2026-11-02'), createdAt: 0 }, { type: 'review', createdAt: at }],
    answers: Array.from({ length: 8 }, (_, i) => ({ survey: 'stopped', createdAt: at, answers: { [PRESETS.stopped.survey.questions[0].id]: PRESETS.stopped.survey.questions[0].options[i < 6 ? 0 : 1].id } })),
    surveys: [{ ...PRESETS.stopped.survey, id: 'stopped', preset: 'stopped' }],
    links: [{ name: 'Bio', code: 'bio' }],
  });
  assert.deepEqual([r.now.visits, r.now.contacts, r.then.contacts, r.sales.count, r.sales.amount, r.reviews], [200, 12, 8, 1, 500, 1]);
  assert.deepEqual(r.link, { name: 'Bio', visits: 40, contacts: 4 });
  assert.deepEqual([r.sources[0].label, r.said.n, r.said.total], ['Instagram', 6, 8]);
  assert.match(r.fix.title, /worry/);
  const text = reportText(r, { business: 'Shop', label: 'December 2026', money: (n) => `N${n}`, part: true });
  assert.match(text, /^Shop: December 2026 so far\n\nVisits: 200/);
  assert.match(text, /Sales marked: 1, N500/);
});

test('report: only a real reason for not getting in touch is called a worry', () => {
  const monthOf = (ms) => new Date(ms).toISOString().slice(0, 7);
  const at = Date.parse('2026-12-10T12:00:00Z');
  const said = (survey, id, n) => Array.from({ length: n }, () => ({ survey, createdAt: at, answers: { [survey]: id } }));
  const days = [{ date: '2026-12-01', views: 500, taps: 50 }];
  const run = (answers) => buildReport({ month: '2026-12', monthOf, days, answers, surveys: [
    { ...PRESETS.found.survey, id: 'found', preset: 'found' },
    { ...PRESETS.stopped.survey, id: 'stopped', preset: 'stopped' },
  ] });
  const happy = run([...said('found', 'yes', 40), ...said('stopped', 'looking', 30)]);
  assert.doesNotMatch(happy.fix.title, /worry/);
  assert.equal(happy.said.answer, 'Just looking');
  const held = run([...said('found', 'yes', 40), ...said('stopped', 'looking', 12), ...said('stopped', 'price', 9)]);
  assert.match(held.fix.title, /worry.*The price/);
});

test('server: one review is dated so the newest can be listed, and older ones are dated once', async () => {
  await seed('growth');
  assert.equal((await form(post(good), env)).status, 200);
  assert.equal(saved()[0].reviewAt, saved()[0].createdAt);
  reset({ 'inbox/a': { type: 'review', createdAt: 5 }, 'inbox/b': { type: 'order', createdAt: 6 }, 'inbox/c': { type: 'review', createdAt: 7, reviewAt: 7 } });
  const db = createFirestore({ projectId: PROJECT, getToken: null });
  await dates.run({ db, log: () => {} });
  await dates.run({ db, log: () => {} });
  assert.deepEqual(['a', 'b', 'c'].map((k) => docs.get(`inbox/${k}`).reviewAt), [5, undefined, 7]);
});

test('report: it does not blame the page when there are too few visits', () => {
  const quiet = { visits: 12, contacts: 0, rate: 0 };
  assert.match(fixFirst({ now: quiet, then: quiet, path: null, worry: null }).title, /Get more people/);
  const before = { visits: 500, contacts: 50, rate: 0.1 };
  assert.match(fixFirst({ now: { visits: 500, contacts: 20, rate: 0.04 }, then: before, path: null, worry: null }).title, /fewer visitors/);
  assert.match(fixFirst({ now: before, then: before, path: null, worry: null }).title, /Change one thing/);
});
