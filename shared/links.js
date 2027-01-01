import { clip, safeId, pick, plainText, BAD_KEYS } from './safe.js';
import { SOURCES } from './cro.js';

export const LINK_LIMIT = 40;
export const KEEP_DAYS = 30;
export const CHANNELS = [
  ['instagram', 'Instagram'], ['whatsapp', 'WhatsApp'], ['facebook', 'Facebook'], ['tiktok', 'TikTok'], ['google', 'Google'],
  ['print', 'Print or flyer'], ['email', 'Email'], ['other', 'Somewhere else'],
];
const TAGGED = ['instagram', 'whatsapp', 'facebook', 'tiktok', 'google'];
export const SOURCE_LABEL = { instagram: 'Instagram', whatsapp: 'WhatsApp', google: 'Google', facebook: 'Facebook', tiktok: 'TikTok', direct: 'Typed the address or saved it', other: 'Another website' };
export const channelLabel = (v) => CHANNELS.find(([k]) => k === v)?.[1] || 'Somewhere else';

export const linkCodeOk = (v) => typeof v === 'string' && /^[a-z0-9-]{1,24}$/.test(v) && !BAD_KEYS.has(v);

export const slugCode = (name) => plainText(name).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16).replace(/-+$/, '');

export function freeCode(name, items = []) {
  const taken = new Set(items.map((l) => l.code));
  const slug = slugCode(name);
  const base = linkCodeOk(slug) ? slug : 'link';
  let code = base;
  for (let n = 2; taken.has(code); n++) code = `${base}-${n}`;
  return code;
}

export function cleanPath(v) {
  const s = plainText(v).trim();
  return s.length <= 120 && /^\/(?!\/)[A-Za-z0-9\-._~%/]*$/.test(s) ? s : '/';
}

export function cleanLink(raw) {
  const l = raw && typeof raw === 'object' ? raw : {};
  return {
    id: safeId(l.id),
    name: clip(l.name, 60),
    code: linkCodeOk(l.code) ? l.code : '',
    path: cleanPath(l.path),
    channel: pick(l.channel, CHANNELS.map(([k]) => k), 'other'),
    persona: safeId(l.persona),
  };
}

export function cleanLinks(doc) {
  const ids = new Set();
  const codes = new Set();
  const items = (Array.isArray(doc?.items) ? doc.items : []).slice(0, LINK_LIMIT).map(cleanLink).filter((l) => {
    if (!l.id || !l.name || !l.code || ids.has(l.id) || codes.has(l.code)) return false;
    ids.add(l.id);
    codes.add(l.code);
    return true;
  });
  return { items };
}

export function linkUrl(siteUrl, link, personaKey = '') {
  let url;
  try { url = new URL(cleanPath(link.path), String(siteUrl)); } catch { return ''; }
  if (TAGGED.includes(link.channel)) url.searchParams.set('utm_source', link.channel);
  if (personaKey) url.searchParams.set('for', personaKey);
  url.searchParams.set('via', link.code);
  return url.href;
}

export function cleanFrom(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  if (SOURCES.includes(r.src)) out.src = r.src;
  if (linkCodeOk(r.via)) out.via = r.via;
  const persona = safeId(r.persona);
  if (persona) out.persona = persona;
  return out;
}

export const wasSold = (m) => typeof m?.sale === 'number' && Number.isFinite(m.sale) && m.sale >= 0;

export function readAmount(text) {
  const s = plainText(text).replace(/[\s,]/g, '').replace(/^[^\d.-]{1,4}(?=\d)/, '');
  if (!s) return 0;
  return /^\d{1,12}(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}

export function salesSummary(messages, links = []) {
  const names = new Map(links.map((l) => [l.code, l.name]));
  const rows = new Map();
  const total = { messages: 0, sales: 0, amount: 0 };
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || m.type === 'application' || m.type === 'review') continue;
    const from = cleanFrom(m);
    const key = from.via && names.has(from.via) ? `link:${from.via}` : from.src || 'unknown';
    const label = from.via && names.has(from.via) ? names.get(from.via) : SOURCE_LABEL[from.src] || 'Not recorded';
    const row = rows.get(key) || { key, label, messages: 0, sales: 0, amount: 0 };
    rows.set(key, row);
    for (const t of [row, total]) {
      t.messages += 1;
      if (wasSold(m)) { t.sales += 1; t.amount += m.sale; }
    }
  }
  return { ...total, rows: [...rows.values()].sort((a, b) => b.sales - a.sales || b.amount - a.amount || b.messages - a.messages) };
}
