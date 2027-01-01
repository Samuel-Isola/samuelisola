import { test, beforeEach } from 'node:test';
import { cleanReviews, publicReviews, readReview, publicName } from '../shared/reviews.js';
import { buildReport } from '../shared/report.js';
import { cleanLink, cleanLinks, cleanFrom, salesSummary, readAmount } from '../shared/links.js';
import assert from 'node:assert/strict';
import { env, reset, docs, calls, authUsers, post, authed } from './_mock.js';
import { defaultPlan } from '../shared/plans.js';
import { types } from '../shared/schema.js';
import form, { resetFormLimits } from '../server/handlers/form.js';
import track, { resetTrackCache } from '../server/handlers/track.js';
import media from '../server/handlers/media.js';
import team from '../server/handlers/team.js';
import crm from '../server/handlers/crm.js';
import publish from '../server/handlers/publish.js';
import { ipGroups } from '../server/core.js';
import { validateEntry, validateSections } from '../shared/checks.js';
import { dayKey } from '../shared/locale.js';
import { resolveSettings, settingsDef } from '../shared/settings.js';
import { prepareContent } from '../shared/publish-check.js';
import { pages as pageDefs } from '../shared/schema.js';
import kit from '../shared/site.config.js';
import { mainType, goodEntry, withoutId } from './_fixtures.js';

const owner = { sub: 'owner1', role: 'owner' };
const editor = { sub: 'ed1', role: 'editor' };
const publisher = { sub: 'ed2', role: 'editor', publish: true };
const message = { name: 'Bisi', phone: '+234 801 234 5678', message: 'Hello' };
const inbox = () => [...docs.keys()].filter((k) => k.startsWith('inbox/'));
const writes = () => calls.filter((c) => c.url.endsWith(':commit') || ['PATCH', 'DELETE'].includes(c.method)).length;
const from = (ip, body = message) => post(body, { 'CF-Connecting-IP': ip });
const today = () => dayKey(Date.now(), resolveSettings(null, kit).timezone);
const imageField = Object.entries(types[mainType].fields).find(([, f]) => f.type === 'images')?.[0];

beforeEach(() => {
  resetFormLimits();
  resetTrackCache();
  reset({
    'config/plan': defaultPlan('pro'),
    'users/owner1': { name: 'Ada', role: 'owner', active: true },
    'users/ed1': { name: 'Tola', role: 'editor', active: true },
    'users/ed2': { name: 'Kemi', role: 'editor', publish: true, active: true },
  });
});

test('attack: a whole IPv6 block counts as one visitor', async () => {
  assert.equal(ipGroups('2001:db8:1:2:aaaa::1').one, ipGroups('2001:db8:1:2::9999').one);
  assert.notEqual(ipGroups('2001:db8:1:2::1').one, ipGroups('2001:db8:1:3::1').one);
  assert.equal(ipGroups('::ffff:10.1.2.3').one, '10.1.2.3');
  assert.equal(ipGroups('9.9.9.9').one, '9.9.9.9');
  let sent = 0;
  for (let i = 1; i <= 20; i++) if ((await form(from(`2001:db8:1:2::${i}`), env)).status === 200) sent++;
  assert.equal(sent, 8);
});

test('attack: neighbouring IPv6 blocks share a wider limit', async () => {
  let sent = 0;
  for (let block = 1; block <= 6; block++) for (let i = 1; i <= 8; i++) if ((await form(from(`2001:db8:7:${block}::${i}`), env)).status === 200) sent++;
  assert.equal(sent, 24);
});

test('attack: once the day is full, refusing a message costs no database write', async () => {
  docs.set(`limits/day_${today()}`, { n: 300 });
  const before = writes();
  for (let i = 1; i <= 25; i++) assert.equal((await form(from(`7.7.${i}.1`), env)).status, 429);
  assert.equal(writes(), before);
  assert.equal(inbox().length, 0);
});

test('attack: tracking stops writing when the day budget is used up', async () => {
  const small = { ...env, TRACK_DAILY_LIMIT: '3' };
  const before = writes();
  for (let i = 0; i < 8; i++) await track(post({ e: 'view', p: 'home' }, { 'CF-Connecting-IP': `8.8.8.${i}`, 'User-Agent': 'Mozilla/5.0' }), small);
  assert.equal(writes() - before, 3);
});

test('attack: a message is still delivered when the visit counter cannot be written', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (input, init) => (String(init?.body || '').includes('/insights/') ? Promise.resolve(new Response('{"error":{"message":"too big"}}', { status: 400 })) : real(input, init));
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.equal((await form(from('4.4.4.4'), env)).status, 200);
    assert.equal(inbox().length, 1);
  } finally {
    globalThis.fetch = real;
    console.error = quiet;
  }
});

test('attack: an endless upload with no stated size is cut off', async () => {
  let pulled = 0;
  const stream = new ReadableStream({ pull(c) { pulled += 1; if (pulled > 4000) return c.close(); c.enqueue(new Uint8Array(16384).fill(97)); } });
  const res = await form(new Request('https://perfect-fit.pages.dev/api/form', { method: 'POST', body: stream, duplex: 'half' }), env);
  assert.equal(res.status, 413);
  assert.ok(pulled < 100);
});

test('attack: a switched-off or finished popup takes no sign-ups', async () => {
  const popup = { id: 'p1', on: false, fields: ['email'], name: 'Offer' };
  const send = () => form(from('5.5.5.5', { type: 'popup', popup: 'p1', email: 'a@example.com' }), env);
  docs.set('config/popups', { items: [popup] });
  assert.equal((await send()).status, 404);
  docs.set('config/popups', { items: [{ ...popup, on: true, to: Date.now() - 1000 }] });
  assert.equal((await send()).status, 404);
  docs.set('config/popups', { items: [{ ...popup, on: true }] });
  assert.equal((await send()).status, 200);
});

test('attack: an editor who cannot publish cannot delete a photo for good', async () => {
  assert.equal((await media(await authed(editor, { action: 'delete', publicId: 'site/anything' }), env)).status, 403);
  assert.equal(calls.filter((c) => c.url.includes('/image/destroy')).length, 0);
});

test('attack: a photo booked for a scheduled drop cannot be deleted', async () => {
  docs.set(`${mainType}/soon`, { ...withoutId(goodEntry(mainType)), status: 'ready', goLiveAt: Date.now() + 86400000, extra: [{ id: 'site/drop' }] });
  assert.equal((await media(await authed(publisher, { action: 'delete', publicId: 'site/drop' }), env)).status, 409);
  assert.equal((await media(await authed(publisher, { action: 'delete', publicId: 'site/drop ' }), env)).status, 400);
});

test('attack: firing many publishes at once starts one build', async () => {
  const requests = await Promise.all(Array.from({ length: 12 }, () => authed(owner, { action: 'start' })));
  const got = await Promise.all(requests.map(async (r) => (await publish(r, env)).status));
  assert.equal(got.filter((s) => s === 200).length, 1, got.join());
});

test('attack: inviting someone back does not revive an old sign-in', async () => {
  const old = await authed(editor, { action: 'signoutAll' });
  authUsers.set('tola@example.com', { localId: 'ed1', email: 'tola@example.com' });
  docs.set('users/ed1', { name: 'Tola', email: 'tola@example.com', role: 'editor', active: false });
  await new Promise((r) => setTimeout(r, 2100));
  assert.equal((await team(await authed(owner, { action: 'invite', email: 'tola@example.com', name: 'Tola' }), env)).status, 200);
  assert.equal((await team(old, env)).status, 401);
});

test('attack: a lead already sent cannot be pushed to the CRM again', async () => {
  docs.set('inbox/abcd1234', { name: 'Bisi', email: 'b@example.com', crm: 'sent', status: 'new' });
  assert.equal((await crm(await authed(editor, { action: 'resend', id: 'abcd1234' }), env)).status, 409);
});

test('attack: the maintenance pause also stops going back to an earlier site', async () => {
  docs.set('config/plan', { ...defaultPlan('pro'), maintenance: { on: true } });
  assert.equal((await publish(await authed(owner, { action: 'rollback', deployId: 'abc' }), env)).status, 423);
});

test('attack: odd data in a photo does not crash the publish checks', { skip: !imageField && 'no photo field' }, () => {
  for (const images of [[{ id: 'site/a', alt: 1 }], [null], [{ id: 'site/a', alt: {} }], ['x']]) {
    assert.doesNotThrow(() => validateEntry(types[mainType], { ...goodEntry(mainType), [imageField]: images }));
  }
});

test('attack: badly formed links and sales data cannot crash the admin or the server', () => {
  for (const junk of [null, 5, true, 'x', [], {}, { items: 'x' }, { items: [null, 7, 'a', {}, { id: {}, name: [], code: 9, path: {}, channel: {}, persona: [] }] }]) {
    assert.doesNotThrow(() => cleanLinks(junk));
    assert.doesNotThrow(() => cleanLink(junk));
    assert.doesNotThrow(() => cleanFrom(junk));
    assert.doesNotThrow(() => salesSummary([junk, { sale: junk, via: junk, src: junk }], []));
    assert.doesNotThrow(() => readAmount(junk));
  }
});

test('attack: badly formed reviews and report data cannot crash a screen', () => {
  const monthOf = () => '2026-12';
  for (const junk of [null, 5, true, 'x', [], {}, { items: 'x' }, { items: [null, 7, 'a', {}, { id: {}, name: [], rating: 'x', text: {}, at: {} }] }]) {
    assert.doesNotThrow(() => cleanReviews(junk));
    assert.doesNotThrow(() => publicReviews(junk));
    assert.doesNotThrow(() => readReview(junk));
    assert.doesNotThrow(() => publicName(junk));
    assert.doesNotThrow(() => buildReport({ month: '2026-12', monthOf, days: junk, messages: [junk], answers: [junk], surveys: junk, links: junk, funnel: junk }));
  }
});

test('attack: badly formed saved data cannot crash a publish', () => {
  for (const junk of [5, true, 'text', { a: 1 }, [null], null]) {
    const pages = Object.fromEntries(Object.entries(pageDefs).map(([key, def]) => [key, Object.fromEntries(Object.entries(def.sections).map(([name, section]) => [name, Object.fromEntries(Object.keys(section.fields).map((field) => [field, junk]))]))]));
    const input = {
      plan: defaultPlan('pro'), pages, site: { social: junk, announcement: junk },
      tracking: { ga4: { id: 'G-ABC1234567' }, options: { consent: true, consentText: junk, accept: junk, decline: junk, privacyUrl: junk } },
      meta: { pages: { all: { custom: junk } } }, popups: { items: junk }, forms: { applications: junk }, theme: junk, seasons: junk, finder: { changes: junk }, cro: { funnels: junk }, schema: { custom: junk }, experiments: { tests: junk }, surveys: { items: junk }, personas: { items: junk }, kit,
    };
    assert.doesNotThrow(() => prepareContent(input));
  }
});

test('attack: a cookie banner privacy link cannot carry a script or leave through a disguised address', () => {
  for (const privacyUrl of ['javascript:alert(1)', '//evil.example', '/\\evil.example', ['https://a.example']]) {
    const r = prepareContent({ plan: defaultPlan('pro'), tracking: { ga4: { id: 'G-ABC1234567' }, options: { consent: true, privacyUrl } }, kit });
    assert.equal(r.content.tags.consent.privacyUrl, undefined);
  }
});

test('attack: a crafted language setting cannot freeze the publish checks', { timeout: 2000 }, () => {
  const problems = validateSections(settingsDef, { site: { name: 'x', url: 'https://a.example' }, region: { language: { length: 1e20 }, timezone: { length: 1e20 }, currency: 'NGN' } });
  assert.equal(problems.length, 2);
});

test('attack: an extremely long email address is refused quickly', () => {
  const started = Date.now();
  const field = { type: 'email', label: 'Email' };
  const problems = validateSections({ sections: { a: { label: 'A', fields: { email: field } } } }, { a: { email: `a@${'.'.repeat(200000)} ` } });
  assert.equal(problems.length, 1);
  assert.ok(Date.now() - started < 1000);
});

