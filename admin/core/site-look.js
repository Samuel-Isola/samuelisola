import { parseColorVars, parseFontVars, varRole, cleanTheme, FONTS, fontsHref } from '../../shared/design.js';

let cached = null;

async function text(url) {
  const res = await fetch(url, { cache: 'no-store' });
  return res.ok ? res.text() : '';
}

async function read() {
  const doc = new DOMParser().parseFromString(await text('/'), 'text/html');
  const local = [...doc.querySelectorAll('link[rel~="stylesheet"]')]
    .map((l) => l.getAttribute('href') || '')
    .filter((h) => h && !/kit-theme\.css/.test(h) && !/^(https?:)?\/\//i.test(h));
  const sheets = await Promise.all(local.slice(0, 6).map((h) => text(new URL(h, `${location.origin}/`)).catch(() => '')));
  const inline = [...doc.querySelectorAll('style')].map((s) => s.textContent);
  const css = [...sheets, ...inline].join('\n');
  const webFont = [...doc.querySelectorAll('link[rel~="stylesheet"]:not([data-kit-fonts])')]
    .map((l) => l.getAttribute('href') || '')
    .find((h) => h.startsWith('https://fonts.googleapis.com/')) || '';
  return { vars: parseColorVars(css), fonts: parseFontVars(css), webFont };
}

function toHex(color) {
  if (!color || !CSS.supports('color', color)) return '';
  const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
  return a < 250 ? '' : `#${[r, gr, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export async function syncSiteLook(store) {
  if (!window.KitLook) return null;
  const [look, saved] = await Promise.all([siteLook({ fresh: true }), store.doc('theme').catch(() => ({}))]);
  const theme = cleanTheme(saved || {});
  const vars = { ...look.vars, ...theme.vars };
  const accentName = Object.keys(vars).find((n) => varRole(n) === 'accent');
  const own = theme.fonts.heading || theme.fonts.body;
  const head = own ? FONTS[own].stack : look.fonts.heading || look.fonts.body || '';
  const next = {
    accent: toHex(vars[accentName]) || toHex(store.settings.brandColor) || '',
    head: /var\(/.test(head) ? '' : head,
    href: own ? fontsHref([own]) : look.webFont || '',
  };
  try { localStorage.setItem(window.KitLook.SITE, JSON.stringify(next)); } catch {}
  window.KitLook.apply(window.KitLook.load());
  return next;
}

export function siteLook({ fresh = false } = {}) {
  if (fresh || !cached) cached = read().catch(() => { cached = null; return { vars: {}, fonts: {} }; });
  return cached;
}

export async function sitePages() {
  try {
    const res = await fetch('/content/finder-pages.json', { cache: 'no-store' });
    if (res.ok) {
      const scanned = await res.json();
      if (Object.keys(scanned).length) return { scanned, pages: Object.keys(scanned).sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b))) };
    }
  } catch {}
  return { scanned: null, pages: ['index.html'] };
}

export const pageName = (path) => {
  const name = path.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '').replace(/\/$/, '');
  if (!name) return 'Home';
  return name.split('/').pop().replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());
};

export const pageUrl = (path) => `/${path.replace(/(^|\/)index\.html$/, '$1')}`;
