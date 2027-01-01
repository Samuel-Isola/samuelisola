import { safeId, clip, clipText } from './safe.js';
import { cleanChanges, segmentKey, normalText } from './finder.js';

export const PERSONA_LIMITS = { items: 8, changes: 80 };
export const PERSONA_DAYS = 30;
export const PERSONA_TEXT_TYPES = ['text', 'textarea'];
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const BAD = new Set(['__proto__', 'constructor', 'prototype']);
const list = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const name = (v) => typeof v === 'string' && NAME.test(v) && !BAD.has(v);

export const personaKey = (v) => (typeof v === 'string' ? v : '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 30).replace(/-+$/, '');

export function freeKey(wanted, items) {
  const base = personaKey(wanted) || 'visitors';
  const taken = new Set([...list(items).map((p) => p?.key), 'all']);
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base.slice(0, 27)}-${i}`;
  return key;
}

export const textId = (t) => `${t.page}.${t.section}.${t.field}`;
export const sameSegment = (a, b) => a.page === b.page && a.nth === b.nth && segmentKey(a) === segmentKey(b);
export const changeCount = (p) => p.text.length + p.swaps.length;

function cleanText(raw) {
  const seen = new Set();
  return list(raw).map(obj)
    .filter((t) => name(t.page) && name(t.section) && name(t.field))
    .map((t) => ({ page: t.page, section: t.section, field: t.field, value: clipText(t.value, 2000) }))
    .filter((t) => t.value && !seen.has(textId(t)) && seen.add(textId(t)))
    .slice(0, PERSONA_LIMITS.changes);
}

export function cleanPersona(raw, i = 0) {
  const p = obj(raw);
  const key = personaKey(p.key);
  return {
    id: safeId(p.id) || `persona${i + 1}`,
    name: clip(p.name, 40) || 'Persona',
    on: p.on === true,
    key: key === 'all' ? '' : key,
    text: cleanText(p.text),
    swaps: cleanChanges(p.swaps).slice(0, PERSONA_LIMITS.changes),
  };
}

export function cleanPersonas(doc) {
  const ids = new Set();
  const keys = new Set();
  return {
    items: list(obj(doc).items).slice(0, PERSONA_LIMITS.items).map(cleanPersona)
      .filter((p) => !ids.has(p.id) && ids.add(p.id))
      .map((p) => {
        if (!p.key) return p;
        if (keys.has(p.key)) return { ...p, key: '' };
        keys.add(p.key);
        return p;
      }),
  };
}

export function personaProblems(doc) {
  const out = [];
  for (const p of cleanPersonas(doc).items) {
    if (!p.on) continue;
    if (!p.key) out.push(`Persona "${p.name}": its link code is missing or used twice. Delete it and make it again.`);
    else if (!changeCount(p)) out.push(`Persona "${p.name}": change at least one thing, or switch it off.`);
  }
  return out;
}

export function applyText(pages, text) {
  const out = { ...obj(pages) };
  for (const t of text) {
    out[t.page] = { ...obj(out[t.page]) };
    out[t.page][t.section] = { ...obj(out[t.page][t.section]), [t.field]: t.value };
  }
  return out;
}

export const textTree = (text) => {
  const out = {};
  for (const t of text) ((out[t.page] ||= {})[t.section] ||= {})[t.field] = t.value;
  return out;
};

export function mergeSwaps(changes, swaps) {
  const out = list(changes).map((c) => ({ ...c }));
  for (const s of swaps) {
    const at = out.findIndex((c) => sameSegment(c, s));
    if (at >= 0) out[at].value = s.value;
    else out.push({ ...s, id: `persona-${s.id}` });
  }
  return out;
}

export function swapTargets(before, after, swaps) {
  const out = [];
  const missing = [];
  for (const s of swaps) {
    const i = before.findIndex((x) => x.nth === s.nth && segmentKey(x) === segmentKey(s));
    const now = after[i];
    if (i < 0 || !now || now.kind !== s.kind || now.tag !== s.tag) { missing.push(s); continue; }
    out.push({ kind: now.kind, tag: now.tag, ...(now.attr ? { attr: now.attr } : {}), text: normalText(now.text), nth: now.nth, value: s.value });
  }
  return { out, missing };
}
