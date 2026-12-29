export const TIERS = ['starter', 'growth', 'pro'];
export const TIER_LABEL = { starter: 'Starter', growth: 'Growth', pro: 'Pro' };
const RANK = { starter: 0, growth: 1, pro: 2 };

export const FEATURES = {
  entries:       { label: 'Entries', from: 'starter' },
  pages:         { label: 'Page text', from: 'starter' },
  site:          { label: 'Site info', from: 'starter' },
  seo:           { label: 'Search and sharing', from: 'starter' },
  photoPrep:     { label: 'Photo prep', from: 'starter' },
  csv:           { label: 'CSV backup and import', from: 'starter' },
  team:          { label: 'Team', from: 'starter' },
  tracking:      { label: 'Tracking and ads', from: 'starter', adds: 'Connect Google Analytics, Meta, TikTok, Google Ads and other trackers by pasting an ID. No code to edit.' },
  directPublish: { label: 'Direct publish for chosen editors', from: 'starter' },
  allTypes:      { label: 'Every content type', from: 'growth', adds: 'Run more than one list on your site, like products and a lookbook.' },
  media:         { label: 'Media library', from: 'growth', adds: 'See every photo in one place, fix missing descriptions and clear out the ones you no longer use.' },
  inbox:         { label: 'Orders and enquiries inbox', from: 'growth', adds: 'Get form messages here instead of a spreadsheet, and reply by WhatsApp, call, text or email in one tap.' },
  crm:           { label: 'Send leads to your CRM', from: 'growth', adds: 'Every new enquiry and order is also sent to HubSpot, Brevo, Mailchimp or your own automation, a moment after it arrives.' },
  insights:      { label: 'Insights', from: 'growth', adds: 'See which items people look at and how many tap to contact you, so you know what to restock.' },
  design:        { label: 'Colours and fonts', from: 'growth', adds: 'Try new colours and fonts, save looks you like, and go back to the original in one tap.' },
  seasons:       { label: 'Seasonal looks', from: 'growth', adds: 'Dress the website for Christmas, Eid, Black Friday and more. It switches itself on and off by date.' },
  popups:        { label: 'Popup maker', from: 'growth', adds: 'Offers, sign-ups, countdowns and announcement bars in your own design, without code.' },
  forms:         { label: 'Forms and applications', from: 'growth', adds: 'Close a form, set a deadline or limit, and build application forms with your own questions.' },
  advanced:      { label: 'Smart finder, schema and meta', from: 'pro', adds: 'Change any fixed text on your pages, and control how search engines read each page.' },
  experiments:   { label: 'Change log with proof', from: 'pro', adds: 'Record a change and see whether it really moved the numbers, or was just chance.' },
  history:       { label: 'History and restore', from: 'pro', adds: 'Bring back an earlier version of any item, or put the previous site back live in a minute.' },
  activity:      { label: 'Activity log', from: 'pro', adds: 'See who changed what, and when.' },
  schedule:      { label: 'Scheduled drops', from: 'pro', adds: 'Set new items to go live on a date, even while you sleep.' },
};

export const LIMITS = {
  starter: { logins: 2, types: 1, liveEntries: 50, publishesPerMonth: 10 },
  growth:  { logins: 3, types: 0, liveEntries: 300, publishesPerMonth: 30 },
  pro:     { logins: 5, types: 0, liveEntries: 1000, publishesPerMonth: 60 },
};

export const LIMIT_LABEL = {
  logins: 'Logins (owner included)',
  types: 'Content types (0 = all)',
  liveEntries: 'Live entries',
  publishesPerMonth: 'Publishes a month',
};

export const rank = (tier) => RANK[tier] ?? 0;

export function tierFeatures(tier) {
  const out = {};
  for (const [key, f] of Object.entries(FEATURES)) out[key] = rank(f.from) <= rank(tier);
  return out;
}

export function defaultPlan(tier = 'starter') {
  return {
    tier,
    features: tierFeatures(tier),
    limits: { ...LIMITS[tier] },
    paidUntil: null,
    care: false,
    maintenance: { on: false, message: '' },
  };
}

export function resolvePlan(doc) {
  const tier = TIERS.includes(doc?.tier) ? doc.tier : 'starter';
  const base = defaultPlan(tier);
  return {
    ...base,
    ...(doc || {}),
    tier,
    features: { ...base.features, ...(doc?.features || {}) },
    limits: { ...base.limits, ...(doc?.limits || {}) },
    maintenance: { ...base.maintenance, ...(doc?.maintenance || {}) },
  };
}

export const tierFor = (feature) => FEATURES[feature]?.from || 'pro';

export function allowedTypes(plan, typeKeys) {
  const n = plan.features.allTypes ? 0 : plan.limits.types;
  return n > 0 ? typeKeys.slice(0, n) : typeKeys;
}

export function monthStart(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}
