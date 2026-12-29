const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export const CRMS = {
  hubspot: { label: 'HubSpot', needs: ['hubspotPortal', 'hubspotForm'], email: true },
  brevo: { label: 'Brevo', needs: ['brevoKey'], secrets: ['brevoKey'] },
  mailchimp: { label: 'Mailchimp', needs: ['mailchimpList', 'mailchimpKey'], secrets: ['mailchimpKey'], email: true },
  webhook: { label: 'Webhook (Zapier, Make, n8n and others)', needs: ['webhookUrl'], secrets: ['webhookKey'] },
};

export const SECRET_FIELDS = ['brevoKey', 'mailchimpKey', 'webhookKey'];

const FIELD_LABEL = {
  hubspotPortal: 'Hub ID',
  hubspotForm: 'Form ID',
  brevoKey: 'API key',
  mailchimpList: 'Audience ID',
  mailchimpKey: 'API key',
  webhookUrl: 'Webhook address',
};

export const crmShows = (kind, field) => {
  if (field === 'kind' || field === 'note') return true;
  return field.startsWith(kind);
};

export const connectionsDef = {
  sections: {
    crm: {
      label: 'Send new leads to your CRM',
      fields: {
        kind: {
          type: 'select',
          label: 'Where should new leads go?',
          options: [{ value: 'none', label: 'Nowhere, they stay in the Inbox' }, ...Object.entries(CRMS).map(([value, c]) => ({ value, label: c.label }))],
          help: 'Every enquiry and order still lands in your Inbox first. This sends a copy to the tool you pick, a moment later. If the tool is down, the Inbox keeps the lead and marks it as not sent.',
        },
        hubspotPortal: {
          type: 'code', label: 'HubSpot Hub ID', max: 12, pattern: '^[0-9]{4,12}$', placeholder: '12345678', find: ['submit/([0-9]{4,12})/', 'hs-scripts\\.com/([0-9]{4,12})', 'portalId["\']?\\s*[:=]\\s*["\']?([0-9]{4,12})'],
          patternMessage: "That doesn't look like a HubSpot Hub ID. It is a number, like 12345678.",
          help: 'Click your account name at the top right in HubSpot. The Hub ID is shown there.',
        },
        hubspotForm: {
          type: 'code', label: 'HubSpot form ID', max: 40, pattern: `^${UUID}$`, case: 'lower', placeholder: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', find: [`(${UUID})`],
          patternMessage: "That doesn't look like a HubSpot form ID. It is a long code with dashes.",
          help: 'Create a form in HubSpot with the fields email, firstname, phone and message, then copy its ID from the form link or the embed code. HubSpot refuses a lead that has a field the form does not have, so add all four.',
        },
        brevoKey: { type: 'secret', label: 'Brevo API key', placeholder: 'Paste the key from Brevo', help: 'In Brevo, open SMTP and API, then API keys, and create one for this site. Contacts are added with their name and phone number. The message text is not sent, because Brevo has nowhere to put it.' },
        brevoList: {
          type: 'code', label: 'Brevo list ID (optional)', max: 10, pattern: '^[0-9]{1,10}$', placeholder: '3',
          patternMessage: 'The list ID is a number, like 3.',
          help: 'Leave empty to add contacts without putting them in a list. Brevo shows each list number in the list table.',
        },
        mailchimpKey: { type: 'secret', label: 'Mailchimp API key', placeholder: 'Paste the key from Mailchimp', help: 'In Mailchimp, open your profile, then Extras, then API keys. It ends with a dash and a short code, like -us21.' },
        mailchimpList: {
          type: 'code', label: 'Mailchimp audience ID', max: 14, pattern: '^[a-f0-9]{8,14}$', case: 'lower', placeholder: 'a1b2c3d4e5',
          patternMessage: 'The audience ID is a short code of letters a to f and numbers.',
          help: 'In Mailchimp, open Audience, then Settings, then Audience name and defaults. Mailchimp only takes people who left an email address.',
        },
        mailchimpStatus: {
          type: 'select', label: 'How should people be added?',
          options: [{ value: 'pending', label: 'They confirm by email first (recommended)' }, { value: 'subscribed', label: 'Added straight away' }],
          help: 'Choose straight away only if your form already tells people they will get emails from you. Otherwise Mailchimp can penalise the account.',
        },
        webhookUrl: {
          type: 'url', label: 'Webhook address', max: 300,
          help: 'The address your tool gives you for catching data, like a Zapier "Catch Hook" or a Make "Custom webhook". It must start with https. Each lead is sent as JSON.',
        },
        webhookKey: { type: 'secret', label: 'Signing key (optional)', placeholder: 'Any long random text', help: 'If you set one, each request carries an X-Kit-Signature header your tool can check, so it knows the lead came from your site.' },
      },
    },
  },
};

export const crmMissing = (conn = {}) => {
  const c = conn.crm || {};
  const need = CRMS[c.kind]?.needs || [];
  return need.filter((f) => !c[f]).map((f) => FIELD_LABEL[f]).filter(Boolean);
};

export const crmReady = (conn) => {
  const kind = conn?.crm?.kind;
  return !!CRMS[kind] && crmMissing(conn).length === 0;
};

const firstName = (name) => String(name || '').trim();
const plus = (phone) => {
  const d = String(phone || '').replace(/[^\d]/g, '');
  return d ? `+${d}` : '';
};
const hasCountry = (phone) => {
  const s = String(phone || '');
  if (s.startsWith('+')) return true;
  return /^[1-9]\d{9,14}$/.test(s);
};

const trim200 = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 200);

export function leadFields(msg) {
  return {
    name: String(msg.name || ''),
    email: String(msg.email || ''),
    phone: String(msg.phone || ''),
    message: String(msg.message || ''),
    type: String(msg.type || 'enquiry'),
    item: String(msg.item || ''),
    company: String(msg.company || ''),
    page: String(msg.page || ''),
  };
}

export function hubspotRequest({ portal, form }, msg, { siteName, siteUrl }) {
  if (!msg.email) return { skip: 'HubSpot needs an email address and this lead has none.' };
  const f = leadFields(msg);
  const fields = [['email', f.email], ['firstname', firstName(f.name)]];
  if (f.phone) fields.push(['phone', f.phone]);
  const body = [f.item && `Item: ${f.item}`, f.message].filter(Boolean).join('\n');
  if (body) fields.push(['message', body]);
  let pageUri = siteUrl || '';
  try { pageUri = new URL(f.page ? `/${f.page}` : '/', siteUrl).href; } catch { }
  return {
    url: `https://api.hsforms.com/submissions/v3/integration/submit/${encodeURIComponent(portal)}/${encodeURIComponent(form)}`,
    headers: {},
    body: {
      fields: fields.map(([name, value]) => ({ objectTypeId: '0-1', name, value })),
      context: { pageUri, pageName: trim200(siteName) },
      submittedAt: Date.now(),
    },
  };
}

export function brevoRequest({ list }, msg) {
  const f = leadFields(msg);
  const attributes = {};
  const [first, ...rest] = firstName(f.name).split(/\s+/);
  if (first) attributes.FIRSTNAME = first;
  if (rest.length) attributes.LASTNAME = rest.join(' ');
  if (f.phone && hasCountry(f.phone)) attributes.SMS = plus(f.phone);
  if (!f.email && !attributes.SMS) return { skip: 'Brevo needs an email address, or a phone number that includes the country code.' };
  const body = { attributes, updateEnabled: false };
  if (f.email) body.email = f.email;
  if (list) body.listIds = [Number(list)];
  return { url: 'https://api.brevo.com/v3/contacts', method: 'POST', body };
}

export function mailchimpRequest({ list, status }, msg, key) {
  if (!msg.email) return { skip: 'Mailchimp needs an email address and this lead has none.' };
  const dc = String(key || '').split('-')[1] || '';
  if (!/^[a-z]{2}\d{1,3}$/.test(dc)) return { skip: 'The Mailchimp API key looks wrong. It should end with a dash and a code, like -us21.' };
  const email = String(msg.email).toLowerCase();
  const body = { email_address: email, status: status === 'subscribed' ? 'subscribed' : 'pending' };
  const [first, ...rest] = firstName(msg.name).split(/\s+/);
  const merge = {};
  if (first) merge.FNAME = first;
  if (rest.length) merge.LNAME = rest.join(' ');
  if (Object.keys(merge).length) body.merge_fields = merge;
  return {
    url: `https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(list)}/members`,
    method: 'POST',
    body,
    basic: key,
  };
}

const isIpv4 = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
const privateV4 = (h) => {
  const [a, b] = h.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || a >= 224;
};

export function checkWebhookUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return 'That is not a web address.'; }
  if (u.protocol !== 'https:') return 'The webhook address must start with https.';
  if (u.username || u.password) return 'Remove the user name and password from the webhook address.';
  if (u.port && u.port !== '443') return 'The webhook address must use the normal https port.';
  const h = u.hostname.toLowerCase().replace(/\.+$/, '');
  if (h.startsWith('[') || h.includes(':')) return 'Use a web address with a name, not an IPv6 number.';
  if (isIpv4(h) ? privateV4(h) : (!h.includes('.') || /(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/.test(h))) return 'That address points inside a private network, so it cannot be used.';
  if (/^(\d+|0x[0-9a-f]+)$/i.test(h.split('.').pop())) return 'Use a web address with a name, not a number.';
  return null;
}

export function webhookRequest({ url }, msg, { siteName, siteUrl }, { test = false } = {}) {
  const bad = checkWebhookUrl(url);
  if (bad) return { skip: bad };
  return {
    url,
    method: 'POST',
    sign: true,
    body: {
      event: test ? 'test' : 'lead',
      sentAt: new Date().toISOString(),
      site: { name: siteName || '', url: siteUrl || '' },
      lead: leadFields(msg),
    },
  };
}

export const TEST_LEAD = {
  name: 'Admin test',
  email: 'admin-test@example.com',
  phone: '',
  message: 'This is a test lead sent from your site admin. You can delete it.',
  type: 'enquiry',
  item: '',
  company: '',
  page: '',
};
