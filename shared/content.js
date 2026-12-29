import { formatMoney } from './locale.js';

export const STATUSES = ['draft', 'ready', 'live', 'hidden'];
export const STATUS_LABEL = { draft: 'Draft', ready: 'Ready', live: 'Live', hidden: 'Hidden' };
export const SYSTEM_FIELDS = ['status', 'order', 'imageIds', 'goLiveAt', 'createdAt', 'updatedAt', 'updatedBy', 'updatedByName'];

export const optionValues = (options = []) => options.map((o) => (o && typeof o === 'object' ? o.value : o));
export const optionLabel = (options = [], v) => {
  const o = options.find((x) => (x && typeof x === 'object' ? x.value : x) === v);
  return o && typeof o === 'object' ? o.label : o ?? v;
};

export const isEmpty = (v) =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

export const isShown = (field, data) =>
  !field.showIf || [].concat(field.showIf.equals).includes(data?.[field.showIf.field] ?? field.showIf.fallback ?? false);

export function entryTitle(type, data) {
  const v = data?.[type.title];
  return (typeof v === 'string' && v.trim()) || `Untitled ${type.one || 'entry'}`;
}

export function formatValue(field, v, fmt = {}) {
  if (isEmpty(v)) return '';
  const { currency = 'USD', locale = 'en', timeZone } = typeof fmt === 'string' ? { currency: fmt } : fmt || {};
  switch (field.type) {
    case 'money': return formatMoney(v, { currency, locale });
    case 'select': return String(optionLabel(field.options, v));
    case 'tags': return Array.isArray(v) ? (contiguous(field.options, v) || v.join(', ')) : String(v);
    case 'toggle': return v ? field.label : '';
    case 'images': return `${v.length} photo${v.length === 1 ? '' : 's'}`;
    case 'date': return new Date(v).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    case 'datetime': return new Date(v).toLocaleString(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: timeZone || undefined });
    default: return String(v);
  }
}

function contiguous(options, picked) {
  if (!options || picked.length < 3) return '';
  const idx = picked.map((p) => options.indexOf(p)).sort((a, b) => a - b);
  if (idx[0] < 0) return '';
  for (let i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1] + 1) return '';
  return `${options[idx[0]]} to ${options[idx[idx.length - 1]]}`;
}

export function entrySubtitle(type, data, fmt) {
  return (type.subtitle || [])
    .map((k) => formatValue(type.fields[k], data?.[k], fmt))
    .filter(Boolean)
    .join(' · ');
}

export function firstImage(type, data) {
  const imgs = data?.[type.image];
  return Array.isArray(imgs) && imgs.length ? imgs[0] : null;
}

export const imageIdsOf = (type, data) => [...new Set(
  Object.entries(type.fields)
    .filter(([, f]) => f.type === 'images')
    .flatMap(([k]) => (data?.[k] || []).map((img) => img.id))
    .filter(Boolean),
)];

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const asText = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
const asTime = (v) => (typeof v === 'number' && Number.isFinite(new Date(v).getTime()) ? v : null);
const asPhoto = (p) => ({ ...p, id: asText(p.id), alt: asText(p.alt), ...('src' in p ? { src: asText(p.src) } : {}), ...('focus' in p ? { focus: isMap(p.focus) ? p.focus : null } : {}) });

export function shapeValue(field, v) {
  if (v === undefined || v === null) return v;
  switch (field.type) {
    case 'text': case 'textarea': case 'code': case 'url': case 'email': case 'phone': case 'color': case 'currency': case 'timezone': case 'locale': case 'secret': return asText(v);
    case 'select': return typeof v === 'number' ? v : asText(v);
    case 'money': case 'number': return typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) ? v : null;
    case 'date': case 'datetime': return typeof v === 'string' ? v : asTime(v);
    case 'toggle': return v === true;
    case 'tags': case 'keywords': return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    case 'images': return Array.isArray(v) ? v.filter(isMap).map(asPhoto) : [];
    case 'image': return isMap(v) ? asPhoto(v) : null;
    case 'list': return Array.isArray(v) ? v.filter(isMap).map((row) => shapeFields(field.fields || {}, row)) : [];
    default: return v;
  }
}

function shapeFields(fields, row) {
  const out = { ...row };
  for (const [k, f] of Object.entries(fields)) if (k in row) out[k] = shapeValue(f, row[k]);
  return out;
}

export function shapeEntry(def, e) {
  if (!isMap(e)) return e;
  const out = shapeFields(def.fields, e);
  if ('status' in out) out.status = asText(out.status);
  for (const k of ['order', 'createdAt', 'updatedAt']) if (k in out) out[k] = asTime(out[k]) ?? 0;
  if ('goLiveAt' in out) out.goLiveAt = asTime(out.goLiveAt);
  if ('updatedByName' in out) out.updatedByName = asText(out.updatedByName);
  if ('imageIds' in out) out.imageIds = Array.isArray(out.imageIds) ? out.imageIds.filter((x) => typeof x === 'string') : [];
  return out;
}

export function shapeSections(def, doc) {
  if (!isMap(doc)) return {};
  const out = { ...doc };
  for (const [key, section] of Object.entries(def.sections)) if (key in doc) out[key] = isMap(doc[key]) ? shapeFields(section.fields, doc[key]) : {};
  if (isMap(doc._live)) out._live = shapeSections(def, { ...doc._live, _live: undefined });
  if ('updatedAt' in out) out.updatedAt = asTime(out.updatedAt) ?? 0;
  if ('updatedByName' in out) out.updatedByName = asText(out.updatedByName);
  return out;
}

export function* sectionFields(def) {
  for (const [sKey, section] of Object.entries(def.sections)) {
    for (const [fKey, field] of Object.entries(section.fields)) {
      yield { path: `${sKey}.${fKey}`, sKey, fKey, section, field };
    }
  }
}

export const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

export function newId(len = 20) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function slug(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 60) || 'file';
}

export function toCsvRow(type, entry) {
  const row = { id: entry.id, status: entry.status || 'draft' };
  for (const [k, f] of Object.entries(type.fields)) {
    const v = entry[k];
    if (f.type === 'tags') row[k] = (v || []).join(' | ');
    else if (f.type === 'images') row[k] = (v || []).map((i) => i.id).join(' | ');
    else if (f.type === 'list') row[k] = v ? JSON.stringify(v) : '';
    else if (f.type === 'toggle') row[k] = v ? 'yes' : 'no';
    else if (f.type === 'date' && typeof v === 'number' && Number.isFinite(new Date(v).getTime())) row[k] = new Date(v).toISOString().slice(0, 10);
    else if (f.type === 'datetime' && typeof v === 'number' && Number.isFinite(new Date(v).getTime())) row[k] = new Date(v).toISOString();
    else row[k] = v ?? '';
  }
  return row;
}

export function fromCsvRow(type, row) {
  const out = {};
  const pick = (k, f) => row[k] ?? row[f.label] ?? row[f.label?.toLowerCase()];
  for (const [k, f] of Object.entries(type.fields)) {
    const raw = pick(k, f);
    if (raw === undefined || raw === '') continue;
    const s = String(raw).trim();
    if (f.type === 'tags') out[k] = s.split('|').map((x) => x.trim()).filter(Boolean);
    else if (f.type === 'images') out[k] = s.split('|').map((x) => x.trim()).filter(Boolean).map((id) => ({ id, alt: '' }));
    else if (f.type === 'money' || f.type === 'number') { const n = Number(s.replace(/[^\d.-]/g, '')); if (!Number.isNaN(n)) out[k] = n; }
    else if (f.type === 'toggle') out[k] = /^(yes|true|1|y)$/i.test(s);
    else if (f.type === 'list') { try { out[k] = JSON.parse(s); } catch {} }
    else if (f.type === 'date' || f.type === 'datetime') {
      const ms = /^\d{9,}$/.test(s) ? Number(s) : Date.parse(f.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s);
      if (!Number.isNaN(ms)) out[k] = ms;
    }
    else out[k] = s;
  }
  return out;
}
