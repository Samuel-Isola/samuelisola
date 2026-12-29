import { safeId, safeUrl, clip, pick } from './safe.js';

export const AUTO_SCHEMA = [
  { key: 'website', label: 'Website name', sub: 'Tells search engines what the site is called' },
  { key: 'business', label: 'Business details', sub: 'Name, address, phone, email and social links from Site info' },
  { key: 'faq', label: 'Questions and answers', sub: 'On pages that show your FAQ' },
  { key: 'products', label: 'Items with prices', sub: 'On each item page, with price and whether it is in stock' },
  { key: 'breadcrumbs', label: 'Page trail', sub: 'Home, then the item, on item pages' },
];
export const BUSINESS_TYPES = [
  'LocalBusiness', 'Store', 'ClothingStore', 'Restaurant', 'Bakery', 'BeautySalon', 'HairSalon', 'ProfessionalService', 'School', 'EducationalOrganization', 'MedicalBusiness', 'NGO', 'Organization',
];
export const OG_TYPES = ['website', 'article', 'product', 'profile'];
export const SCHEMA_MAX = 4000;
const NAME_RE = /^[A-Za-z][A-Za-z0-9:_.-]{1,59}$/;
const PAGE_KEY = /^[A-Za-z0-9_-]{1,40}$/;

export function readJsonLd(text) {
  const s = String(text || '').trim();
  if (!s) return { items: [] };
  if (s.length > SCHEMA_MAX) return { problem: `Keep each block under ${SCHEMA_MAX} characters.` };
  let v;
  try { v = JSON.parse(s.replace(/^<script[^>]*>|<\/script>$/gi, '').trim()); } catch (e) { return { problem: `This is not valid JSON: ${e.message}` }; }
  const items = Array.isArray(v) ? v : [v];
  if (!items.every((x) => x && typeof x === 'object' && !Array.isArray(x) && (x['@type'] || x['@graph']))) return { problem: 'Every block needs a "@type", for example "Event" or "Course".' };
  return { items: items.map((x) => ({ '@context': 'https://schema.org', ...x, ...(x['@context'] ? { '@context': 'https://schema.org' } : {}) })) };
}

export const jsonForHtml = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export function cleanSchema(doc = {}) {
  const auto = {};
  for (const a of AUTO_SCHEMA) auto[a.key] = doc?.auto?.[a.key] !== false;
  const custom = (Array.isArray(doc?.custom) ? doc.custom : []).slice(0, 12).map((c, i) => ({
    id: safeId(c?.id) || `s${i + 1}`,
    page: c?.page === 'all' || PAGE_KEY.test(c?.page || '') ? c.page : 'all',
    json: String(c?.json || '').slice(0, SCHEMA_MAX),
  }));
  return { auto, businessType: pick(doc?.businessType, BUSINESS_TYPES, 'LocalBusiness'), priceRange: clip(doc?.priceRange, 20), custom };
}

export const metaProblem = (name) => (!NAME_RE.test(name) ? 'Use the tag name only, like google-site-verification or og:video.' : /^(charset|viewport|kit-page|description|robots|theme-color)$/i.test(name) ? 'This one is already handled for you.' : null);

export function cleanMetaPage(raw) {
  const m = raw && typeof raw === 'object' ? raw : {};
  const canonical = safeUrl(m.canonical, { relative: false });
  return {
    canonical: /^https:\/\//i.test(canonical) ? canonical : '',
    noindex: m.noindex === true,
    nofollow: m.nofollow === true,
    ogType: pick(m.ogType, OG_TYPES, 'website'),
    custom: (Array.isArray(m.custom) ? m.custom : []).slice(0, 10)
      .map((c) => ({ name: String(c?.name || '').trim(), content: clip(c?.content, 300) }))
      .filter((c) => c.content && !metaProblem(c.name)),
  };
}

export function cleanMeta(doc = {}) {
  const pages = {};
  for (const [k, v] of Object.entries(doc?.pages && typeof doc.pages === 'object' ? doc.pages : {}).slice(0, 40)) if (k === 'all' || PAGE_KEY.test(k)) pages[k] = cleanMetaPage(v);
  return { pages };
}

export function advancedProblems({ schema, meta } = {}) {
  const out = [];
  for (const c of cleanSchema(schema || {}).custom) {
    const r = readJsonLd(c.json);
    if (r.problem) out.push(`Custom schema: ${r.problem}`);
  }
  for (const [k, m] of Object.entries(meta?.pages || {})) {
    if (m?.canonical && !cleanMetaPage(m).canonical) out.push(`Meta for ${k}: the canonical address must start with https://`);
    for (const c of Array.isArray(m?.custom) ? m.custom : []) if (c?.name && metaProblem(c.name)) out.push(`Meta tag "${clip(c.name, 40)}": ${metaProblem(c.name)}`);
  }
  return out;
}

const abs = (u, base) => { try { return new URL(u, base).href; } catch { return ''; } };
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && !v.length)));

export function siteSchema({ schema, pageKey, settings, site = {}, pages = {}, logo = '', hasFaq = false }) {
  const s = cleanSchema(schema);
  const home = abs('/', settings.url || 'http://localhost/');
  const out = [];
  if (s.auto.website && pageKey === 'home' && settings.url) out.push({ '@context': 'https://schema.org', '@type': 'WebSite', name: settings.name, url: home, inLanguage: settings.language });
  if (s.auto.business && pageKey === 'home' && settings.url) {
    const c = site.contact || {};
    const digits = String(c.phone || c.whatsapp || '').replace(/\D/g, '');
    out.push(compact({
      '@context': 'https://schema.org',
      '@type': site.business?.address ? s.businessType : 'Organization',
      name: settings.name,
      url: home,
      logo,
      image: logo,
      address: site.business?.address || '',
      telephone: digits ? `+${digits}` : '',
      email: c.email || '',
      priceRange: site.business?.address ? s.priceRange : '',
      sameAs: Object.values(site.social || {}).filter((u) => /^https:\/\//i.test(u || '')),
    }));
  }
  const faqs = (pages.faq?.list?.items || []).filter((f) => f.q && f.a);
  if (s.auto.faq && hasFaq && faqs.length) out.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  for (const c of s.custom) if (c.page === 'all' || c.page === pageKey) out.push(...(readJsonLd(c.json).items || []));
  return out;
}

export function itemSchema({ schema, row, type, url, image, description, settings }) {
  const s = cleanSchema(schema);
  const out = [];
  const name = row[type.title];
  const price = row.price;
  if (s.auto.products && typeof price === 'number') {
    out.push(compact({
      '@context': 'https://schema.org', '@type': 'Product', name, description, image, url,
      offers: { '@type': 'Offer', price: String(price), priceCurrency: settings.currency, availability: `https://schema.org/${row.soldOut ? 'OutOfStock' : 'InStock'}`, url },
    }));
  }
  if (s.auto.breadcrumbs) out.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: settings.name, item: abs('/', settings.url) },
    { '@type': 'ListItem', position: 2, name, item: url },
  ] });
  return out;
}

