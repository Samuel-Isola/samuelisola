import { loadPlan, loadSettings, serverDb, dayKey, sameSite, clientIp, ipGroups, readText } from '../core.js';
import * as schema from '../../shared/schema.js';
import { cleanFunnels, SOURCES } from '../../shared/cro.js';
import { runningTest } from '../../shared/experiments.js';
import { cleanForms, allQuestions, BUILTIN_FORMS } from '../../shared/forms.js';
import { cleanPersonas } from '../../shared/personas.js';
import { cleanLinks } from '../../shared/links.js';

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|preview|lighthouse|headless|pingdom|uptime/i;
const KEY = /^[a-z0-9_-]{1,40}$/i;
const CHANNELS = ['whatsapp', 'call', 'sms', 'email'];
const BASE_FIELDS = ['name', 'phone', 'email', 'message', 'prefers', 'company', 'item', 'size', 'qty'];
const BAD = new Set(['__proto__', 'constructor', 'prototype']);
const PER_MINUTE = 120;
const PER_VISITOR_DAY = 1500;
const EVENTS_PER_DAY = 8000;
const KEYS_PER_DAY = 200;
const done = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

const hits = new Map();
function flooded(request, env) {
  const ip = clientIp(request, env);
  if (ip === 'unknown') return false;
  const who = ipGroups(ip).wide || ip;
  const now = Date.now();
  const minute = Math.floor(now / 60000);
  const today = Math.floor(now / 86400000);
  if (hits.size > 5000) hits.clear();
  let h = hits.get(who);
  if (!h || h.today !== today) hits.set(who, (h = { today, total: 0, minute, n: 0 }));
  if (h.minute !== minute) { h.minute = minute; h.n = 0; }
  h.n += 1;
  h.total += 1;
  return h.n > PER_MINUTE || h.total > PER_VISITOR_DAY;
}

let seen = { day: '', keys: new Set() };
function fresh(day, key) {
  if (seen.day !== day) seen = { day, keys: new Set() };
  if (seen.keys.has(key)) return true;
  if (seen.keys.size >= KEYS_PER_DAY) return false;
  seen.keys.add(key);
  return true;
}

let today = { day: '', at: 0, n: 0 };
async function budget(env, day) {
  if (today.day === day && Date.now() - today.at < 60000) return today;
  today = { day, at: Date.now(), n: today.day === day ? today.n : 0 };
  const doc = await serverDb(env).get(`insights/${day}`).catch(() => null);
  today.n = Math.max(today.n, Number(doc?.hits || 0));
  for (const [kind, name] of [['p', 'pages'], ['p', 'lp'], ['i', 'items'], ['cta', 'cta']]) {
    for (const k of Object.keys(doc?.[name] || {})) fresh(day, `${kind}:${k}`);
  }
  return today;
}

let knownCache = { at: 0, data: null };
export const resetTrackCache = () => { knownCache = { at: 0, data: null }; seen = { day: '', keys: new Set() }; today = { day: '', at: 0, n: 0 }; hits.clear(); };
async function known(env) {
  if (knownCache.data && Date.now() - knownCache.at < 60000) return knownCache.data;
  const db = serverDb(env);
  const read = (p) => db.get(p).catch(() => null);
  const [cro, forms, popups, experiments, surveys, personas, links] = await Promise.all([read('config/cro'), read('config/forms'), read('config/popups'), read('config/experiments'), read('config/surveys'), read('config/personas'), read('config/links')]);
  const fields = Object.fromEntries(Object.keys(BUILTIN_FORMS).map((k) => [k, new Set(BASE_FIELDS)]));
  for (const a of cleanForms(forms || {}).applications) fields[a.id] = new Set(allQuestions(a).map((q) => q.id));
  const data = {
    funnels: new Map(cleanFunnels(cro || {}).map((f) => [f.id, f.steps.length])),
    fields,
    popups: new Set((Array.isArray(popups?.items) ? popups.items : []).map((p) => p?.id)),
    test: runningTest(experiments || {})?.id || '',
    surveys: new Set((Array.isArray(surveys?.items) ? surveys.items : []).map((s) => s?.id)),
    personas: new Set(cleanPersonas(personas).items.filter((p) => p.on).map((p) => p.id)),
    links: new Set(cleanLinks(links).items.map((l) => l.code)),
  };
  knownCache = { at: Date.now(), data };
  return data;
}

async function collect(b, env, day, plan) {
  const inc = {};
  const key = (v, kind) => (typeof v === 'string' && KEY.test(v) && !BAD.has(v) && fresh(day, `${kind}:${v}`) ? v : '');
  const device = ['phone', 'computer'].includes(b.d) ? b.d : '';
  const visitor = ['new', 'return'].includes(b.v) ? b.v : '';
  const source = SOURCES.includes(b.s) ? b.s : b.s ? 'other' : '';

  if (b.e === 'view') {
    inc.views = 1;
    const p = key(b.p, 'p');
    if (p) inc[`pages.${p}`] = 1;
    if (source) inc[`src.${source}`] = 1;
    if (b.land === true) {
      if (p) inc[`lp.${p}.n`] = 1;
      if (device) inc[`dev.${device}`] = 1;
      if (visitor) inc[`vis.${visitor}`] = 1;
    }
  } else if (b.e === 'engaged') {
    const l = key(b.l, 'p');
    if (l) inc[`lp.${l}.e`] = 1;
  } else if (b.e === 'tap' || b.e === 'wa') {
    const ch = b.e === 'wa' ? 'whatsapp' : b.c;
    if (!CHANNELS.includes(ch)) return inc;
    inc.taps = 1;
    inc[`ch.${ch}`] = 1;
  } else if (b.e === 'item') {
    const i = key(b.i, 'i');
    if (i) inc[`items.${i}`] = 1;
  } else if (b.e === 'press' && Object.hasOwn(schema.presses || {}, b.n)) {
    inc[`presses.${b.n}`] = 1;
  } else if (b.e === 'scroll' && [25, 50, 75, 100].includes(b.b)) {
    inc[`scroll.p${b.b}`] = 1;
  } else if (b.e === 'time' && ['t0', 't10', 't30', 't60', 't180'].includes(b.b)) {
    inc[`time.${b.b}`] = 1;
  } else if (b.e === 'speed' && ['good', 'ok', 'poor'].includes(b.b)) {
    inc[`speed.${b.b}`] = 1;
  } else if (b.e === 'cta') {
    const n = key(b.n, 'cta');
    if (n) inc[`cta.${n}`] = 1;
  } else if (b.e === 'step') {
    const steps = (await known(env)).funnels.get(b.f);
    const a = Math.round(b.a), z = Math.round(b.b);
    if (!steps || !(a >= 0 && a <= z && z < steps)) return inc;
    const landing = key(b.l, 'p');
    const segments = ['all', device && `d_${device}`, visitor && `v_${visitor}`, source && `s_${source}`, landing && `l_${landing}`].filter(Boolean);
    for (let i = a; i <= z; i++) {
      for (const seg of segments) inc[`fn.${b.f}.${i}.${seg}`] = 1;
      if (i < z) inc[`fn.${b.f}.${i}.skipped`] = 1;
    }
  } else if (b.e === 'form' && ['start', 'sent'].includes(b.a)) {
    const { fields } = await known(env);
    if (Object.hasOwn(fields, b.f)) inc[`frm.${b.f}.${b.a}`] = 1;
  } else if (b.e === 'field' && ['reach', 'left', 'error'].includes(b.a)) {
    const { fields } = await known(env);
    if (Object.hasOwn(fields, b.f) && fields[b.f].has(b.k)) inc[`fld.${b.f}.${b.k}.${b.a}`] = 1;
  } else if (b.e === 'ab' && ['see', 'win'].includes(b.a) && ['a', 'b'].includes(b.v)) {
    const { test } = await known(env);
    if (plan.features.abtests && test && b.t === test) inc[`ab.${test}.${b.v}.${b.a}`] = 1;
  } else if (b.e === 'ask' && b.a === 'show') {
    const { surveys } = await known(env);
    if (plan.features.questions && typeof b.i === 'string' && KEY.test(b.i) && surveys.has(b.i)) inc[`ask.${b.i}.show`] = 1;
  } else if (b.e === 'ps' && ['see', 'win'].includes(b.a)) {
    const { personas } = await known(env);
    if (plan.features.personas && typeof b.i === 'string' && KEY.test(b.i) && personas.has(b.i)) inc[`ps.${b.i}.${b.a}`] = 1;
  } else if (b.e === 'ln' && ['see', 'win'].includes(b.a)) {
    const { links } = await known(env);
    if (plan.features.links && links.has(b.c)) inc[`ln.${b.c}.${b.a}`] = 1;
  } else if (b.e === 'popup' && ['view', 'click', 'submit', 'close'].includes(b.a)) {
    if ((await known(env)).popups.has(b.i)) inc[`pop.${b.i}.${b.a}`] = 1;
  }
  return inc;
}

export default async function track(request, env = {}) {
  if (request.method !== 'POST') return done();
  try {
    if (BOT.test(request.headers.get('User-Agent') || '')) return done();
    if (flooded(request, env)) return done();
    const text = await readText(request, 800);
    if (text === null || text.length > 600) return done();
    const b = JSON.parse(text || '{}');
    if (!b || typeof b !== 'object') return done();
    const plan = await loadPlan(env);
    if (!plan.features.insights) return done();
    const settings = await loadSettings(env);
    if (!sameSite(request, settings.url)) return done();
    const day = dayKey(Date.now(), settings.timezone);
    const used = await budget(env, day);
    if (used.n >= (Number(env.TRACK_DAILY_LIMIT) || EVENTS_PER_DAY)) return done();
    const inc = await collect(b, env, day, plan);
    if (!Object.keys(inc).length) return done();
    used.n += 1;
    await serverDb(env).commit([{ op: 'increment', path: `insights/${day}`, data: { ...inc, hits: 1 }, set: { date: day } }]);
  } catch (e) {
    console.error(e);
  }
  return done();
}
