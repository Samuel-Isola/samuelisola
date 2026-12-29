import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { env, reset, docs, calls, authUsers, post, authed } from './_mock.js';
import { defaultPlan } from '../shared/plans.js';
import { pages } from '../shared/schema.js';
import form, { resetFormLimits } from '../server/handlers/form.js';
import media from '../server/handlers/media.js';
import team from '../server/handlers/team.js';
import publish from '../server/handlers/publish.js';
import { buildRules } from '../scripts/rules.js';
import { objectsToCsv, csvToObjects } from '../shared/csv.js';
import { decodeFields } from '../shared/firestore.js';
import { injectHead } from '../shared/head.js';
import { contactHref } from '../shared/contact.js';
import { safeColor } from '../shared/safe.js';
import { cleanPopups } from '../shared/popups.js';
import { cleanTheme, cleanSeasons } from '../shared/design.js';
import { cleanForms } from '../shared/forms.js';
import { cleanSchema, cleanMeta } from '../shared/advanced.js';
import { cleanChanges } from '../shared/finder.js';
import { cleanCro, cleanFunnels } from '../shared/cro.js';
import { mainType, goodEntry, withoutId } from './_fixtures.js';

const owner = { sub: 'owner1', role: 'owner' };
const editor = { sub: 'ed1', role: 'editor' };
const publisher = { sub: 'ed2', role: 'editor', publish: true };
const message = { name: 'Bisi', phone: '+234 801 234 5678', message: 'Hello' };
const inbox = () => [...docs.keys()].filter((k) => k.startsWith('inbox/'));
const from = (ip, body = message, name = 'CF-Connecting-IP') => post(body, { [name]: ip });
const statuses = async (list) => (await Promise.all(list)).map((r) => r.status);

beforeEach(() => {
  resetFormLimits();
  reset({
    'config/plan': defaultPlan('pro'),
    'users/owner1': { name: 'Ada', role: 'owner', active: true },
    'users/ed1': { name: 'Tola', role: 'editor', active: true },
    'users/ed2': { name: 'Kemi', role: 'editor', publish: true, active: true },
  });
});

test('security: a burst from one address cannot pass the hourly limit', async () => {
  const got = await statuses(Array.from({ length: 30 }, () => form(from('9.9.9.9'), env)));
  assert.equal(got.filter((s) => s === 200).length, 8);
  assert.equal(inbox().length, 8);
});

test('security: a limited form cannot be oversold by parallel posts', async () => {
  docs.set('config/forms', { forms: { enquiry: { open: true, limit: 5 } } });
  await Promise.all(Array.from({ length: 20 }, (_, i) => form(from(`10.0.0.${i}`), env)));
  assert.equal(inbox().length, 5);
});

test('security: on Netlify a made-up Cloudflare header does not reset the limit', async () => {
  const got = await statuses(Array.from({ length: 12 }, (_, i) => form(post(message, { 'CF-Connecting-IP': `1.1.1.${i}`, 'x-nf-client-connection-ip': '2.2.2.2' }), { ...env, HOST: 'netlify' })));
  assert.equal(got.filter((s) => s === 200).length, 8);
});

test('security: junk messages are refused without touching the counters, and repeats are cut off', async () => {
  const got = [];
  for (let i = 0; i < 40; i++) got.push((await form(from('3.3.3.3', { name: 'x', phone: '1' }), env)).status);
  assert.equal(got[0], 400);
  assert.equal(got.at(-1), 429);
  assert.equal(calls.filter((c) => JSON.stringify(c).includes('limits/')).length, 0);
});

test('security: an upload signature cannot be widened through the folder name', async () => {
  for (const folder of ['site/x&overwrite=true&public_id=site/logo', 'site/../other', 'other', 'site/a b']) {
    assert.equal((await media(await authed(editor, { action: 'sign', folder }), env)).status, 400, folder);
  }
  assert.equal((await media(await authed(editor, { action: 'sign', folder: 'site' }), env)).status, 200);
});

test('security: publishing editors cannot delete photos the website is using', async () => {
  docs.set('config/seo', { share: { favicon: { id: 'site/icon' } } });
  const [page] = Object.keys(pages);
  docs.set(`pages/${page}`, { any: { picture: { id: 'site/hero' } } });
  docs.set(`${mainType}/live1`, { ...withoutId(goodEntry(mainType)), status: 'live', imageIds: [], extra: [{ id: 'site/sneaky' }] });
  for (const publicId of ['site/icon', 'site/hero', 'site/sneaky', 'site/a&invalidate=true']) {
    const r = await media(await authed(publisher, { action: 'delete', publicId }), env);
    assert.ok([400, 409].includes(r.status), `${publicId} ${r.status}`);
  }
  assert.equal(calls.filter((c) => c.url.includes('/image/destroy')).length, 0);
});

const accountUpdates = () => calls.filter((c) => c.url.endsWith('accounts:update')).map((c) => c.body);

test('security: inviting an address someone else already registered resets its password', async () => {
  authUsers.set('new@example.com', { localId: 'squatter', email: 'new@example.com' });
  const r = await team(await authed(owner, { action: 'invite', email: 'new@example.com', name: 'New' }), env);
  assert.equal(r.status, 200);
  const wipe = accountUpdates().find((b) => b.localId === 'squatter' && b.password);
  assert.ok(wipe?.validSince);
});

test('security: taking away publishing signs the person out at once', async () => {
  const r = await team(await authed(owner, { action: 'setPublish', uid: 'ed2', on: false }), env);
  assert.equal(r.status, 200);
  assert.ok(accountUpdates().some((b) => b.localId === 'ed2' && b.validSince));
  assert.ok(docs.get('users/ed2').signedOutAt > 0);
});

test('security: when an editor publishes, the server keeps the restore point', async () => {
  docs.set('config/settings', { site: { name: 'Shop' } });
  const r = await publish(await authed(publisher, { action: 'start' }), env);
  assert.equal(r.status, 200);
  const kept = [...docs.entries()].find(([k]) => k.startsWith('versions/'))?.[1];
  assert.equal(kept.byName, 'Kemi');
  assert.equal(kept.kind, 'auto');
  assert.equal(kept.data.settings.site.name, 'Shop');
});

test('security: the access rules keep publishing, scheduling and history with the right people', () => {
  const rules = buildRules();
  const block = (path) => rules.split(`match ${path} {`)[1].split('\n    }')[0];
  assert.match(block(`/${mainType}/{id}`), /allow create: .*scheduleOk\(\)/);
  assert.match(block(`/${mainType}/{id}`), /allow update: .*scheduleOk\(\)/);
  assert.match(block(`/${mainType}/{id}`), /allow delete: if canWrite\(\) && removable\(\);/);
  assert.match(block('/versions/{id}'), /allow create: if isOwner\(\) && !paused\(\)/);
  for (const d of ['schema', 'meta', 'finder']) assert.match(block(`/config/${d}`), /allow create, update: if isOwner\(\)/);
  assert.match(block('/activity/{id}'), /mine\(request\.resource\.data\.get\('byName', ''\)\)/);
  assert.match(block('/inbox/{id}'), /mine\(request\.resource\.data\.handledBy\)/);
});

test('security: spreadsheet exports cannot carry formulas, and come back unchanged', () => {
  const rows = [{ name: '=HYPERLINK("https://evil.test")', note: 'x;=1+1', phone: '+234 801', qty: '-5' }];
  const csv = objectsToCsv(rows);
  assert.ok(csv.includes('"\'=HYPERLINK'));
  assert.ok(csv.includes('"x;=1+1"'));
  assert.deepEqual(csvToObjects(csv), rows);
});

const HOSTILE = [undefined, null, 0, 'x', true, [], [null], [1, 'a'], {}, { a: null }];
const KEYS = ['items', 'types', 'list', 'vars', 'fonts', 'presets', 'forms', 'applications', 'funnels', 'changes', 'spend', 'pages', 'custom', 'auto', 'fields', 'steps', 'questions', 'trigger', 'button', 'colors', 'image', 'enquiry', 'eid', 'christmas'];

test('security: no saved document, however broken, can crash a publish', () => {
  const cleaners = [cleanPopups, cleanTheme, cleanSeasons, cleanForms, cleanSchema, cleanMeta, cleanCro, cleanFunnels, (d) => cleanChanges(d.changes)];
  const shapes = [{}];
  for (const k of KEYS) {
    for (const v of HOSTILE) shapes.push({ [k]: v }, { [k]: [v] }, { [k]: { eid: v, christmas: v, enquiry: v, home: v } });
    for (const inner of KEYS) for (const v of HOSTILE) shapes.push({ [k]: [{ [inner]: v }] }, { [k]: { christmas: { [inner]: v }, enquiry: { [inner]: v }, home: { [inner]: v } } });
  }
  for (const clean of cleaners) {
    for (const d of shapes) assert.doesNotThrow(() => clean(d), `${clean.name} ${JSON.stringify(d)}`);
  }
});

test('security: values that break text conversion are dropped as they are read', () => {
  const read = decodeFields({ m: { mapValue: { fields: { toString: { integerValue: '1' }, valueOf: { integerValue: '1' }, ok: { stringValue: 'y' } } } } });
  assert.deepEqual(read, { m: { ok: 'y' } });
});

test('security: a huge colour value is rejected quickly', () => {
  const start = Date.now();
  assert.equal(safeColor(`rgb(1${' '.repeat(60000)}x`), '');
  assert.ok(Date.now() - start < 200);
});

test('security: text with replacement patterns cannot splice the page', () => {
  const html = '<!doctype html><html lang="en"><head><meta name="kit-page" content="home"></head><body>SECRET</body></html>';
  const out = injectHead(html, { title: "a $` b $' c $&", description: '$`', lang: 'en' });
  assert.equal(out.split('SECRET').length, 2);
  assert.equal(out.split('kit-page').length, 2);
});

test('security: a visitor email cannot add hidden fields to the reply', () => {
  const href = contactHref('email', { email: 'buyer@shop.co?bcc=spy%40evil.test' });
  assert.equal(href.includes('?'), false);
});

test('security: third-party trackers stay off in a browser signed in to the admin', async () => {
  const code = await readFile(new URL('../site-snippets/kit-tags.js', import.meta.url), 'utf8');
  const run = (keys) => {
    const added = [];
    const node = () => ({ setAttribute() {}, appendChild(x) { added.push(x); }, addEventListener() {}, style: {} });
    const window = { KIT_TAGS: { ga4: 'G-AB12CD34EF', clarity: 'k2abc3d4ef' } };
    const document = { head: node(), documentElement: node(), body: node(), createElement: node, addEventListener() {}, getElementById: () => null, readyState: 'complete', querySelector: () => null, querySelectorAll: () => [] };
    const localStorage = { length: keys.length, key: (i) => keys[i], getItem: () => null, setItem() {} };
    Object.assign(window, { window, document, localStorage, location: { hostname: 'x', pathname: '/' }, setTimeout, clearTimeout });
    vm.runInNewContext(code, window);
    return added.filter((x) => x.src).length;
  };
  assert.ok(run([]) > 0);
  assert.equal(run(['kit:session:my-project']), 0);
});
