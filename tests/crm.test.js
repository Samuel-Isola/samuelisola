import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { env, reset, docs, post, authed } from './_mock.js';
import { defaultPlan } from '../shared/plans.js';
import { hubspotRequest, brevoRequest, mailchimpRequest, webhookRequest, checkWebhookUrl, crmMissing, crmReady, crmShows, connectionsDef } from '../shared/connections.js';
import { sendLead, sign } from '../server/crm.js';
import crm from '../server/handlers/crm.js';
import form from '../server/handlers/form.js';
import { buildRules } from '../scripts/rules.js';
import { loadPlan } from '../server/core.js';

const site = { siteName: 'Perfect Fit', siteUrl: 'https://perfectfit.ng' };
const lead = { name: 'Bisi Ade Okoro', email: 'bisi@example.com', phone: '+2348012345678', message: 'Size M?', type: 'order', item: 'Pink dress', company: '', page: 'shop' };

const hits = [];
let respond = () => new Response('{}', { status: 200 });
const base = globalThis.fetch;
globalThis.fetch = async (input, opts = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (/hsforms\.com$|brevo\.com$|mailchimp\.com$|^hooks\.example\.com$/.test(url.host)) {
    hits.push({ url: url.href, method: opts.method, headers: opts.headers, body: opts.body ? JSON.parse(opts.body) : null, redirect: opts.redirect });
    return respond(url);
  }
  return base(input, opts);
};

const owner = { sub: 'owner1', role: 'owner', email: 'ada@example.com' };
const editor = { sub: 'ed1', role: 'editor', email: 'tola@example.com' };
const body = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });
const MC = 'a'.repeat(32) + '-us21';
const BREVO = `xkeysib-${'a1b2c3d4'.repeat(4)}`;

beforeEach(() => {
  hits.length = 0;
  respond = () => new Response('{}', { status: 200 });
  reset({
    'config/plan': defaultPlan('pro'),
    'config/settings': { site: { name: 'Perfect Fit', url: 'https://perfectfit.ng' }, region: { language: 'en-NG', timezone: 'Africa/Lagos', currency: 'NGN' } },
    'users/owner1': { name: 'Ada', role: 'owner', active: true },
    'users/ed1': { name: 'Tola', role: 'editor', active: true },
  });
});

test('crm: HubSpot gets the four fields it expects, the page and the phone as typed', () => {
  const r = hubspotRequest({ portal: '12345678', form: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d' }, lead, site);
  assert.match(r.url, /submit\/12345678\/1a2b3c4d-/);
  const f = Object.fromEntries(r.body.fields.map((x) => [x.name, x.value]));
  assert.deepEqual(Object.keys(f).sort(), ['email', 'firstname', 'message', 'phone']);
  assert.equal(f.message, 'Item: Pink dress\nSize M?');
  assert.equal(r.body.context.pageUri, 'https://perfectfit.ng/shop');
  assert.ok(hubspotRequest({ portal: '1', form: 'x' }, { ...lead, email: '' }, site).skip);
  const local = Object.fromEntries(hubspotRequest({ portal: '1', form: 'x' }, { ...lead, phone: '08012345678' }, site).body.fields.map((x) => [x.name, x.value]));
  assert.equal(local.phone, '08012345678', 'a local number is never rewritten with a wrong +');
});

test('crm: Brevo only gets a phone number that carries a country code', () => {
  assert.equal(brevoRequest({}, lead).body.attributes.SMS, '+2348012345678');
  assert.equal(brevoRequest({}, { ...lead, phone: '08012345678' }).body.attributes.SMS, undefined);
  assert.deepEqual(brevoRequest({ list: '3' }, lead).body.listIds, [3]);
  assert.equal(brevoRequest({}, lead).body.attributes.LASTNAME, 'Ade Okoro');
  assert.ok(brevoRequest({}, { ...lead, email: '', phone: '08012345678' }).skip, 'nothing to identify the contact by');
  assert.equal(brevoRequest({}, { ...lead, email: '', phone: '2348012345678' }).body.attributes.SMS, '+2348012345678');
});

test('crm: Mailchimp needs an email, uses the right data centre and asks people to confirm by default', () => {
  const r = mailchimpRequest({ list: 'a1b2c3d4e5' }, lead, MC);
  assert.equal(r.url, 'https://us21.api.mailchimp.com/3.0/lists/a1b2c3d4e5/members');
  assert.equal(r.method, 'POST');
  assert.equal(r.body.status, 'pending');
  assert.equal(mailchimpRequest({ list: 'a1b2c3d4e5', status: 'subscribed' }, lead, MC).body.status, 'subscribed');
  assert.ok(mailchimpRequest({ list: 'x' }, { ...lead, email: '' }, MC).skip);
  assert.ok(mailchimpRequest({ list: 'x' }, lead, 'nodash').skip);
});

test('crm: webhook addresses that point inside a network are refused', () => {
  for (const bad of ['http://hooks.zapier.com/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://10.0.0.5/x', 'https://192.168.1.2/x', 'https://172.20.0.1/x', 'https://[::1]/x', 'https://intranet/x', 'https://user:pw@hooks.example.com/x', 'https://hooks.example.com:8443/x', 'https://2130706433/x', 'https://printer.local/x', 'nonsense']) {
    assert.ok(checkWebhookUrl(bad), `${bad} should be refused`);
  }
  for (const good of ['https://hooks.zapier.com/hooks/catch/1/abc/', 'https://hook.eu1.make.com/abc', 'https://n8n.example.com/webhook/x']) assert.equal(checkWebhookUrl(good), null, good);
  assert.ok(webhookRequest({ url: 'https://localhost/x' }, lead, site).skip);
});

test('crm: readiness and which fields show follow the chosen tool', () => {
  assert.deepEqual(crmMissing({ crm: { kind: 'hubspot', hubspotPortal: '123456' } }), ['Form ID']);
  assert.equal(crmReady({ crm: { kind: 'brevo', brevoKey: '…abcd' } }), true);
  assert.equal(crmReady({ crm: { kind: 'none' } }), false);
  assert.equal(crmShows('mailchimp', 'mailchimpList'), true);
  assert.equal(crmShows('mailchimp', 'brevoKey'), false);
  assert.equal(crmShows('none', 'hubspotForm'), false);
  assert.equal(crmShows('none', 'kind'), true);
  assert.ok(connectionsDef.sections.crm.fields.brevoKey.type === 'secret');
});

test('crm: sending uses each tool\'s own sign-in and never follows a redirect', async () => {
  const secrets = { brevoKey: BREVO, mailchimpKey: MC, webhookKey: 'a-long-signing-secret' };
  assert.equal((await sendLead({ crm: { kind: 'brevo', brevoKey: '…x' }, secrets, msg: lead, site })).status, 'sent');
  assert.equal(hits.at(-1).headers['api-key'], BREVO);
  assert.equal(hits.at(-1).redirect, 'manual');

  await sendLead({ crm: { kind: 'mailchimp', mailchimpKey: '…x', mailchimpList: 'a1b2c3d4e5' }, secrets, msg: lead, site });
  assert.equal(hits.at(-1).headers.Authorization, `Basic ${btoa(`kit:${MC}`)}`);

  await sendLead({ crm: { kind: 'hubspot', hubspotPortal: '12345678', hubspotForm: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d' }, secrets, msg: lead, site });
  assert.equal(hits.at(-1).headers.Authorization, undefined, 'the HubSpot forms API needs no key');

  await sendLead({ crm: { kind: 'webhook', webhookUrl: 'https://hooks.example.com/x' }, secrets, msg: lead, site });
  const h = hits.at(-1);
  assert.equal(h.body.event, 'lead');
  assert.equal(h.body.lead.email, 'bisi@example.com');
  assert.equal(h.headers['X-Kit-Signature'], `sha256=${await sign('a-long-signing-secret', JSON.stringify(h.body))}`);

  respond = () => new Response('', { status: 302, headers: { Location: 'https://169.254.169.254/' } });
  const redirected = await sendLead({ crm: { kind: 'webhook', webhookUrl: 'https://hooks.example.com/x' }, secrets, msg: lead, site });
  assert.equal(redirected.status, 'failed');
  assert.match(redirected.note, /somewhere else/);
});

test('crm: failures come back in plain words and a slow tool does not hold the lead up', async () => {
  const crmB = { kind: 'brevo', brevoKey: '…x' };
  const secrets = { brevoKey: BREVO };
  respond = () => new Response('{"message":"Key not found"}', { status: 401 });
  assert.match((await sendLead({ crm: crmB, secrets, msg: lead, site })).note, /did not accept the key/);
  respond = () => new Response('{"message":"Invalid phone number"}', { status: 400 });
  assert.match((await sendLead({ crm: crmB, secrets, msg: lead, site })).note, /Brevo said: Invalid phone number/);
  respond = () => new Response('{}', { status: 503 });
  assert.match((await sendLead({ crm: crmB, secrets, msg: lead, site })).note, /problem on its side/);
  respond = () => new Response('{"message":"internal detail"}', { status: 400 });
  const w = await sendLead({ crm: { kind: 'webhook', webhookUrl: 'https://hooks.example.com/x' }, secrets, msg: lead, site });
  assert.doesNotMatch(w.note, /internal detail/, 'what a webhook answers is never shown');
  const dead = await sendLead({ crm: crmB, secrets, msg: lead, site, fetchImpl: async () => { throw new Error('boom'); } });
  assert.match(dead.note, /Could not reach Brevo/);
  const noKey = await sendLead({ crm: crmB, secrets: {}, msg: lead, site });
  assert.match(noKey.note, /needs its key/);
  assert.equal((await sendLead({ crm: { kind: 'none' }, secrets, msg: lead, site })).status, 'off');
});

test('crm: only the owner can save a key, and the key itself never reaches the settings', async () => {
  assert.equal((await body(await crm(await authed(editor, { action: 'saveKey', field: 'crm.brevoKey', value: BREVO }), env))).status, 403);
  assert.equal((await body(await crm(await authed(owner, { action: 'saveKey', field: 'crm.brevoKey', value: 'short' }), env))).status, 400);
  assert.equal((await body(await crm(await authed(owner, { action: 'saveKey', field: 'crm.kind', value: BREVO }), env))).status, 400);
  const r = await body(await crm(await authed(owner, { action: 'saveKey', field: 'crm.brevoKey', value: ` ${BREVO} ` }), env));
  assert.equal(r.status, 200);
  assert.equal(r.hint, `…${BREVO.slice(-4)}`);
  assert.equal(docs.get('secrets/crm').brevoKey, BREVO);
  assert.equal(docs.get('config/connections').crm.brevoKey, r.hint);
  assert.ok(!JSON.stringify(docs.get('config/connections')).includes(BREVO));
  await crm(await authed(owner, { action: 'saveKey', field: 'crm.brevoKey', value: '' }), env);
  assert.equal(docs.get('secrets/crm').brevoKey, undefined);
  assert.equal(docs.get('config/connections').crm.brevoKey, undefined);
});

test('crm: the Mailchimp key must look like a Mailchimp key, and a short webhook secret is refused', async () => {
  assert.equal((await body(await crm(await authed(owner, { action: 'saveKey', field: 'crm.mailchimpKey', value: 'abc-us21' }), env))).status, 400);
  assert.equal((await body(await crm(await authed(owner, { action: 'saveKey', field: 'crm.mailchimpKey', value: MC }), env))).status, 200);
  assert.equal((await body(await crm(await authed(owner, { action: 'saveKey', field: 'crm.webhookKey', value: 'tiny' }), env))).status, 400);
});

test('crm: a plan without the CRM feature is turned away', async () => {
  reset({ 'config/plan': { ...defaultPlan('starter') }, 'users/owner1': { name: 'Ada', role: 'owner', active: true } });
  const r = await body(await crm(await authed(owner, { action: 'saveKey', field: 'crm.brevoKey', value: BREVO }), env));
  assert.equal(r.status, 403);
});

test('crm: the test lead goes to the owner\'s own email and says plainly what went wrong', async () => {
  docs.set('config/connections', { crm: { kind: 'brevo', brevoKey: '…abcd' } });
  docs.set('secrets/crm', { brevoKey: BREVO });
  const ok = await body(await crm(await authed(owner, { action: 'test' }), env));
  assert.equal(ok.ok, true);
  assert.equal(hits.at(-1).body.email, 'ada@example.com');
  respond = () => new Response('{"message":"Key not found"}', { status: 401 });
  const bad = await body(await crm(await authed(owner, { action: 'test' }), env));
  assert.equal(bad.ok, false);
  assert.match(bad.note, /did not accept the key/);
  docs.set('config/connections', { crm: { kind: 'none' } });
  assert.equal((await body(await crm(await authed(owner, { action: 'test' }), env))).status, 400);
});

test('crm: a form message is saved first, then forwarded, and marked in the Inbox', async () => {
  docs.set('config/connections', { crm: { kind: 'brevo', brevoKey: '…abcd' } });
  docs.set('secrets/crm', { brevoKey: BREVO });
  const r = await body(await form(post({ name: 'Bisi', email: 'bisi@example.com', message: 'Hi', startedAt: Date.now() - 10000 }), env));
  assert.equal(r.status, 200);
  assert.equal(hits.length, 1);
  const [id, row] = [...docs.entries()].find(([k]) => k.startsWith('inbox/'));
  assert.equal(row.crm, 'sent');
  assert.equal(row.crmKind, 'brevo');
  assert.ok(id);
});

test('crm: with the tool down the visitor still gets a yes and the lead waits in the Inbox to be sent again', async () => {
  docs.set('config/connections', { crm: { kind: 'brevo', brevoKey: '…abcd' } });
  docs.set('secrets/crm', { brevoKey: BREVO });
  respond = () => new Response('{}', { status: 503 });
  const r = await body(await form(post({ name: 'Bisi', email: 'bisi@example.com', startedAt: Date.now() - 10000 }), env));
  assert.equal(r.status, 200);
  const [path, row] = [...docs.entries()].find(([k]) => k.startsWith('inbox/'));
  assert.equal(row.crm, 'failed');
  assert.match(row.crmNote, /problem on its side/);

  respond = () => new Response('{}', { status: 201 });
  assert.equal((await body(await crm(await authed(editor, { action: 'resend', id: path.split('/')[1] }), env))).ok, true);
  assert.equal(docs.get(path).crm, 'sent');
  assert.equal((await body(await crm(await authed(editor, { action: 'resend', id: 'nope-nope' }), env))).status, 404);
});

test('crm: with no CRM chosen, or a plan without it, nothing is sent and the Inbox row stays plain', async () => {
  await form(post({ name: 'Bisi', email: 'bisi@example.com', startedAt: Date.now() - 10000 }), env);
  docs.set('config/connections', { crm: { kind: 'none' } });
  await form(post({ name: 'Tayo', email: 'tayo@example.com', startedAt: Date.now() - 10000 }), env);
  reset({ 'config/plan': defaultPlan('growth'), 'config/connections': { crm: { kind: 'brevo', brevoKey: '…x' } }, 'secrets/crm': { brevoKey: BREVO } });
  await form(post({ name: 'Kemi', email: 'kemi@example.com', startedAt: Date.now() - 10000 }), env);
  assert.equal(hits.length, 1, 'only the growth plan forwards');
  reset({ 'config/plan': { ...defaultPlan('growth'), features: { ...defaultPlan('growth').features, crm: false } }, 'config/connections': { crm: { kind: 'brevo', brevoKey: '…x' } }, 'secrets/crm': { brevoKey: BREVO } });
  await loadPlan(env, { fresh: true });
  const before = hits.length;
  await form(post({ name: 'Ife', email: 'ife@example.com', startedAt: Date.now() - 10000 }), env);
  assert.equal(hits.length, before);
  assert.ok([...docs.entries()].filter(([k]) => k.startsWith('inbox/')).every(([, v]) => v.crm === undefined));
});

test('rules: the CRM settings are owner-only, secrets are closed to every browser, and the key field only holds a hint', () => {
  const rules = buildRules();
  assert.match(rules, /match \/secrets\/\{doc\} \{ allow read, write: if false; \}/);
  assert.match(rules, /match \/config\/connections \{\s+allow read: if isOwner\(\);\s+allow create, update: if isOwner\(\) && !paused\(\) && has\('crm'\)/);
  assert.match(rules, /d\.crm\.brevoKey\.size\(\) <= 24/);
});
