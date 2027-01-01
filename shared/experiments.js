import { safeId, clip, pick } from './safe.js';
import { compareRates } from './cro.js';

export const WINDOW_DAYS = 28;
export const MIN_DAYS = 14;
export const WARN_DAYS = 56;
export const MAX_DAYS = 168;
export const MIN_PER_SIDE = 300;
export const MIN_WINS = 20;
export const MAX_TESTS = 30;
export const DEFAULT_MIN_VISITS = 1000;
export const LIFTS = [
  { value: 0.5, label: 'Big: half as many again' },
  { value: 0.3, label: 'Medium: about a third more' },
  { value: 0.2, label: 'Small: a fifth more' },
];
export const GOALS = [
  { value: 'lead', label: 'Gets in touch (sends a form or taps a contact button)' },
  { value: 'click', label: 'Taps a certain button' },
  { value: 'formstart', label: 'Starts a form' },
];
export const FIELD_TYPES = ['text', 'textarea', 'image'];
export const MAX_TEXT = 5000;

const PAGE_PATH = /^(?:[A-Za-z0-9_-]{1,60}\/){0,3}[A-Za-z0-9_-]{1,60}\.html$/;
const FIELD = /^[A-Za-z0-9_-]{1,40}\.[A-Za-z0-9_-]{1,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;

export const pagePath = (v) => (typeof v === 'string' && PAGE_PATH.test(v) ? v : '');
export const isVariant = (path) => /-b(\/index)?\.html$/.test(path);
export const urlOf = (path) => `/${path.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '')}`;
export const pageKeyFor = (path) => {
  const parts = path.replace(/(^|\/)index\.html$/, '').replace(/\.html$/, '').split('/').filter(Boolean);
  return parts.pop() || 'home';
};

const image = (v) => Object.fromEntries(['id', 'w', 'h', 'alt', 'focus', 'src', 'srcset'].filter((k) => v[k] !== undefined && v[k] !== null).map((k) => [k, v[k]]));
const value = (v) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : v && typeof v === 'object' && !Array.isArray(v) ? image(v) : '');
const count = (v) => Math.max(0, Math.round(Number(v)) || 0);

export function cleanTest(t) {
  const id = safeId(t?.id);
  const type = pick(t?.type, ['ab', 'split'], '');
  if (!id || !type) return null;
  const out = {
    id,
    type,
    name: clip(t.name, 60) || 'Test',
    status: pick(t.status, ['running', 'stopped'], 'stopped'),
    goal: { kind: pick(t.goal?.kind, GOALS.map((g) => g.value), 'lead'), value: clip(t.goal?.value, 60).replace(/[^A-Za-z0-9_-]/g, '') },
    lift: pick(Number(t.lift), LIFTS.map((l) => l.value), 0.5),
    target: Math.max(MIN_PER_SIDE, Math.min(10000000, count(t.target))),
    startedAt: count(t.startedAt),
    stoppedOn: typeof t.stoppedOn === 'string' && DATE.test(t.stoppedOn) ? t.stoppedOn : '',
    ended: pick(t.ended, ['', 'a', 'b', 'early'], ''),
    outcome: pick(t.outcome, ['', 'better', 'worse', 'unsure'], ''),
  };
  if (type === 'ab') {
    out.page = safeId(t.page);
    out.field = typeof t.field === 'string' && FIELD.test(t.field) ? t.field : '';
    out.a = value(t.a);
    out.b = value(t.b);
    if (!out.page || !out.field) return null;
  } else {
    out.pageA = pagePath(t.pageA);
    out.pageB = pagePath(t.pageB);
    if (!out.pageA || !out.pageB || !isVariant(out.pageB) || isVariant(out.pageA)) return null;
  }
  return out;
}

export function cleanTests(doc) {
  const list = (Array.isArray(doc?.tests) ? doc.tests : []).map(cleanTest).filter(Boolean);
  const seen = new Set();
  return list.filter((t) => !seen.has(t.id) && seen.add(t.id)).slice(0, MAX_TESTS);
}

export const runningTest = (doc) => cleanTests(doc).find((t) => t.status === 'running') || null;

export function sampleSize(base, lift) {
  const p1 = Math.min(0.9, Math.max(0.001, Number(base) || 0.001));
  const p2 = Math.min(0.95, p1 * (1 + lift));
  const mid = (p1 + p2) / 2;
  const n = (1.959964 * Math.sqrt(2 * mid * (1 - mid)) + 0.841621 * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2 / (p2 - p1) ** 2;
  return Math.max(MIN_PER_SIDE, Math.ceil(n));
}

const num = (v) => Number(v) || 0;
const sumValues = (o, f) => Object.values(o || {}).reduce((a, v) => a + num(f(v)), 0);
const landingsOn = (row, page) => (page ? num(row.lp?.[page]?.n) : sumValues(row.lp, (v) => v?.n));

const dayNumber = (date) => Math.floor(Date.parse(`${date}T12:00:00Z`) / DAY);
const sorted = (rows) => (Array.isArray(rows) ? rows : []).filter((r) => DATE.test(r?.date || '')).sort((a, b) => a.date.localeCompare(b.date));
const recent = (rows, today, n = WINDOW_DAYS) => sorted(rows).filter((r) => dayNumber(today) - dayNumber(r.date) < n && r.date <= today);

export const recentVisits = (rows, today) => recent(rows, today).reduce((a, r) => a + landingsOn(r), 0);

function goalCount(row, goal) {
  if (goal.kind === 'lead') return num(row.taps ?? row.wa) + num(row.forms);
  if (goal.kind === 'formstart') return goal.value ? num(row.frm?.[goal.value]?.start) : sumValues(row.frm, (v) => v?.start);
  if (goal.value === 'contact') return num(row.taps);
  if (goal.value) return num(row.cta?.[goal.value]) + num(row.presses?.[goal.value]);
  return sumValues(row.cta, (v) => v) + sumValues(row.presses, (v) => v);
}

export function estimate(rows, today, { page = '', goal = { kind: 'lead', value: '' }, lift = 0.5 } = {}) {
  const last = recent(rows, today);
  const counted = last.filter((r) => landingsOn(r) > 0);
  const span = counted.length ? Math.min(WINDOW_DAYS, Math.max(7, dayNumber(today) - dayNumber(counted[0].date) + 1)) : WINDOW_DAYS;
  const pageVisits = last.reduce((a, r) => a + landingsOn(r, page), 0);
  const allVisits = last.reduce((a, r) => a + landingsOn(r), 0);
  const done = last.reduce((a, r) => a + goalCount(r, goal), 0);
  const guessed = !done || !allVisits;
  const base = guessed ? 0.02 : Math.min(0.5, Math.max(0.005, done / allVisits));
  const perDay = pageVisits / span;
  const perSide = sampleSize(base, lift);
  const days = perDay > 0 ? Math.max(MIN_DAYS, Math.ceil((2 * perSide) / perDay)) : Infinity;
  return { base, guessed, perDay, perSide, days };
}

export function lopsided(a, b) {
  const n = a + b;
  return n >= 200 && Math.abs(a - b) / Math.sqrt(n) > 3.29;
}

export function readTest(rows, test, today) {
  const byDay = new Map(sorted(rows).filter((r) => r.ab?.[test.id]).map((r) => [dayNumber(r.date), r.ab[test.id]]));
  const a = { see: 0, win: 0 };
  const b = { see: 0, win: 0 };
  if (!byDay.size) return { done: false, a, b, first: '', days: 0, lopsided: false, silent: '' };
  const first = Math.min(...byDay.keys());
  const now = dayNumber(today);
  const end = test.stoppedOn ? Math.min(dayNumber(test.stoppedOn), now) : now;
  const lastFull = test.stoppedOn ? end : now - 1;
  for (let day = first; day <= end; day++) {
    for (const [side, total] of [['a', a], ['b', b]]) {
      total.see += num(byDay.get(day)?.[side]?.see);
      total.win += num(byDay.get(day)?.[side]?.win);
    }
    const days = day - first + 1;
    if (day <= lastFull && days >= MIN_DAYS && a.see >= test.target && b.see >= test.target) return finish(a, b, days);
  }
  return { done: false, a: clamp(a), b: clamp(b), first: new Date(first * DAY).toISOString().slice(0, 10), days: Math.max(0, end - first + 1), lopsided: lopsided(a.see, b.see), silent: silentSide(a, b) };
}

const silentSide = (a, b) => (!a.win && b.win >= MIN_WINS ? 'a' : !b.win && a.win >= MIN_WINS ? 'b' : '');
const clamp = (s) => ({ see: s.see, win: Math.min(s.win, s.see) });

function finish(rawA, rawB, days) {
  const a = clamp(rawA);
  const b = clamp(rawB);
  const few = a.win + b.win < MIN_WINS;
  const r = compareRates(a.win, a.see, b.win, b.see);
  const silent = silentSide(a, b);
  const verdict = few || silent || !['better', 'worse'].includes(r.verdict) ? 'unsure' : r.verdict;
  return { done: true, a, b, days, verdict, few, silent, lopsided: lopsided(a.see, b.see) };
}
