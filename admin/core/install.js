const HIDE = 'kit:install:hide';

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isSafariMac = () => /Macintosh/.test(navigator.userAgent) && /Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent) && navigator.maxTouchPoints < 2;

export const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export function installState() {
  if (isInstalled()) return 'installed';
  if (window.__kitInstall) return 'ready';
  if (isIos()) return 'ios';
  if (isSafariMac()) return 'mac-safari';
  return 'menu';
}

export async function install() {
  const prompt = window.__kitInstall;
  if (!prompt) return false;
  window.__kitInstall = null;
  prompt.prompt();
  const choice = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
  window.dispatchEvent(new Event('kit:installable'));
  return choice.outcome === 'accepted';
}

export function onInstallChange(fn) {
  window.addEventListener('kit:installable', fn);
  window.addEventListener('appinstalled', fn);
  return () => {
    window.removeEventListener('kit:installable', fn);
    window.removeEventListener('appinstalled', fn);
  };
}

export const HOW = {
  ios: 'In Safari, tap the Share button, then Add to Home Screen.',
  'mac-safari': 'In Safari, open the File menu and choose Add to Dock.',
  menu: "Open your browser's menu and choose Install app or Add to Home screen. Chrome, Edge and Samsung Internet all offer it.",
};

export function nudgeHidden() {
  try { return !!localStorage.getItem(HIDE); } catch { return false; }
}
export function hideNudge() {
  try { localStorage.setItem(HIDE, '1'); } catch { }
}

export function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (location.protocol !== 'https:' && !local) return;
  const go = () => navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
}
