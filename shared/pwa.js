export const APP_BG = '#F3F3F0';

export function shortName(name) {
  const n = String(name || '').trim();
  if (n && n.length <= 12) return n;
  const first = n.split(/\s+/)[0] || '';
  return first && first.length <= 12 ? first : 'Admin';
}

export function appIcons(favicon, cloudName) {
  const fallback = {
    any192: 'icons/icon-192.png',
    any512: 'icons/icon-512.png',
    maskable: 'icons/maskable-512.png',
    apple: 'icons/apple-touch-icon.png',
  };
  if (!favicon) return fallback;
  if (favicon.src && !favicon.id) {
    const src = /^(https?:)?\/\//.test(favicon.src) || favicon.src.startsWith('/') ? favicon.src : `/${favicon.src}`;
    return { any192: src, any512: src, maskable: fallback.maskable, apple: src };
  }
  if (!cloudName || !favicon.id) return fallback;
  const base = `https://res.cloudinary.com/${cloudName}/image/upload`;
  const square = (n) => `${base}/f_png,q_auto,c_fill,w_${n},h_${n},g_auto/${favicon.id}`;
  return {
    any192: square(192),
    any512: square(512),
    maskable: `${base}/w_410,h_410,c_fit/w_512,h_512,c_lpad,b_white,f_png/${favicon.id}`,
    apple: `${base}/w_150,h_150,c_fit/w_180,h_180,c_lpad,b_white,f_png/${favicon.id}`,
  };
}

export function adminManifest({ name, language, icons = appIcons(null) }) {
  const siteName = String(name || '').trim() || 'Site';
  return {
    id: './',
    name: `${siteName} admin`,
    short_name: shortName(siteName),
    description: `Update the ${siteName} website: entries, page text, photos and messages.`,
    lang: language || 'en',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: APP_BG,
    theme_color: APP_BG,
    icons: [
      { src: icons.any192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: icons.any512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: icons.maskable, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Entries', url: './#/entries' },
      { name: 'Inbox', url: './#/inbox' },
    ],
  };
}

const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function brandAdminHtml(indexHtml, { name, icons }) {
  return String(indexHtml)
    .replace(/(<link\s+rel=["']apple-touch-icon["']\s+href=["'])[^"']*(["'])/i, `$1${attr(icons.apple)}$2`)
    .replace(/(<link\s+rel=["']icon["'][^>]*href=["'])[^"']*(["'])/i, `$1${attr(icons.any192)}$2`)
    .replace(/(<meta\s+name=["']apple-mobile-web-app-title["']\s+content=["'])[^"']*(["'])/i, `$1${attr(shortName(name))}$2`);
}
