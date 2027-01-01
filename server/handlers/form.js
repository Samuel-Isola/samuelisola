import { handler, readJson, json, fail, loadPlan, loadSettings, serverDb, dayKey, sameSite, clientIp, ipGroups, projectId, sha1Hex } from '../core.js';
import { newId } from '../../shared/content.js';
import { sendLead, loadCrm } from '../crm.js';
import { types } from '../../shared/schema.js';
import { readAnswers, signupState } from '../../shared/signup.js';
import { safeId } from '../../shared/safe.js';
import { cleanForms, cleanApplication, gateState, closedText, readApplication } from '../../shared/forms.js';
import { cleanPopups } from '../../shared/popups.js';
import { cleanFrom } from '../../shared/links.js';
import { readReview } from '../../shared/reviews.js';
import { burstLimit, countAt, bump, room, take, resetSpent } from '../limits.js';

const PER_HOUR = 8;
const PER_HOUR_NETWORK = 24;
const PER_DAY = 300;

const TYPES = ['order', 'bulk', 'enquiry'];
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

const PREFERS = ['whatsapp', 'call', 'sms', 'email'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const TOO_MANY = 'That is a lot of messages in a short time. Please try again in an hour, or contact us directly.';
const DAY_FULL = "We can't take more messages today. Please contact us directly.";
const burst = burstLimit(30, 10 * 60000);
export const resetFormLimits = () => { burst.reset(); resetSpent(); };

async function claimPlace(db, key, gate, day) {
  const state = gateState(gate, Date.now(), 0);
  if (state !== 'open') fail(409, closedText(gate, state));
  const path = `limits/form_${key}`;
  if (gate.limit && await countAt(db, path) >= gate.limit) fail(409, closedText(gate, 'full'));
  const n = await bump(db, path, day);
  if (gate.limit && n > gate.limit) fail(409, closedText(gate, 'full'));
}

async function applicationMessage(db, plan, b) {
  if (!plan.features.forms) fail(403, 'This form is not switched on.');
  const id = safeId(b.form);
  const [draft, live] = await Promise.all([db.get('config/forms'), db.get('config/formsLive')]);
  const current = cleanForms(draft || {}).applications.find((a) => a.id === id);
  const published = (live?.applications || []).find((a) => a.id === id);
  const app = published ? cleanApplication(published) : current;
  if (!id || !app || !current) fail(404, 'This form is not available any more.');
  const gate = { ...app, open: current.open, closes: current.closes, limit: current.limit, closedMessage: current.closedMessage };
  const state = gateState(gate, Date.now(), 0);
  if (state !== 'open') fail(409, closedText(gate, state));
  const { answers, contact, problem, field } = readApplication(app, b.answers);
  if (problem) fail(400, problem, field ? { field } : undefined);
  const msg = {
    type: 'application',
    form: id,
    item: app.title,
    itemId: id,
    name: clip(contact.name, 80),
    phone: contact.phone,
    email: contact.email,
    answers,
    message: clip(answers.map((a) => `${a.label}: ${a.value}`).join(' | '), 1000),
    page: clip(b.page, 40),
    stage: 'new',
    status: 'new',
    createdAt: Date.now(),
  };
  return { msg, gate };
}

async function popupMessage(db, plan, b) {
  if (!plan.features.popups) fail(403, 'This form is not switched on.');
  const popup = cleanPopups((await db.get('config/popups')) || {}).items.find((p) => p.id === safeId(b.popup));
  const now = Date.now();
  if (!popup || !popup.on || !popup.fields.length || (popup.from && now < popup.from) || (popup.to && now > popup.to)) fail(404, 'This offer is not available any more.');
  const msg = contactMessage({ ...b, type: 'enquiry', name: popup.fields.includes('name') && b.name ? b.name : 'Popup sign-up', prefers: '', message: `Signed up from the popup "${popup.name}"` });
  return { ...msg, type: 'popup', item: popup.name, itemId: popup.id };
}

async function signupMessage(db, b) {
  const list = String(b.list || '');
  const def = Object.hasOwn(types, list) ? types[list] : null;
  const id = String(b.id || '');
  if (!def?.signup || !/^[\w-]{1,64}$/.test(id)) fail(400, 'This sign-up could not be found.');
  const entry = await db.get(`${list}/${id}`);
  if (!entry || entry.status !== 'live') fail(404, 'This sign-up is not available any more.');
  if (signupState(def.signup, entry) !== 'open') fail(409, 'Sign-ups are closed.');
  const { answers, contact, problem } = readAnswers(entry[def.signup.questions], b.answers);
  if (problem) fail(400, problem);
  return {
    type: 'signup',
    list,
    itemId: id,
    item: clip(entry[def.title], 80),
    name: clip(contact.name, 80),
    phone: contact.phone,
    email: contact.email,
    answers,
    message: clip(answers.map((a) => `${a.label}: ${a.value}`).join(' | '), 1000),
    page: clip(b.page, 40),
    status: 'new',
    createdAt: Date.now(),
  };
}

function reviewMessage(plan, b) {
  if (!plan.features.reviews) fail(403, 'This form is not switched on.');
  const { value, error } = readReview(b);
  if (error) fail(400, error);
  const now = Date.now();
  return { ...value, type: 'review', phone: '', email: '', page: 'review', status: 'new', createdAt: now, reviewAt: now };
}

function contactMessage(b) {
  const msg = {
    type: TYPES.includes(b.type) ? b.type : 'enquiry',
    name: clip(b.name, 60),
    phone: clip(b.phone, 20).replace(/[^\d+]/g, ''),
    email: clip(b.email, 120).toLowerCase(),
    prefers: PREFERS.includes(b.prefers) ? b.prefers : '',
    company: clip(b.company, 80),
    item: clip(b.item, 80),
    itemId: clip(b.itemId, 40),
    size: clip(b.size, 20),
    qty: Math.max(0, Math.min(100000, Number.parseInt(b.qty, 10) || 0)),
    message: clip(b.message, 1000),
    page: clip(b.page, 40),
    status: 'new',
    createdAt: Date.now(),
  };
  if (!msg.name) fail(400, 'Please add your name.');
  if (msg.phone && !/^\+?\d{7,15}$/.test(msg.phone)) fail(400, 'Please check the phone number. Include the country code, like +234.');
  if (msg.email && !EMAIL_RE.test(msg.email)) fail(400, 'Please check the email address.');
  if (!msg.phone && !msg.email) fail(400, 'Please add a phone number or an email address so we can reply.');
  if (msg.prefers === 'email' && !msg.email) fail(400, 'You chose email for the reply. Please add your email address.');
  if (['whatsapp', 'call', 'sms'].includes(msg.prefers) && !msg.phone) fail(400, 'Please add your phone number so we can reply the way you chose.');
  return msg;
}

export default handler(async (request, env, ctx = {}) => {
  const settings = await loadSettings(env);
  if (!sameSite(request, settings.url)) fail(403, 'This form only works on the website it belongs to.');
  const b = await readJson(request, 40000);
  if (!b || typeof b !== 'object') fail(400, 'That request could not be read.');
  const age = b.elapsed !== undefined ? Number(b.elapsed) : b.startedAt ? Date.now() - Number(b.startedAt) : null;
  if (b.website || (age !== null && age > -2000 && age < 2500)) return json({ ok: true });

  const ip = ipGroups(clientIp(request, env));
  burst(ip.one, TOO_MANY);
  const plan = await loadPlan(env);
  if (!plan.features.inbox) fail(403, 'This form is not switched on.');

  const special = ['signup', 'application', 'popup', 'review'].includes(b.type);
  let msg = special ? null : contactMessage(b);
  let gate = null;

  const db = serverDb(env);
  const day = dayKey(Date.now(), settings.timezone);
  const hour = Math.floor(Date.now() / 3600000);
  const cap = Number(env.FORM_DAILY_LIMIT) || PER_DAY;
  const all = `limits/day_${day}`;
  const key = async (address) => (await sha1Hex(`${address}|${projectId(env)}|${day}`)).slice(0, 24);
  const own = `limits/ip_${await key(ip.one)}_${hour}`;
  const network = ip.wide ? `limits/net_${await key(ip.wide)}_${hour}` : '';

  await room(db, all, cap, DAY_FULL);
  await room(db, own, PER_HOUR, TOO_MANY);
  if (network) await room(db, network, PER_HOUR_NETWORK, TOO_MANY);

  if (b.type === 'signup') msg = await signupMessage(db, b);
  else if (b.type === 'application') ({ msg, gate } = await applicationMessage(db, plan, b));
  else if (b.type === 'popup') msg = await popupMessage(db, plan, b);
  else if (b.type === 'review') msg = reviewMessage(plan, b);
  else gate = cleanForms((await db.get('config/forms')) || {}).forms[msg.type] || null;

  await take(db, own, PER_HOUR, day, TOO_MANY);
  if (network) await take(db, network, PER_HOUR_NETWORK, day, TOO_MANY);
  if (gate) await claimPlace(db, msg.type === 'application' ? msg.form : msg.type, gate, day);
  await take(db, all, cap, day, DAY_FULL);

  Object.assign(msg, cleanFrom(b));
  const id = newId();
  await db.commit([{ op: 'create', path: `inbox/${id}`, data: msg }]);
  if (msg.type === 'review') return json({ ok: true });
  if (plan.features.insights) {
    await db.commit([{ op: 'increment', path: `insights/${day}`, data: { forms: 1 }, set: { date: day } }])
      .catch((e) => console.error('form count', e?.message));
  }

  if (plan.features.crm) {
    const forward = async () => {
      try {
        const { crm, secrets } = await loadCrm(db);
        if (!crm.kind || crm.kind === 'none') return;
        const r = await sendLead({ crm, secrets, msg, site: { siteName: settings.name, siteUrl: settings.url } });
        if (r.status === 'off') return;
        await db.update(`inbox/${id}`, { crm: r.status, crmKind: crm.kind, crmNote: r.note || '', crmAt: Date.now() });
      } catch (e) {
        console.error('crm forward', e?.message);
      }
    };
    if (typeof ctx.waitUntil === 'function') ctx.waitUntil(forward());
    else await forward();
  }
  return json({ ok: true });
});
