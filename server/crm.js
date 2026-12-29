import { CRMS, hubspotRequest, brevoRequest, mailchimpRequest, webhookRequest, crmMissing } from '../shared/connections.js';

const TIMEOUT = 5000;
const enc = new TextEncoder();

const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

const clip = (s, n = 160) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

function why(kind, status, data) {
  const label = CRMS[kind].label;
  if (status === 401 || status === 403) return kind === 'webhook' ? 'The webhook address refused the lead. Check that the address is still active.' : `${label} did not accept the key. Check it and save it again.`;
  if (status === 404) {
    if (kind === 'hubspot') return 'HubSpot could not find that form. Check the Hub ID and the form ID.';
    if (kind === 'mailchimp') return 'Mailchimp could not find that audience. Check the audience ID.';
    return kind === 'webhook' ? 'The webhook address was not found. Check that it is copied in full.' : `${label} could not find what we asked for. Check the details you saved.`;
  }
  if (status === 429) return `${label} is busy right now. Send this one again in a few minutes.`;
  if (status >= 500) return `${label} had a problem on its side. Send this one again in a few minutes.`;
  if (kind === 'webhook') return `The webhook address answered with an error (${status}).`;
  const said = clip(data?.errors?.[0]?.message || data?.detail || data?.message || data?.title);
  return said ? `${label} said: ${said}` : `${label} refused the lead (${status}).`;
}

export async function sendLead({ crm = {}, secrets = {}, msg, site = {}, test = false, fetchImpl }) {
  const kind = crm.kind;
  if (!CRMS[kind]) return { status: 'off' };
  const missing = crmMissing({ crm });
  if (missing.length) return { status: 'failed', note: `Fill in the ${missing.join(' and ')} on the CRM page first.` };
  const needKey = CRMS[kind].secrets?.find((k) => CRMS[kind].needs.includes(k));
  if (needKey && !secrets[needKey]) return { status: 'failed', note: `${CRMS[kind].label} needs its key. Save the key on the CRM page first.` };

  let req;
  if (kind === 'hubspot') req = hubspotRequest({ portal: crm.hubspotPortal, form: crm.hubspotForm }, msg, site);
  else if (kind === 'brevo') req = brevoRequest({ list: crm.brevoList }, msg);
  else if (kind === 'mailchimp') req = mailchimpRequest({ list: crm.mailchimpList, status: crm.mailchimpStatus }, msg, secrets.mailchimpKey);
  else req = webhookRequest({ url: crm.webhookUrl }, msg, site, { test });
  if (req.skip) return { status: 'skipped', note: req.skip };

  const body = JSON.stringify(req.body);
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', ...(req.headers || {}) };
  if (kind === 'brevo') headers['api-key'] = secrets.brevoKey;
  if (req.basic) headers.Authorization = `Basic ${btoa(`kit:${req.basic}`)}`;
  if (req.sign && secrets.webhookKey) headers['X-Kit-Signature'] = `sha256=${await sign(secrets.webhookKey, body)}`;

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await (fetchImpl || fetch)(req.url, { method: req.method || 'POST', headers, body, redirect: 'manual', signal: ctl.signal });
    if (res.status >= 200 && res.status < 300) return { status: 'sent' };
    if (res.status >= 300 && res.status < 400) return { status: 'failed', note: 'The address sent us somewhere else, so the lead was not delivered. Use the final address.' };
    const data = kind === 'webhook' ? null : await res.json().catch(() => null);
    if (res.status === 400 && (data?.code === 'duplicate_parameter' || data?.title === 'Member Exists')) {
      return test ? { status: 'sent' } : { status: 'skipped', note: `Already a contact in ${CRMS[kind].label}, so their details were left as they were.` };
    }
    return { status: 'failed', note: why(kind, res.status, data) };
  } catch (e) {
    return { status: 'failed', note: e?.name === 'AbortError' ? `${CRMS[kind].label} did not answer in time. Send this one again in a few minutes.` : `Could not reach ${CRMS[kind].label}. Send this one again in a few minutes.` };
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCrm(db) {
  const [conn, secrets] = await Promise.all([db.get('config/connections'), db.get('secrets/crm')]);
  return { crm: conn?.crm || {}, secrets: secrets || {} };
}
