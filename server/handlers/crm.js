import { handler, readJson, json, fail, staff, loadPlan, loadSettings, serverDb } from '../core.js';
import { sendLead, loadCrm } from '../crm.js';
import { SECRET_FIELDS, TEST_LEAD, CRMS } from '../../shared/connections.js';

const KEY_RULES = {
  brevoKey: { re: /^xkeysib-[A-Za-z0-9-]{20,}$/, say: 'That does not look like a Brevo API key. It starts with xkeysib-.' },
  mailchimpKey: { re: /^[a-f0-9]{32}-[a-z]{2}\d{1,3}$/, say: 'That does not look like a Mailchimp API key. It ends with a dash and a code, like -us21.' },
  webhookKey: { re: /^\S{16,200}$/, say: 'Use at least 16 characters with no spaces, so the signature cannot be guessed.' },
};

const hintOf = (v) => (v.length >= 12 ? `…${v.slice(-4)}` : '…');

export async function resendLead(env, id) {
  const db = serverDb(env);
  const row = await db.get(`inbox/${id}`);
  if (!row) fail(404, 'That message is not in the Inbox any more.');
  if (row.crm === 'sent') fail(409, 'This one has already been sent.');
  if (row.crmResentAt && Date.now() - row.crmResentAt < 30000) fail(429, 'That was just tried. Give it half a minute.');
  if (row.crmTries >= 20) fail(429, 'This one has been tried many times. Check the CRM settings and add the person there by hand.');
  const [{ crm, secrets }, settings] = await Promise.all([loadCrm(db), loadSettings(env)]);
  const r = await sendLead({ crm, secrets, msg: row, site: { siteName: settings.name, siteUrl: settings.url } });
  if (r.status === 'off') fail(400, 'No CRM is switched on. Pick one on the CRM page first.');
  const patch = { crm: r.status, crmKind: crm.kind, crmNote: r.note || '', crmAt: Date.now(), crmResentAt: Date.now(), crmTries: (row.crmTries || 0) + 1 };
  await db.update(`inbox/${id}`, patch);
  return r;
}

export default handler(async (request, env) => {
  const user = await staff(request, env);
  const body = await readJson(request, 4000);
  const plan = await loadPlan(env, { fresh: true });
  if (!plan.features.crm && !user.super) fail(403, 'Your plan does not include sending leads to a CRM.');
  if (plan.maintenance.on && !user.super) fail(423, plan.maintenance.message || 'Updates are paused for maintenance.');
  const db = serverDb(env);

  if (body.action === 'resend') {
    const id = String(body.id || '');
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) fail(400, 'That message could not be found.');
    const r = await resendLead(env, id);
    return json({ ok: r.status === 'sent', status: r.status, note: r.note || '' });
  }

  if (!user.isOwner) fail(403, 'Only the owner can change the CRM settings.');

  if (body.action === 'saveKey') {
    const field = String(body.field || '').replace(/^crm\./, '');
    if (!SECRET_FIELDS.includes(field)) fail(400, 'Unknown key.');
    const value = String(body.value ?? '').trim();
    if (!value) {
      await db.update('secrets/crm', { [field]: undefined });
      await db.update('config/connections', { [`crm.${field}`]: undefined });
      return json({ hint: '' });
    }
    if (!KEY_RULES[field].re.test(value)) fail(400, KEY_RULES[field].say);
    await db.update('secrets/crm', { [field]: value });
    const hint = hintOf(value);
    await db.update('config/connections', { [`crm.${field}`]: hint });
    return json({ hint });
  }

  if (body.action === 'test') {
    const [{ crm, secrets }, settings] = await Promise.all([loadCrm(db), loadSettings(env)]);
    if (!CRMS[crm.kind]) fail(400, 'Pick where leads should go and fill in its details first.');
    const msg = { ...TEST_LEAD, email: user.email, name: 'Admin test' };
    const r = await sendLead({ crm, secrets, msg, site: { siteName: settings.name, siteUrl: settings.url }, test: true });
    return json({ ok: r.status === 'sent', status: r.status, note: r.note || '' });
  }

  return fail(400, 'Unknown action.');
});
