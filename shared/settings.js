import { CHANNEL_OPTIONS } from './contact.js';
import { safeColor, plainText } from './safe.js';
import { IDLE_CHOICES, SESSION } from './session.js';

const NEEDS = { whatsapp: 'whatsapp', call: 'phone', sms: 'phone', email: 'email' };

export const settingsDef = {
  sections: {
    site: {
      label: 'Your site',
      fields: {
        name: { type: 'text', label: 'Site name', required: true, max: 40, help: 'Your business name as it shows on the website, in Google results and at the top of this admin.' },
        url: { type: 'url', label: 'Website address', required: true, placeholder: 'https://yourshop.com', help: 'The full address with https://. Login links and the website forms use it, so change it here when you move to a new domain.' },
        brandColor: { type: 'color', label: 'Brand colour', help: 'Offered as an accent colour on the Appearance page.' },
      },
    },
    region: {
      label: 'Language, time zone and currency',
      fields: {
        language: { type: 'locale', label: 'Site language', required: true, help: 'The language your website is written in. It also sets how dates and numbers are written.' },
        timezone: { type: 'timezone', label: 'Time zone', required: true, help: 'Where the business runs. Scheduled drops, Insights days and the announcement end date all follow this clock.' },
        currency: { type: 'currency', label: 'Currency', required: true, help: 'Every price on the website and in this admin uses it. Changing it does not convert prices you already entered.' },
      },
    },
    security: {
      label: 'Sign-in safety',
      fields: {
        idleMinutes: { type: 'select', label: 'Sign out after no activity for', options: IDLE_CHOICES.map((n) => ({ value: String(n), label: `${n} minutes` })), help: 'Leaving the admin tab for 10 minutes (or less, if you pick less) also signs you out. Everyone signs in again after 12 hours.' },
      },
    },
  },
};

export const projectDef = {
  sections: {
    owner: {
      label: 'Project owner',
      fields: {
        name: { type: 'text', label: 'Owner name', required: true, max: 60 },
        business: { type: 'text', label: 'Registered business name', max: 80, help: 'Only if it differs from the site name.' },
        email: { type: 'email', label: 'Owner email' },
        phone: { type: 'phone', label: 'Owner phone number', help: 'With the country code, like 2348012345678.' },
      },
    },
    details: {
      label: 'Domain and launch',
      fields: {
        launched: { type: 'date', label: 'Launch date' },
        domainFrom: { type: 'text', label: 'Domain bought from', max: 60, placeholder: 'Namecheap, Whogohost, GoDaddy' },
        domainRenews: { type: 'date', label: 'Domain renews on', help: 'Renew before this date, or the website address stops working.' },
        notes: { type: 'textarea', label: 'Notes for the team', max: 500 },
      },
    },
    maker: {
      label: 'Site maker',
      superOnly: true,
      fields: {
        name: { type: 'text', label: 'Name', required: true, max: 60 },
        business: { type: 'text', label: 'Business name', max: 60 },
        prefers: { type: 'select', label: 'Best way to reach them', options: CHANNEL_OPTIONS, needs: NEEDS },
        whatsapp: { type: 'phone', label: 'WhatsApp number', test: true, help: 'With the country code.' },
        phone: { type: 'phone', label: 'Phone number for calls and texts', help: 'With the country code.' },
        email: { type: 'email', label: 'Email' },
        carePrice: { type: 'text', label: 'Site management price', max: 40, placeholder: '₦10,000 a month' },
        careCovers: { type: 'textarea', label: 'What site management covers', max: 240 },
      },
    },
  },
};

export const CONTACT_NEEDS = NEEDS;

const pick = (v, d) => (v === undefined || v === null || v === '' ? d : v);

const works = (fn) => { try { fn(); return true; } catch { return false; } };
const webUrl = (v) => /^https?:\/\/[^\s"'<>\\]+$/i.test(plainText(v));
const zone = (v) => !!plainText(v) && works(() => new Intl.DateTimeFormat('en', { timeZone: plainText(v) }));
const language = (v) => !!plainText(v) && works(() => Intl.getCanonicalLocales(plainText(v)));
const money = (v) => /^[A-Z]{3}$/.test(plainText(v));
const first = (ok, ...list) => list.find(ok);

export function resolveSettings(doc, kit) {
  const d = kit.defaults || {};
  const s = doc?.site || {};
  const r = doc?.region || {};
  return {
    name: plainText(pick(s.name, d.name || 'My site')).slice(0, 120) || 'My site',
    url: first(webUrl, s.url, d.url) || '',
    brandColor: safeColor(pick(s.brandColor, d.brandColor || '')),
    language: first(language, r.language, d.language) || 'en',
    timezone: first(zone, r.timezone, d.timezone) || 'UTC',
    currency: first(money, r.currency, d.currency) || 'USD',
    idleMinutes: String(pick(doc?.security?.idleMinutes, SESSION.idleMinutes)),
  };
}

export function resolveMaker(doc, kit) {
  const base = kit.maker || {};
  const m = doc?.maker || {};
  const out = {};
  for (const k of Object.keys(projectDef.sections.maker.fields)) out[k] = pick(m[k], base[k] ?? '');
  return out;
}

export function settingsSeed(kit) {
  const s = resolveSettings({}, kit);
  return { site: { name: s.name, url: s.url, brandColor: s.brandColor }, region: { language: s.language, timezone: s.timezone, currency: s.currency } };
}

export function projectSeed(kit, owner = {}) {
  return { owner: { name: owner.name || '', email: owner.email || '' }, maker: resolveMaker({}, kit) };
}
