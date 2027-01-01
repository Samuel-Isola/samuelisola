import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { env, docs, reset, post } from './_mock.js';
import track, { resetTrackCache } from '../server/handlers/track.js';
import { cleanTests, sampleSize, estimate, readTest, recentVisits, lopsided, urlOf, pageKeyFor, MIN_PER_SIDE } from '../shared/experiments.js';
import { publicTests } from '../shared/publish-check.js';
import { defaultPlan } from '../shared/plans.js';
import { addTest, loadTests } from '../scripts/_tests.js';
import { buildRules } from '../scripts/rules.js';
import { loadPlan, loadSettings } from '../server/core.js';
import kit from '../shared/site.config.js';
import { pages } from '../shared/schema.js';

const DAY = 86400000;
const [section, key] = Object.entries(pages.home.sections).flatMap(([sk, sec]) => Object.entries(sec.fields).filter(([, f]) => f.type === 'text' && !f.pattern && !f.check && (f.max || 100) >= 30 && (f.max || 100) < 500).map(([k]) => [sk, k]))[0];
const path = `${section}.${key}`;
const date = (n) => new Date(Date.UTC(2026, 0, 1) + n * DAY).toISOString().slice(0, 10);
const ab = { id: 't1', type: 'ab', name: 'Headline', status: 'running', page: 'home', field: path, a: 'Old', b: 'New', goal: { kind: 'lead', value: '' }, lift: 0.5, target: 600 };
const split = { id: 't2', type: 'split', status: 'running', pageA: 'index.html', pageB: 'home-b.html', goal: { kind: 'lead' } };
const days = (n, a, b) => Array.from({ length: n }, (_, i) => ({ date: date(i), ab: { t1: { a: { see: a[0], win: a[1] }, b: { see: b[0], win: b[1] } } } }));

test('tests: odd saved data is dropped or tidied, never thrown', () => {
  for (const junk of [null, 5, 'x', [], {}, { tests: 'x' }, { tests: [null, 1, 'a', {}, { id: '__proto__', type: 'ab' }] }]) {
    assert.doesNotThrow(() => cleanTests(junk));
    assert.equal(cleanTests(junk).length, 0);
  }
  const [t] = cleanTests({ tests: [{ ...ab, goal: { kind: {}, value: ['<x>'] }, lift: 'big', target: -5, a: { id: ['x'] }, b: 7, status: 'weird' }, ab] });
  assert.equal(t.status, 'stopped');
  assert.equal(t.target, MIN_PER_SIDE);
  assert.equal(t.goal.kind, 'lead');
  assert.equal(cleanTests({ tests: [ab, ab] }).length, 1);
  assert.equal(cleanTests({ tests: [{ ...split, pageB: '../secret.html' }] }).length, 0);
  assert.equal(cleanTests({ tests: [{ ...split, pageB: 'index.html' }] }).length, 0);
});

test('tests: page addresses and page keys', () => {
  assert.equal(urlOf('index.html'), '/');
  assert.equal(urlOf('offer/index.html'), '/offer/');
  assert.equal(urlOf('home-b.html'), '/home-b');
  assert.equal(pageKeyFor('index.html'), 'home');
  assert.equal(pageKeyFor('shop.html'), 'shop');
  assert.equal(pageKeyFor('offer/index.html'), 'offer');
});

test('tests: visitors needed follows the standard two-sided calculation', () => {
  assert.ok(Math.abs(sampleSize(0.05, 0.2) - 8158) < 5);
  assert.ok(Math.abs(sampleSize(0.05, 0.5) - 1471) < 5);
  assert.ok(Math.abs(sampleSize(0.1, 0.5) - 686) < 5);
  assert.equal(sampleSize(0.5, 0.9), MIN_PER_SIDE);
});

test('tests: the estimate uses recent landings and says when it is guessing', () => {
  const rows = Array.from({ length: 28 }, (_, i) => ({ date: date(i), lp: { home: { n: 90 }, shop: { n: 10 } }, taps: 8, forms: 2 }));
  assert.equal(recentVisits(rows, date(27)), 2800);
  assert.equal(recentVisits(rows, date(100)), 0);
  const e = estimate(rows, date(27), { page: 'home', lift: 0.5 });
  assert.equal(e.guessed, false);
  assert.equal(e.perDay, 90);
  assert.equal(e.days, Math.max(14, Math.ceil((2 * e.perSide) / 90)));
  assert.equal(estimate(rows, date(27), { goal: { kind: 'click', value: 'nothing' } }).guessed, true);
  assert.equal(estimate(rows, date(27), { page: 'faq' }).days, Infinity);
});

test('tests: no winner before both sides reach the target and 14 days pass', () => {
  const fast = days(10, [400, 20], [400, 80]);
  assert.equal(readTest(fast, ab, date(10)).done, false, 'enough visitors but too few days');
  const slow = days(20, [20, 2], [20, 4]);
  assert.equal(readTest(slow, ab, date(20)).done, false, 'enough days but too few visitors');
  const today = days(14, [50, 4], [50, 9]);
  assert.equal(readTest(today, ab, date(13)).done, false, 'today is not finished, so it does not count yet');
  assert.equal(readTest(today, ab, date(14)).done, true);
});

test('tests: the result is fixed at the day the target was reached', () => {
  const first = days(14, [50, 4], [50, 9]);
  const later = [...first, ...Array.from({ length: 30 }, (_, i) => ({ date: date(14 + i), ab: { t1: { a: { see: 50, win: 40 }, b: { see: 50, win: 0 } } } }))];
  const early = readTest(first, ab, date(14));
  const late = readTest(later, ab, date(44));
  assert.equal(early.verdict, 'better');
  assert.deepEqual(late, early);
});

test('tests: close results, few conversions and early stops give no winner', () => {
  assert.equal(readTest(days(14, [50, 5], [50, 6]), ab, date(14)).verdict, 'unsure');
  const tiny = readTest(days(14, [50, 0], [50, 1]), ab, date(14));
  assert.equal(tiny.verdict, 'unsure');
  assert.equal(tiny.few, true);
  const stopped = readTest(days(30, [50, 4], [50, 9]), { ...ab, status: 'stopped', stoppedOn: date(5) }, date(30));
  assert.equal(stopped.done, false);
  assert.equal(stopped.a.see, 300);
});

test('tests: uneven traffic is flagged', () => {
  assert.equal(lopsided(500, 505), false);
  assert.equal(lopsided(600, 420), true);
  assert.equal(lopsided(30, 90), false, 'too little to say');
});

test('publish: only a running test with a sound version B reaches the website', () => {
  const ok = publicTests({ tests: [ab] });
  assert.deepEqual(ok.run, { id: 't1', type: 'ab', goal: { kind: 'lead', value: '' }, page: 'home', field: [section, key], value: 'New' });
  assert.equal(publicTests({ tests: [{ ...ab, status: 'stopped' }] }).run, null);
  for (const bad of [{ b: '' }, { b: 'x'.repeat(500) }, { field: `${section}.gone` }, { page: 'nowhere' }]) {
    const errors = [];
    assert.equal(publicTests({ tests: [{ ...ab, ...bad }] }, errors).run, null);
    assert.equal(errors.length, 1, JSON.stringify(bad));
  }
  const s = publicTests({ tests: [split] });
  assert.equal(s.run.to, '/home-b');
  assert.deepEqual(publicTests({ tests: [{ ...split, status: 'stopped' }] }).copies, [{ a: 'index.html', b: 'home-b.html' }]);
});

test('build: the test script goes only on the tested page, and page B points back to page A', () => {
  const html = '<!doctype html><html><head><meta charset="utf-8"><link rel="canonical" href="https://x.test/home-b"></head><body></body></html>';
  const run = publicTests({ tests: [{ ...ab, b: 'A "quoted" <headline>' }] }).run;
  const out = addTest({ run, copies: new Map() }, html, { rel: 'index.html', key: 'home', base: 'https://x.test' });
  assert.match(out, /<meta charset="utf-8">\n<script src="\/site-snippets\/kit-ab\.js" data-side="ab"/);
  assert.doesNotMatch(out, /<headline>/);
  assert.equal(addTest({ run, copies: new Map() }, html, { rel: 'shop.html', key: 'shop' }), html);
  const s = publicTests({ tests: [split] });
  const b = addTest({ run: s.run, copies: new Map([['home-b.html', 'index.html']]) }, html, { rel: 'home-b.html', key: 'home', base: 'https://x.test' });
  assert.match(b, /data-side="b"/);
  assert.match(b, /<link rel="canonical" href="https:\/\/x\.test\/">/);
  assert.equal(b.match(/rel="canonical"/g).length, 1);
  assert.doesNotMatch(b, /noindex/);
});

async function browser({ run, side, random = 0.9, store = new Map(), search = '', session = new Map() }) {
  const code = await readFile(new URL('../site-snippets/kit-ab.js', import.meta.url), 'utf8');
  const box = (map) => ({ getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) });
  const went = [];
  const location = { href: `https://x.test/${search}`, origin: 'https://x.test', search, hash: '', replace: (to) => went.push(to) };
  const content = { home: { [section]: { [key]: 'Old', untouched: 'Same' } } };
  const window = { fetch: async () => new Response(JSON.stringify(content), { headers: { 'Content-Type': 'application/json' } }) };
  vm.runInNewContext(code, {
    window, location, localStorage: box(store), sessionStorage: box(session), URL, Response, Math: { ...Math, random: () => random }, JSON, String, setTimeout: () => 0,
    document: { referrer: 'https://google.com/', documentElement: { style: {} }, currentScript: { getAttribute: (n) => ({ 'data-side': side, 'data-test': JSON.stringify(run) })[n] } },
  });
  const load = async () => (await window.fetch('/content/pages.json')).json();
  return { load, went, store, session, window, saved: () => JSON.parse(store.get('kit:ab') || 'null') };
}

test('website: each visitor keeps one version, and only B sees the change', async () => {
  const run = publicTests({ tests: [ab] }).run;
  const a = await browser({ run, side: 'ab', random: 0.1 });
  assert.equal((await a.load()).home[section][key], 'Old');
  assert.equal(a.saved().t1.seen, 1);
  const b = await browser({ run, side: 'ab', random: 0.9 });
  assert.equal((await b.load()).home[section][key], 'New');
  const back = await browser({ run, side: 'ab', random: 0.1, store: b.store });
  assert.equal((await back.load()).home[section][key], 'New');
});

test('website: the signed-in owner is never counted, and can look at version B', async () => {
  const run = publicTests({ tests: [ab] }).run;
  const owner = await browser({ run, side: 'ab', store: new Map([['kit:notrack', '1']]) });
  assert.equal((await owner.load()).home[section][key], 'Old');
  assert.equal(owner.saved(), null);
  const look = await browser({ run, side: 'ab', store: new Map([['kit:notrack', '1']]), search: '?kitv=b' });
  assert.equal((await look.load()).home[section][key], 'New');
  assert.equal(look.saved(), null);
});

test('website: a split test moves B visitors and leaves direct visitors to page B alone', async () => {
  const run = publicTests({ tests: [split] }).run;
  const moved = await browser({ run, side: 'a', random: 0.9 });
  assert.deepEqual(moved.went, ['/home-b']);
  assert.equal(moved.saved().t2.seen, 0);
  assert.equal(moved.session.get('kit:ref'), 'https://google.com/');
  const arrived = await browser({ run, side: 'b', store: moved.store, session: moved.session });
  assert.equal(arrived.window.kitRef, 'https://google.com/');
  assert.equal(arrived.session.has('kit:ref'), false);
  assert.equal(arrived.saved().t2.seen, 1);
  const stays = await browser({ run, side: 'a', random: 0.1 });
  assert.deepEqual(stays.went, []);
  assert.equal(stays.saved().t2.seen, 1);
  const direct = await browser({ run, side: 'b' });
  assert.equal(direct.saved(), null);
});

test('server: results are counted only for the running test on a plan that has tests', async () => {
  const seed = async (plan, status = 'running') => { resetTrackCache(); reset({ 'config/plan': plan, 'config/settings': { site: { url: 'https://perfect-fit.pages.dev' } }, 'config/experiments': { tests: [{ ...ab, status }] } }); await loadPlan(env, { fresh: true }); await loadSettings(env, { fresh: true }); };
  const send = async (body) => track(post(body), env);
  const counted = () => [...docs.entries()].find(([k]) => k.startsWith('insights/'))?.[1]?.ab;
  await seed(defaultPlan('pro'));
  await send({ e: 'ab', t: 't1', v: 'b', a: 'see' });
  await send({ e: 'ab', t: 't1', v: 'b', a: 'win' });
  await send({ e: 'ab', t: 'other', v: 'b', a: 'see' });
  await send({ e: 'ab', t: 't1', v: 'c', a: 'see' });
  await send({ e: 'ab', t: 't1', v: 'b', a: '__proto__' });
  assert.deepEqual(counted(), { t1: { b: { see: 1, win: 1 } } });
  await seed(defaultPlan('pro'), 'stopped');
  await send({ e: 'ab', t: 't1', v: 'a', a: 'see' });
  assert.equal(counted(), undefined);
  await seed(defaultPlan('growth'));
  await send({ e: 'ab', t: 't1', v: 'a', a: 'see' });
  assert.equal(counted(), undefined);
});

test('rules: only the owner of a plan with tests can write them', () => {
  const rules = buildRules(kit);
  const block = rules.slice(rules.indexOf('match /config/experiments'), rules.indexOf('match /versions/'));
  assert.match(block, /allow read: if isStaff\(\) && has\('abtests'\)/);
  assert.match(block, /isOwner\(\) && !paused\(\) && has\('abtests'\) && stamped\(\) && onlyKeys\(\['tests'\]\)/);
  assert.match(rules, /'abtests': 2/);
});

test('tests: a side that records nothing while the other records plenty is never a result', () => {
  const r = readTest(days(20, [40, 0], [40, 4]), ab, date(25));
  assert.equal(r.done, true);
  assert.equal(r.silent, 'a');
  assert.equal(r.verdict, 'unsure');
  assert.equal(readTest(days(10, [40, 4], [40, 0]), ab, date(12)).silent, 'b');
  assert.equal(readTest(days(20, [40, 2], [40, 4]), ab, date(25)).silent, '');
});

test('tests: only a page named with -b can be version B of a split test', () => {
  for (const pageB of ['index.html', 'shop.html', '404.html']) assert.equal(cleanTests({ tests: [{ ...split, pageA: 'offer.html', pageB }] }).length, 0);
  assert.equal(cleanTests({ tests: [{ ...split, pageA: 'home-b.html', pageB: 'x-b.html' }] }).length, 0);
  assert.equal(cleanTests({ tests: [{ ...split, pageB: 'offer-b/index.html' }] }).length, 1);
});

test('publish: a test pointing at built-in object names is refused, not a crash', () => {
  for (const [page, field] of [['toString', 'a.b'], ['home', 'constructor.x'], ['home', `${section}.toString`]]) {
    const errors = [];
    assert.equal(publicTests({ tests: [{ ...ab, page, field }] }, errors).run, null);
    assert.equal(errors.length, 1);
  }
});

test('build: a page built once per entry is never part of a split test', async () => {
  const dir = pathToFileURL(`${await mkdtemp(join(tmpdir(), 'kit-tests-'))}/`);
  const run = publicTests({ tests: [split] });
  await writeFile(new URL('experiments.json', dir), JSON.stringify(run));
  const got = await loadTests(dir, ['index.html', 'home-b.html'], new Set(['index.html']));
  await rm(dir, { recursive: true, force: true });
  assert.equal(got.run, null);
  assert.equal(got.copies.size, 0);
});

test('website: version B of a button is counted under the name version A had', async () => {
  const run = publicTests({ tests: [{ ...ab, field: path, a: 'Old', b: 'New', goal: { kind: 'click', value: 'old' } }] }).run;
  const b = await browser({ run, side: 'ab', random: 0.9 });
  await b.load();
  assert.deepEqual([...b.window.kitAbWords], ['New', 'Old', 'old']);
  const a = await browser({ run, side: 'ab', random: 0.1 });
  await a.load();
  assert.equal(a.window.kitAbWords, undefined);
});
