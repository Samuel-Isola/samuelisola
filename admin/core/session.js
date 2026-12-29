import { sessionLimits, expiry } from '../../shared/session.js';
import { html, setHtml } from './dom.js';
import { icon } from './icons.js';

const read = (k) => { try { return Number(localStorage.getItem(k)) || 0; } catch { return 0; } };
const write = (k, v) => { try { v ? localStorage.setItem(k, String(v)) : localStorage.removeItem(k); } catch {} };

export function sessionKeys(id) {
  return { active: `kit:active:${id}`, away: `kit:away:${id}`, out: `kit:out:${id}` };
}

export function staleReason(id, settings, signedInAt, now = Date.now()) {
  const k = sessionKeys(id);
  const lastActive = read(k.active);
  if (!lastActive) return '';
  return expiry({ now, lastActive, hiddenAt: read(k.away), signedInAt }, sessionLimits(settings));
}

export function markSignedIn(id) {
  const k = sessionKeys(id);
  write(k.active, Date.now());
  write(k.away, 0);
  write(k.out, 0);
}

export function createSessionGuard({ id, getSettings, getSignedInAt, onExpire }) {
  const k = sessionKeys(id);
  let timer = null;
  let warning = null;
  let lastWrite = 0;
  let done = false;

  const touch = () => {
    if (done || warning) return;
    const now = Date.now();
    if (now - lastWrite < 4000) return;
    if (check()) return;
    lastWrite = now;
    write(k.active, now);
  };

  const closeWarning = () => { warning?.remove(); warning = null; };

  const stay = () => {
    lastWrite = Date.now();
    write(k.active, lastWrite);
    closeWarning();
  };

  const end = (reason) => {
    if (done) return;
    stop();
    onExpire(reason);
  };

  const showWarning = (seconds) => {
    if (!warning) {
      warning = document.createElement('div');
      warning.className = 'idle-wrap';
      setHtml(warning, html`<div class="idle card stack-sm" role="alertdialog" aria-modal="true" aria-labelledby="idle-h" aria-describedby="idle-p">
        <p class="h2" id="idle-h">${icon('lock', 20)} Still there?</p>
        <p class="small" id="idle-p">To keep your site safe, you'll be signed out in <strong data-left></strong>.</p>
        <div class="row"><button type="button" class="btn btn-primary" data-stay>Stay signed in</button><button type="button" class="btn btn-ghost" data-leave>Sign out now</button></div>
      </div>`);
      warning.querySelector('[data-stay]').addEventListener('click', stay);
      warning.querySelector('[data-leave]').addEventListener('click', () => end('user'));
      document.body.appendChild(warning);
      warning.querySelector('[data-stay]').focus();
    }
    warning.querySelector('[data-left]').textContent = `${seconds} second${seconds === 1 ? '' : 's'}`;
  };

  function check() {
    if (done) return true;
    const limits = sessionLimits(getSettings());
    const now = Date.now();
    if (read(k.out)) { end('elsewhere'); return true; }
    const lastActive = read(k.active);
    const reason = expiry({ now, lastActive, hiddenAt: read(k.away), signedInAt: getSignedInAt() }, limits);
    if (reason) { end(reason); return true; }
    const left = lastActive + limits.idleMs - now;
    if (left <= limits.warnMs && document.visibilityState === 'visible') showWarning(Math.max(1, Math.ceil(left / 1000)));
    else closeWarning();
    return false;
  }

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') { write(k.away, Date.now()); return; }
    if (!check()) { write(k.away, 0); touch(); }
  };
  const onPageHide = () => write(k.away, Date.now());
  const onStorage = (e) => { if (e.key === k.out && e.newValue) end('elsewhere'); };
  const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'input'];

  function stop() {
    done = true;
    clearInterval(timer);
    closeWarning();
    EVENTS.forEach((e) => removeEventListener(e, touch, true));
    removeEventListener('visibilitychange', onVisibility);
    removeEventListener('pagehide', onPageHide);
    removeEventListener('storage', onStorage);
  }

  write(k.out, 0);
  write(k.away, 0);
  write(k.active, Date.now());
  lastWrite = Date.now();
  EVENTS.forEach((e) => addEventListener(e, touch, { capture: true, passive: true }));
  addEventListener('visibilitychange', onVisibility);
  addEventListener('pagehide', onPageHide);
  addEventListener('storage', onStorage);
  timer = setInterval(check, 1000);

  return { check, stop, announceSignOut: () => write(k.out, Date.now()) };
}

export const EXPIRY_MESSAGE = {
  idle: (m) => `You were signed out after ${m.idleMinutes} minutes with no activity. Your changes were saved.`,
  away: (m) => `You were signed out after being away from this tab for ${m.hiddenMinutes} minutes. Your changes were saved.`,
  max: () => 'Please sign in again. For safety, sign-ins end after 12 hours.',
  elsewhere: () => 'You were signed out.',
  user: () => 'You signed out.',
};
