import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { env, docs, reset, post } from './_mock.js';
import track, { resetTrackCache } from '../server/handlers/track.js';
import form, { resetFormLimits } from '../server/handlers/form.js';
import { LINK_LIMIT, cleanLink, cleanLinks, cleanPath, cleanFrom, freeCode, linkUrl, readAmount, salesSummary, wasSold } from '../shared/links.js';
import { qrMatrix, qrSvg } from '../shared/qr.js';
import { buildRules } from '../scripts/rules.js';
import { loadPlan, loadSettings } from '../server/core.js';
import { defaultPlan } from '../shared/plans.js';
import kit from '../shared/site.config.js';

const flyer = { id: 'flyer', name: 'Flyer', code: 'gate-flyer', path: '/', channel: 'print' };

const seed = async (plan) => {
  resetTrackCache();
  resetFormLimits();
  reset({ 'config/plan': defaultPlan(plan), 'config/settings': {}, 'config/links': { items: [flyer] } });
  await loadPlan(env, { fresh: true });
  await loadSettings(env, { fresh: true });
};

test('links: bad codes, repeats and addresses that leave the site are dropped', () => {
  const items = [flyer, { ...flyer, id: 'twin' }, { ...flyer, id: 'b', code: 'Bad Code' }, { ...flyer, id: 'c', code: 'constructor' }, { ...flyer, id: 'd', code: 'ok', path: '//evil.example' }];
  assert.deepEqual(cleanLinks({ items }).items.map((l) => [l.id, l.path]), [['flyer', '/'], ['d', '/']]);
  assert.equal(cleanLinks({ items: Array.from({ length: 80 }, (_, i) => ({ ...flyer, id: `l${i}`, code: `c${i}` })) }).items.length, LINK_LIMIT);
  for (const path of ['https://evil.example/', 'javascript:alert(1)', '//evil.example', '/a?b=1', '/a#b', '/a\\b', 'about']) assert.equal(cleanPath(path), '/', path);
  assert.equal(cleanPath('/shop/red-hoodie'), '/shop/red-hoodie');
  assert.equal(freeCode('Flyer at the Gate!', []), 'flyer-at-the-gat');
  assert.equal(freeCode('Flyer', [{ code: 'flyer' }]), 'flyer-2');
  assert.equal(freeCode('???', []), 'link');
});

test('links: the address stays on the website and names only known channels', () => {
  const base = 'https://shop.example/';
  assert.equal(linkUrl(base, flyer), 'https://shop.example/?via=gate-flyer');
  assert.equal(linkUrl(base, { ...flyer, path: '/bulk', channel: 'instagram' }, 'students'), 'https://shop.example/bulk?utm_source=instagram&for=students&via=gate-flyer');
  assert.equal(new URL(linkUrl(base, cleanLink({ ...flyer, path: '//evil.example/x' }))).host, 'shop.example');
  assert.equal(linkUrl('not an address', flyer), '');
});

test('links: the QR code for an address stays the one that was checked with a reader', () => {
  const grid = qrMatrix('https://example.com/?via=gate-flyer');
  assert.equal(grid.length, 29);
  assert.equal(createHash('sha256').update(grid.map((r) => r.map(Number).join('')).join('\n')).digest('hex'), '2d18e11a3f17cbc412e9d6768f66d457b860053fbdbe7d5aabaa1a03462331e8');
  assert.equal(qrMatrix('x'.repeat(14)).length, 21);
  assert.equal(qrMatrix('x'.repeat(213)).length, 57);
  assert.throws(() => qrMatrix('x'.repeat(214)), /too long/);
  assert.match(qrSvg('https://example.com/'), /^<svg [^>]*viewBox="0 0 33 33"/);
});

test('sales: amounts are read the way people type them', () => {
  assert.deepEqual(['15000', '15,000', '₦15,000', 'N15000', '₦ 2 500.50', ''].map(readAmount), [15000, 15000, 15000, 15000, 2500.5, 0]);
  assert.deepEqual(['5k', 'abc', '-20', '1.234', '1e9'].map(readAmount), [null, null, null, null, null]);
  assert.equal(wasSold({ sale: 0 }), true);
  assert.equal([{}, { sale: null }, { sale: '5' }, { sale: -1 }].some(wasSold), false);
});

test('sales: each message is counted once, under its link or else its source', () => {
  const got = salesSummary([
    { type: 'order', via: 'gate-flyer', src: 'direct', sale: 500 },
    { type: 'order', via: 'gate-flyer' },
    { type: 'enquiry', src: 'instagram', sale: 0 },
    { type: 'enquiry', via: 'deleted-link', src: 'google' },
    { type: 'bulk' },
    { type: 'application', sale: 9 },
  ], [flyer]);
  assert.deepEqual([got.messages, got.sales, got.amount], [5, 2, 500]);
  assert.deepEqual(got.rows.map((r) => [r.label, r.sales, r.messages]), [['Flyer', 1, 2], ['Instagram', 1, 1], ['Google', 0, 1], ['Not recorded', 0, 1]]);
});

test('server: a form message keeps where the visitor came from, and nothing else they claim', async () => {
  await seed('pro');
  const send = async (extra) => {
    await form(post({ name: 'Bisi', phone: '+234 801 234 5678', message: 'Hello', ...extra }), env);
    return [...docs.entries()].filter(([k]) => k.startsWith('inbox/')).at(-1)[1];
  };
  const kept = await send({ src: 'instagram', via: 'gate-flyer', persona: 'students', sale: 999999, saleAt: 1 });
  assert.deepEqual([kept.src, kept.via, kept.persona, 'sale' in kept, 'saleAt' in kept], ['instagram', 'gate-flyer', 'students', false, false]);
  const odd = await send({ src: '<b>', via: { a: 1 }, persona: '__proto__' });
  assert.equal(['src', 'via', 'persona'].some((k) => k in odd), false);
});

test('server: link visits are counted only for real links on a plan that has them', async () => {
  const counted = () => [...docs.entries()].find(([k]) => k.startsWith('insights/'))?.[1]?.ln;
  const hit = (c, a) => track(post({ e: 'ln', c, a }), env);
  await seed('growth');
  await hit('gate-flyer', 'see');
  await hit('gate-flyer', 'win');
  await hit('gate-flyer', 'other');
  await hit('made-up', 'see');
  assert.deepEqual(counted(), { 'gate-flyer': { see: 1, win: 1 } });
  await seed('starter');
  await hit('gate-flyer', 'see');
  assert.equal(counted(), undefined);
});

test('rules: only the owner writes links, and a sale must be a sensible number', () => {
  const rules = buildRules(kit);
  const block = rules.slice(rules.indexOf('match /config/links'), rules.indexOf('match /config/links') + 300);
  assert.match(block, /isOwner\(\)[^;]*has\('links'\)/);
  assert.match(rules, /'sale', 'saleAt'\]/);
  assert.match(rules, /data\.sale is number && request\.resource\.data\.sale >= 0/);
});
