import { jsonForHtml } from './advanced.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export function headTags(h) {
  const t = [];
  const meta = (attr, key, content) => { if (content) t.push(`<meta ${attr}="${key}" content="${esc(content)}">`); };
  t.push(`<title>${esc(h.title)}</title>`);
  meta('name', 'description', h.description);
  if (h.keywords?.length) meta('name', 'keywords', h.keywords.join(', '));
  if (h.url) t.push(`<link rel="canonical" href="${esc(h.url)}">`);
  const robots = [h.noindex && 'noindex', h.nofollow && 'nofollow'].filter(Boolean).join(', ');
  meta('name', 'robots', robots);
  meta('property', 'og:type', h.ogType || h.type || 'website');
  meta('property', 'og:site_name', h.siteName);
  meta('property', 'og:title', h.title);
  meta('property', 'og:description', h.description);
  meta('property', 'og:url', h.url);
  if (h.lang) meta('property', 'og:locale', h.lang.replace('-', '_'));
  if (h.image) {
    meta('property', 'og:image', h.image);
    meta('property', 'og:image:width', '1200');
    meta('property', 'og:image:height', '630');
    meta('property', 'og:image:alt', h.imageAlt);
  }
  if (!h.keepCard) meta('name', 'twitter:card', h.image ? 'summary_large_image' : 'summary');
  meta('name', 'twitter:title', h.title);
  meta('name', 'twitter:description', h.description);
  if (h.image) meta('name', 'twitter:image', h.image);
  if (h.favicon) {
    t.push(`<link rel="icon" type="image/png" sizes="32x32" href="${esc(h.favicon.png32)}">`);
    t.push(`<link rel="icon" type="image/png" sizes="192x192" href="${esc(h.favicon.png192)}">`);
    t.push(`<link rel="apple-touch-icon" href="${esc(h.favicon.apple)}">`);
  }
  meta('name', 'theme-color', h.color);
  for (const c of h.custom || []) meta(c.name.includes(':') && !c.name.startsWith('twitter:') ? 'property' : 'name', c.name, c.content);
  for (const item of h.jsonLd || []) t.push(`<script type="application/ld+json" data-kit-schema>${jsonForHtml(item)}</script>`);
  return t.join('\n');
}

const OLD = [
  /<title\b[^>]*>[\s\S]*?<\/title>\s*/gi,
  /<meta\s+name=["'](?:description|keywords|twitter:(?!image|card)[^"']+)["'][^>]*>\s*/gi,
  /<meta\s+property=["']og:(?!image)[^"']+["'][^>]*>\s*/gi,
  /<link\s+rel=["']canonical["'][^>]*>\s*/gi,
  /<script\s+type=["']application\/ld\+json["']\s+data-kit-schema>[\s\S]*?<\/script>\s*/gi,
  /<meta\s+name=["']robots["'][^>]*>\s*/gi,
];
const OLD_IMAGE = [
  /<meta\s+property=["']og:image[^"']*["'][^>]*>\s*/gi,
  /<meta\s+name=["']twitter:(?:image|card)["'][^>]*>\s*/gi,
];
const OLD_ICON = /<link\s+rel=["'](?:icon|shortcut icon|apple-touch-icon)["'][^>]*>\s*/gi;

export const pageKeyOf = (html) => /<meta\s+name=["']kit-page["']\s+content=["']([\w-]+)["']/i.exec(html)?.[1] || null;

export function injectPreview(html) {
  if (/site-snippets\/kit-preview\.js/i.test(html) || !/<head\b[^>]*>/i.test(html)) return html;
  return html.replace(/<head\b[^>]*>/i, (m) => `${m}\n<script src="/site-snippets/kit-preview.js"></script>`);
}

export const beforeHeadEnd = (html, add) => (add.length && /<\/head>/i.test(html) ? html.replace(/<\/head>/i, () => `${add.join('\n')}\n</head>`) : html);

export function injectHead(html, h) {
  const keepImage = !h.image && /<meta\s+property=["']og:image["']/i.test(html);
  const keepIcon = !h.favicon && /<link\s+rel=["'](?:icon|apple-touch-icon)["']/i.test(html);
  const keepColor = /<meta\s+name=["']theme-color["']/i.test(html);
  let out = html;
  for (const re of OLD) out = out.replace(re, '');
  if (!keepImage) for (const re of OLD_IMAGE) out = out.replace(re, '');
  if (!keepIcon) out = out.replace(OLD_ICON, '');
  out = out.replace(/(<meta\s+name=["']kit-page["'][^>]*>)/i, (m) => `${m}\n${headTags({ ...h, color: keepColor ? '' : h.color, keepCard: keepImage })}`);
  if (h.lang) out = out.replace(/<html\b([^>]*?)\slang=["'][^"']*["']/i, (m, a) => `<html${a} lang="${esc(h.lang)}"`).replace(/<html(?![^>]*\slang=)([^>]*)>/i, (m, a) => `<html lang="${esc(h.lang)}"${a}>`);
  return out;
}

export function injectTags(html) {
  const config = /kit-tags-config\.js/i.test(html);
  const runtime = /site-snippets\/kit-tags\.js/i.test(html);
  if ((config && runtime) || !/<head\b[^>]*>/i.test(html)) return html;
  const add = [];
  if (!config) add.push('<script src="/kit-tags-config.js" defer></script>');
  if (!runtime) add.push('<script src="/site-snippets/kit-tags.js" defer></script>');
  return html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${add.join('\n')}`);
}
