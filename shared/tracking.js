import { safeUrl, plainText } from './safe.js';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export const PLATFORMS = {
  ga4: {
    label: 'Google Analytics 4', group: 'analytics',
    id: { label: 'Measurement ID', pattern: '^G-[A-Z0-9]{4,14}$', example: 'G-AB12CD34EF', case: 'upper', find: ['\\b(G-[A-Z0-9]{4,14})\\b'] },
    where: 'In Google Analytics, open Admin, then Data streams, then your website. It starts with G-.',
  },
  gtm: {
    label: 'Google Tag Manager', group: 'analytics',
    id: { label: 'Container ID', pattern: '^GTM-[A-Z0-9]{4,12}$', example: 'GTM-AB12CDE', case: 'upper', find: ['\\b(GTM-[A-Z0-9]{4,12})\\b'] },
    where: 'At the top of your Tag Manager workspace, next to the container name. It starts with GTM-. If Google Analytics already runs inside Tag Manager, leave the Google Analytics box empty so visits are not counted twice.',
  },
  clarity: {
    label: 'Microsoft Clarity', group: 'analytics',
    id: { label: 'Project ID', pattern: '^[a-z0-9]{6,14}$', example: 'k2abc3d4ef', case: 'lower', find: ['clarity\\.ms/tag/([a-z0-9]{6,14})', '["\']script["\']\\s*,\\s*["\']([a-z0-9]{6,14})["\']'] },
    where: 'In Clarity, open Settings, then Overview, and copy the Project ID. Free heatmaps and session recordings.',
  },
  hubspot: {
    label: 'HubSpot tracking code', group: 'analytics',
    id: { label: 'Hub ID', pattern: '^[0-9]{4,12}$', example: '12345678', find: ['hs-scripts\\.com/([0-9]{4,12})\\.js'] },
    eu: true,
    where: 'In HubSpot, click your account name at the top right. The Hub ID (also called the portal ID) is shown there.',
  },
  meta: {
    label: 'Meta Pixel (Facebook and Instagram ads)', group: 'ads',
    id: { label: 'Pixel ID', pattern: '^[0-9]{12,20}$', example: '123456789012345', find: ['fbq\\(\\s*["\']init["\']\\s*,\\s*["\']?([0-9]{12,20})', 'facebook\\.com/tr\\?id=([0-9]{12,20})'] },
    where: 'In Meta Events Manager, open Data sources and pick your pixel. The ID is the long number under its name.',
  },
  tiktok: {
    label: 'TikTok Pixel', group: 'ads',
    id: { label: 'Pixel ID', pattern: '^[A-Z0-9]{12,30}$', example: 'C4ABCDEFGH1234567890', case: 'upper', find: ['ttq\\.load\\(\\s*["\']([A-Za-z0-9]{12,30})["\']', 'sdkid=([A-Za-z0-9]{12,30})'] },
    where: 'In TikTok Ads Manager, open Tools, then Events, then Web events. Pick your pixel and copy its ID.',
  },
  gads: {
    label: 'Google Ads', group: 'ads',
    id: { label: 'Conversion ID', pattern: '^AW-[0-9]{6,14}$', example: 'AW-123456789', case: 'upper', find: ['\\b(AW-[0-9]{6,14})\\b'] },
    lead: { label: 'Conversion label for leads', pattern: '^[A-Za-z0-9_-]{6,40}$', example: 'AbC-D_efG-h12', find: ['AW-[0-9]{6,14}/([A-Za-z0-9_-]{6,40})'], help: 'The part after the slash in send_to, like AW-123456789/AbC-D_efG. Leave it empty to use Google Ads for remarketing only.' },
    where: 'In Google Ads, open Goals, then Conversions. Open a conversion action and choose Tag setup. It starts with AW-.',
  },
  linkedin: {
    label: 'LinkedIn Insight Tag', group: 'ads',
    id: { label: 'Partner ID', pattern: '^[0-9]{4,10}$', example: '1234567', find: ['_linkedin_partner_id\\s*=\\s*["\']?([0-9]{4,10})', '[?&]pid=([0-9]{4,10})'] },
    lead: { label: 'Conversion ID for leads', pattern: '^[0-9]{4,12}$', example: '12345678', find: ['conversion_id\\s*:\\s*["\']?([0-9]{4,12})', 'conversionId=([0-9]{4,12})'], help: 'Create a conversion in Campaign Manager with event-specific tracking, then copy its ID.' },
    where: 'In LinkedIn Campaign Manager, open Analyze, then Insight Tag. The Partner ID is in the install code.',
  },
  x: {
    label: 'X (Twitter) Pixel', group: 'ads',
    id: { label: 'Pixel ID', pattern: '^[a-z0-9]{3,10}$', example: 'o1abc', case: 'lower', find: ['twq\\(\\s*["\']config["\']\\s*,\\s*["\']([A-Za-z0-9]{3,10})["\']'] },
    lead: { label: 'Event ID for leads', pattern: '^tw-[a-z0-9]{3,10}-[a-z0-9]{3,10}$', example: 'tw-o1abc-o1xyz', case: 'lower', find: ['\\b(tw-[A-Za-z0-9]{3,10}-[A-Za-z0-9]{3,10})\\b'], help: 'Add an event in Events manager and copy its ID. It starts with tw-.' },
    where: 'In X Ads, open Tools, then Events manager. The pixel ID is shown on your pixel.',
  },
  snap: {
    label: 'Snapchat Pixel', group: 'ads',
    id: { label: 'Pixel ID', pattern: `^${UUID}$`, example: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', case: 'lower', find: [`(${UUID})`] },
    where: 'In Snapchat Ads Manager, open Events Manager, pick your pixel and copy its ID.',
  },
  pinterest: {
    label: 'Pinterest Tag', group: 'ads',
    id: { label: 'Tag ID', pattern: '^[0-9]{8,18}$', example: '2612345678901', find: ['pintrk\\(\\s*["\']load["\']\\s*,\\s*["\']?([0-9]{8,18})', '[?&]tid=([0-9]{8,18})'] },
    where: 'In Pinterest Ads, open Conversions, then Tag manager, and copy the Tag ID.',
  },
};

export const GROUP_LABEL = { analytics: 'Analytics', ads: 'Ad platforms' };

export const CONSENT_TEXT = 'We use cookies to see which ads and pages bring people here, so we can improve this site. Is that okay?';

const codeField = (spec, extra = {}) => ({
  type: 'code',
  label: spec.label,
  max: 60,
  pattern: spec.pattern,
  case: spec.case,
  find: spec.find,
  placeholder: spec.example,
  patternMessage: `That doesn't look like a ${spec.label}. It should look like ${spec.example}.`,
  ...extra,
});

function buildDef() {
  const sections = {};
  let lastGroup = '';
  for (const [key, p] of Object.entries(PLATFORMS)) {
    const fields = { id: codeField(p.id, { help: `${p.where} You can also paste the whole code snippet and the ID is picked out for you.` }) };
    if (p.lead) fields.lead = codeField(p.lead, { help: p.lead.help });
    if (p.eu) fields.eu = { type: 'toggle', label: 'My HubSpot account is in the EU data centre', help: 'Turn on if your HubSpot address starts with app-eu1.' };
    sections[key] = { label: p.label, fold: true, platform: key, ...(p.group !== lastGroup ? { heading: GROUP_LABEL[p.group] } : {}), fields };
    lastGroup = p.group;
  }
  sections.options = {
    label: 'Leads and visitor privacy',
    heading: 'Options',
    fields: {
      tapsAsLeads: { type: 'toggle', label: 'Count contact taps as leads', help: 'When someone taps WhatsApp, call, text or email, Google Ads, LinkedIn, X, Snapchat and Pinterest count it as a lead, the same as a sent form. Meta and TikTok always get it as a Contact event. Turn off if only sent forms should count as leads.' },
      consent: { type: 'toggle', label: 'Ask visitors before tracking', help: 'Shows a small cookie banner. The tools above only start after a visitor taps Accept. Needed in the UK and EU, and a good idea everywhere. The visit counter on the Insights page keeps working either way, because it stores nothing about the visitor.' },
      consentText: { type: 'textarea', label: 'Banner text', max: 200, placeholder: CONSENT_TEXT },
      accept: { type: 'text', label: 'Accept button', max: 20, placeholder: 'Accept' },
      decline: { type: 'text', label: 'Decline button', max: 20, placeholder: 'No thanks' },
      privacyUrl: { type: 'url', label: 'Privacy policy link', help: 'Shown in the banner when filled in.' },
    },
  };
  return { sections };
}

export const trackingDef = buildDef();

export function cleanCode(field, raw) {
  let v = String(raw ?? '').trim();
  if (!v) return '';
  const re = field.pattern ? new RegExp(field.pattern) : null;
  const tidy = (s) => (field.case === 'upper' ? s.toUpperCase() : field.case === 'lower' ? s.toLowerCase() : s);
  if (re && re.test(tidy(v))) return tidy(v);
  for (const f of field.find || []) {
    const m = new RegExp(f, 'i').exec(v);
    if (m) {
      const hit = tidy(m[1] ?? m[0]);
      if (!re || re.test(hit)) return hit;
    }
  }
  v = v.replace(/\s+/g, '');
  return tidy(v);
}

const ok = (spec, v) => typeof v === 'string' && v !== '' && new RegExp(spec.pattern).test(v);

export function publicTags(doc = {}, { insights = true } = {}) {
  const out = {};
  for (const [key, p] of Object.entries(PLATFORMS)) {
    const s = doc[key] || {};
    if (!ok(p.id, s.id)) continue;
    if (p.lead || p.eu) {
      out[key] = { id: s.id };
      if (p.lead && ok(p.lead, s.lead)) out[key].lead = s.lead;
      if (p.eu && s.eu) out[key].eu = true;
    } else out[key] = s.id;
  }
  if (!Object.keys(out).length) return null;
  const o = doc.options || {};
  out.tapsAsLeads = o.tapsAsLeads !== false;
  out.insights = !!insights;
  if (o.consent) {
    const privacyUrl = safeUrl(o.privacyUrl);
    out.consent = {
      text: plainText(o.consentText).trim() || CONSENT_TEXT,
      accept: plainText(o.accept).trim() || 'Accept',
      decline: plainText(o.decline).trim() || 'No thanks',
      ...(/^(https?:\/\/|\/)/i.test(privacyUrl) ? { privacyUrl } : {}),
    };
  }
  return out;
}

export const activeLabels = (doc = {}) => Object.entries(PLATFORMS).filter(([k, p]) => ok(p.id, doc[k]?.id)).map(([, p]) => p.label.split(' (')[0]);

export function tagsPrelude(tags) {
  return `window.KIT_TAGS=${JSON.stringify(tags).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '')};\n`;
}
