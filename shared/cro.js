import { safeId, clip, pick, int } from './safe.js';

export const STEP_KINDS = [
  { value: 'view', label: 'Visits a page', hint: 'Leave the box empty for any page' },
  { value: 'scroll', label: 'Scrolls down', hint: 'How far, in percent: 25, 50 or 75' },
  { value: 'interest', label: 'Shows interest (opens an item or starts a form)', hint: '' },
  { value: 'click', label: 'Taps a certain button', hint: 'The button name your site maker set' },
  { value: 'formstart', label: 'Starts a form', hint: 'Form name, or empty for any form' },
  { value: 'popup', label: 'Sees a popup', hint: 'Popup name, or empty for any' },
  { value: 'lead', label: 'Gets in touch (sends a form or taps a contact button)', hint: '' },
  { value: 'submit', label: 'Sends a form', hint: 'Form name, or empty for any form' },
];
export const MAX_STEPS = 7;
export const MAX_FUNNELS = 4;
export const MIN_SAMPLE = 30;
export const SOURCES = ['instagram', 'whatsapp', 'google', 'facebook', 'tiktok', 'direct', 'other'];

export const DEFAULT_FUNNEL = {
  id: 'main',
  name: 'Visit to enquiry',
  strict: false,
  steps: [
    { name: 'Visited', kind: 'view', value: '' },
    { name: 'Scrolled halfway', kind: 'scroll', value: '50' },
    { name: 'Showed interest', kind: 'interest', value: '' },
    { name: 'Got in touch', kind: 'lead', value: '' },
  ],
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function cleanFunnels(doc = {}) {
  const list = (Array.isArray(doc?.funnels) ? doc.funnels : []).slice(0, MAX_FUNNELS).map((f, i) => ({
    id: safeId(f?.id) || `funnel${i + 1}`,
    name: clip(f?.name, 40) || `Path ${i + 1}`,
    strict: f?.strict === true,
    steps: (Array.isArray(f?.steps) ? f.steps : []).slice(0, MAX_STEPS).map((s, n) => ({
      name: clip(s?.name, 40) || `Step ${n + 1}`,
      kind: pick(s?.kind, STEP_KINDS.map((k) => k.value), 'view'),
      value: clip(s?.value, 60).replace(/[^A-Za-z0-9_-]/g, ''),
    })),
  })).filter((f) => f.steps.length > 1);
  return list.length ? list : [DEFAULT_FUNNEL];
}

export function cleanCro(doc = {}) {
  const spend = {};
  for (const [k, v] of Object.entries(doc?.spend || {}).slice(-24)) if (/^\d{4}-\d{2}$/.test(k) && Number(v) > 0) spend[k] = Number(v);
  return {
    funnels: cleanFunnels(doc),
    changes: (Array.isArray(doc?.changes) ? doc.changes : []).slice(0, 100).map((c, i) => ({
      id: safeId(c?.id) || `x${i + 1}`,
      date: DATE_RE.test(c?.date || '') ? c.date : '',
      title: clip(c?.title, 120),
      funnel: safeId(c?.funnel),
      step: int(c?.step, 1, MAX_STEPS - 1, 1),
    })).filter((c) => c.date && c.title),
    aov: Math.max(0, Number(doc?.aov) || 0),
    spend,
  };
}

export const publicFunnels = (doc) => cleanFunnels(doc).map((f) => ({ id: f.id, strict: f.strict, steps: f.steps.map((s) => ({ kind: s.kind, value: s.value })) }));

export function sumPath(days, path) {
  let n = 0;
  for (const d of days) {
    let v = d;
    for (const k of path) v = v?.[k];
    n += Number(v) || 0;
  }
  return n;
}

export function sumMap(days, key) {
  const out = {};
  for (const d of days) for (const [k, v] of Object.entries(d[key] || {})) if (typeof v === 'number') out[k] = (out[k] || 0) + v;
  return out;
}

export const stepCounts = (days, funnel, segment = 'all') => funnel.steps.map((_, i) => sumPath(days, ['fn', funnel.id, String(i), segment]));

export function analyse(counts) {
  const steps = counts.map((n, i) => {
    const prev = i ? counts[i - 1] : n;
    const conversion = prev > 0 ? Math.min(1, n / prev) : 0;
    return { n, conversion: i ? conversion : 1, drop: i ? 1 - conversion : 0, lost: i ? Math.max(0, prev - n) : 0 };
  });
  let worst = -1;
  steps.forEach((s, i) => { if (i && s.lost > 0 && (worst < 0 || s.lost > steps[worst].lost)) worst = i; });
  return { steps, worst, overall: counts[0] > 0 ? Math.min(1, counts.at(-1) / counts[0]) : 0, enough: counts[0] >= MIN_SAMPLE };
}

function erf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

export function compareRates(a, an, b, bn) {
  if (an < MIN_SAMPLE || bn < MIN_SAMPLE) return { verdict: 'few', p: null };
  const p1 = Math.min(1, a / an), p2 = Math.min(1, b / bn);
  const pooled = Math.min(1, (a + b) / (an + bn));
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / an + 1 / bn));
  if (!se) return { verdict: 'same', p: 1, before: p1, after: p2 };
  const z = (p2 - p1) / se;
  const p = 1 - erf(Math.abs(z) / Math.SQRT2);
  return { verdict: p < 0.05 ? (p2 > p1 ? 'better' : 'worse') : 'unsure', p, before: p1, after: p2 };
}

export function bounceByPage(days) {
  const out = {};
  for (const d of days) for (const [page, v] of Object.entries(d.lp || {})) {
    out[page] ||= { n: 0, e: 0 };
    out[page].n += v.n || 0;
    out[page].e += v.e || 0;
  }
  return Object.entries(out).filter(([, v]) => v.n).map(([page, v]) => ({ page, visits: v.n, bounce: Math.max(0, 1 - v.e / v.n) })).sort((a, b) => b.visits - a.visits);
}

export function fieldReport(days) {
  const forms = {};
  for (const d of days) {
    for (const [form, fields] of Object.entries(d.fld || {})) for (const [field, v] of Object.entries(fields)) {
      forms[form] ||= {};
      const t = (forms[form][field] ||= { reach: 0, left: 0, error: 0 });
      t.reach += v.reach || 0; t.left += v.left || 0; t.error += v.error || 0;
    }
  }
  return forms;
}
