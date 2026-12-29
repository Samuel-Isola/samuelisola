import kit from '../shared/site.config.js';
import { createFirestore } from '../shared/firestore.js';
import { resolvePlan } from '../shared/plans.js';
import { resolveSettings } from '../shared/settings.js';
import { dayKey as zoneDay } from '../shared/locale.js';
import { googleToken, verifyIdToken } from './google.js';
import { SESSION } from '../shared/session.js';

export { kit };

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

export const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' },
});

export async function readText(request, maxBytes) {
  if (Number(request.headers.get('Content-Length') || 0) > maxBytes) return null;
  const reader = request.body?.getReader?.();
  if (!reader) {
    const whole = await request.text();
    return whole.length > maxBytes ? null : whole;
  }
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function readJson(request, max = 20000) {
  const text = await readText(request, max * 4);
  if (text === null || text.length > max) fail(413, 'That request is too big.');
  try { return text ? JSON.parse(text) : {}; } catch { return fail(400, 'That request could not be read.'); }
}

export const projectId = (env) => env.FIREBASE_PROJECT_ID || kit.firebase.projectId;

let dbCache = null;
export function serverDb(env) {
  if (!dbCache || dbCache.projectId !== projectId(env)) {
    dbCache = createFirestore({ projectId: projectId(env), getToken: () => googleToken(env) });
  }
  return dbCache;
}

let planCache = { at: 0, plan: null };
export async function loadPlan(env, { fresh = false } = {}) {
  if (!fresh && planCache.plan && Date.now() - planCache.at < 60000) return planCache.plan;
  const plan = resolvePlan(await serverDb(env).get('config/plan'));
  planCache = { at: Date.now(), plan };
  return plan;
}

let settingsCache = { at: 0, key: '', settings: null };
export async function loadSettings(env, { fresh = false } = {}) {
  const key = `${projectId(env)}|${env.SITE_URL || ''}`;
  if (!fresh && settingsCache.settings && settingsCache.key === key && Date.now() - settingsCache.at < 60000) return settingsCache.settings;
  let doc = null;
  try { doc = await serverDb(env).get('config/settings'); } catch { doc = null; }
  const settings = resolveSettings(doc, kit);
  if (env.SITE_URL) settings.url = env.SITE_URL;
  settingsCache = { at: Date.now(), key, settings };
  return settings;
}

export function sameSite(request, siteUrl) {
  const origin = request.headers.get('Origin');
  if (!origin) return request.headers.get('Sec-Fetch-Site') !== 'cross-site';
  try {
    const host = new URL(origin).host;
    return host === new URL(siteUrl).host || host === new URL(request.url).host;
  } catch { return false; }
}

export function clientIp(request, env = {}) {
  const h = (name) => request.headers.get(name) || '';
  return (env.HOST === 'netlify' ? h('x-nf-client-connection-ip') : h('CF-Connecting-IP'))
    || h('x-forwarded-for').split(',')[0].trim()
    || 'unknown';
}

export function ipGroups(ip) {
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (!ip.includes(':') || (v4 && /^(0*:)*(ffff:)?[\d.]+$/i.test(ip.replace(/^::/, '0:')))) return { one: v4 ? v4[1] : ip, wide: '' };
  const [head, tail] = ip.split('%')[0].split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const parts = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  const block = (n) => parts.slice(0, n).map((p) => (parseInt(p, 16) || 0).toString(16)).join(':');
  return { one: `${block(4)}::/64`, wide: `${block(3)}::/48` };
}

export async function staff(request, env) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const user = token && await verifyIdToken(token, projectId(env));
  if (!user) fail(401, 'Your sign-in has ended. Please sign in again.');
  if (!user.super && !['owner', 'editor'].includes(user.role)) fail(403, "This login can't use the admin.");
  const signedInAt = (user.authTime || 0) * 1000;
  if (Date.now() - signedInAt > SESSION.maxHours * 3600000) fail(401, 'Your sign-in has ended. Please sign in again.');
  const doc = await serverDb(env).get(`users/${user.uid}`);
  if (!user.super && doc && doc.active === false) fail(403, 'This login has been switched off. Ask the site owner.');
  if (doc?.signedOutAt && signedInAt < doc.signedOutAt - 1000) fail(401, 'You were signed out on all devices. Please sign in again.');
  user.isOwner = user.role === 'owner' || user.super;
  return user;
}

export function canPublish(user, plan) {
  return user.isOwner || (user.role === 'editor' && user.publish && plan.features.directPublish);
}

export async function displayName(env, user) {
  const u = await serverDb(env).get(`users/${user.uid}`).catch(() => null);
  return u?.name || user.email.split('@')[0] || 'Someone';
}

export function handler(fn) {
  return async (request, env = {}, ctx = {}) => {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
    try {
      return await fn(request, env, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
      console.error(e);
      return json({ error: 'The server hit an error and nothing was changed. Try again in a minute.' }, 500);
    }
  };
}

const enc = new TextEncoder();
export async function sha1Hex(text) {
  const buf = await crypto.subtle.digest('SHA-1', enc.encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const dayKey = (ms = Date.now(), timeZone = kit.defaults?.timezone || 'UTC') => zoneDay(ms, timeZone);
