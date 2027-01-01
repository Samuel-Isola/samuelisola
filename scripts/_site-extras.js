import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { themeCss, themeFontsHref, themeIsEmpty, cleanTheme } from '../shared/design.js';
import { scanHtml, applyChanges, cleanChanges } from '../shared/finder.js';
import { cleanSchema, cleanMeta, siteSchema } from '../shared/advanced.js';
import { beforeHeadEnd } from '../shared/head.js';
import { escHtml } from '../shared/safe.js';
import { swapTargets } from '../shared/personas.js';

const exists = (u) => stat(u).then(() => true, () => false);

export async function loadExtras(contentDir) {
  const read = (name, fallback) => readFile(new URL(name, contentDir), 'utf8').then(JSON.parse, () => fallback);
  const [theme, seasons, popups, forms, advanced, pages, site, surveys, personas, reviews] = await Promise.all([
    read('theme.json', {}), read('seasons.json', []), read('popups.json', []), read('forms.json', {}), read('advanced.json', {}), read('pages.json', {}), read('site.json', {}), read('surveys.json', []), read('personas.json', []), read('customer-reviews.json', null),
  ]);
  return {
    theme: cleanTheme(theme || {}),
    seasons: Array.isArray(seasons) ? seasons : [],
    popups: Array.isArray(popups) ? popups : [],
    surveys: Array.isArray(surveys) ? surveys : [],
    reviewPage: Array.isArray(reviews),
    personas: (Array.isArray(personas) ? personas : []).filter((p) => p && typeof p === 'object').map((p) => ({ id: p.id, key: p.key, text: p.text || {}, swaps: cleanChanges(p.swaps), pages: {} })),
    applications: Array.isArray(forms?.applications) ? forms.applications : [],
    schema: cleanSchema(advanced?.schema || {}),
    meta: cleanMeta(advanced?.meta || {}),
    finder: cleanChanges(advanced?.finder),
    pages: pages || {},
    site: site || {},
    scanned: {},
    missing: [],
  };
}

export function rewriteText(extras, rel, html) {
  const before = scanHtml(html);
  extras.scanned[rel] = before.map(({ kind, tag, attr, text, nth }) => ({ kind, tag, ...(attr ? { attr } : {}), text, nth }));
  const mine = extras.finder.filter((c) => c.page === rel);
  let out = html;
  if (mine.length) {
    const r = applyChanges(html, mine);
    extras.missing.push(...mine.filter((c) => r.missing.includes(c.id)).map((c) => ({ page: rel, text: c.text })));
    out = r.html;
  }
  const after = out === html ? before : scanHtml(out);
  for (const persona of extras.personas || []) {
    const wanted = persona.swaps.filter((c) => c.page === rel);
    if (!wanted.length) continue;
    const r = swapTargets(before, after, wanted);
    if (r.out.length) persona.pages[rel] = r.out;
    extras.missing.push(...r.missing.map((c) => ({ page: rel, text: c.text })));
  }
  return out;
}

export function addPersonas(extras, html, rel) {
  if (!extras.personas?.length || /kit-persona\.js/.test(html)) return html;
  return html.replace(/<head\b[^>]*>/i, (open) => `${open}\n<script src="/kit-personas.js"></script>\n<script src="/site-snippets/kit-persona.js" data-page="${escHtml(rel)}"></script>`);
}

export function headExtras(extras, key, head, { settings, html }) {
  const all = extras.meta.pages.all || {};
  const page = extras.meta.pages[key] || {};
  const custom = new Map([...(all.custom || []), ...(page.custom || [])].map((c) => [c.name, c]));
  return {
    ...head,
    url: page.canonical || head.url,
    noindex: page.noindex,
    nofollow: page.nofollow,
    ogType: page.ogType,
    custom: [...custom.values()],
    jsonLd: siteSchema({ schema: extras.schema, pageKey: key, settings, site: extras.site, pages: extras.pages, logo: head.favicon?.png192 || '', hasFaq: /data-faq\b/.test(html) || key === 'faq' }),
  };
}

export function addRuntime(extras, html, { cloudName }) {
  const add = [];
  if (cloudName && !/res\.cloudinary\.com["']\s*>/i.test(html)) add.push('<link rel="preconnect" href="https://res.cloudinary.com">');
  const fonts = themeFontsHref(extras.theme);
  if (fonts) add.push('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>', `<link rel="stylesheet" href="${escHtml(fonts)}" data-kit-fonts>`);
  if (!themeIsEmpty(extras.theme) && !/kit-theme\.css/.test(html)) add.push('<link rel="stylesheet" href="/kit-theme.css" data-kit-theme>');
  if (extras.seasons.length && !/kit-season\.js/.test(html)) add.push('<script src="/site-snippets/kit-season.js" defer></script>');
  if (extras.popups.length && !/kit-popups\.js/.test(html)) add.push('<script src="/site-snippets/kit-popups.js" defer></script>');
  if (extras.surveys?.length && !/kit-ask\.js/.test(html)) add.push('<script src="/site-snippets/kit-ask.js" defer></script>');
  if (/data-kit-application/.test(html) && !/kit-apply\.js/.test(html)) add.push('<script src="/site-snippets/kit-apply.js" defer></script>');
  return beforeHeadEnd(html, add);
}

const xml = (s) => escHtml(s);

export async function writeSiteFiles(extras, { dist, settings, indexable, publishedAt }) {
  await writeFile(new URL('kit-theme.css', dist), themeCss(extras.theme));
  await mkdir(new URL('content/', dist), { recursive: true });
  await writeFile(new URL('content/finder-pages.json', dist), JSON.stringify(extras.scanned));
  if (extras.personas?.length) await writeFile(new URL('kit-personas.js', dist), `window.KIT_PERSONAS=${JSON.stringify(extras.personas.map(({ id, key, text, pages }) => ({ id, key, text, pages })))};\n`);
  const base = settings?.url ? settings.url.replace(/([^/])$/, '$1/') : '';
  const stylesheets = await readFile(new URL('index.html', dist), 'utf8').then((t) => (t.match(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi) || []).join('\n'), () => '');
  const apps = [];
  for (const app of extras.applications) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(app.id)) continue;
    const dir = new URL(`apply/${app.id}/`, dist);
    if (await exists(new URL('index.html', dir))) continue;
    await mkdir(dir, { recursive: true });
    await writeFile(new URL('index.html', dir), standalone({
      title: `${app.title} | ${settings?.name || ''}`, description: app.intro.slice(0, 160), lang: settings?.language, stylesheets,
      body: `<main class="kit-standalone"><p><a href="/">${xml(settings?.name || 'Home')}</a></p><div data-kit-application="${app.id}"></div></main>`,
      scripts: '<script src="/site-snippets/kit-track.js" defer></script>\n<script src="/site-snippets/kit-apply.js" defer></script>',
    }));
    if (app.open) apps.push(`apply/${app.id}/`);
  }
  if (extras.reviewPage && !(await exists(new URL('review/index.html', dist)))) {
    await mkdir(new URL('review/', dist), { recursive: true });
    await writeFile(new URL('review/index.html', dist), standalone({
      title: `Leave a review | ${settings?.name || ''}`, lang: settings?.language, stylesheets, robots: 'noindex',
      body: `<main class="kit-standalone"><p><a href="/">${xml(settings?.name || 'Home')}</a></p><div data-kit-review-form></div></main>`,
      scripts: '<script src="/site-snippets/kit-review.js" defer></script>',
    }));
  }
  if (!(await exists(new URL('404.html', dist)))) {
    await writeFile(new URL('404.html', dist), standalone({
      title: `Page not found | ${settings?.name || ''}`, lang: settings?.language, stylesheets, robots: 'noindex',
      body: `<main class="kit-standalone"><h1>That page is not here</h1><p>It may have moved, or the link is wrong.</p><p><a href="/">Go to the home page</a></p></main>`,
    }));
  }
  if (!base) return;
  if (!(await exists(new URL('sitemap.xml', dist)))) {
    const day = new Date(publishedAt || Date.now()).toISOString().slice(0, 10);
    const urls = [...indexable, ...apps].map((p) => `  <url><loc>${xml(new URL(p, base).href)}</loc><lastmod>${day}</lastmod></url>`);
    await writeFile(new URL('sitemap.xml', dist), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
  }
  if (!(await exists(new URL('robots.txt', dist)))) await writeFile(new URL('robots.txt', dist), `User-agent: *\nDisallow: /admin/\nDisallow: /api/\nAllow: /\n\nSitemap: ${new URL('sitemap.xml', base).href}\n`);
}

function standalone({ title, description = '', lang = 'en', stylesheets, body, scripts = '', robots = '' }) {
  return `<!doctype html>
<html lang="${xml(lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${xml(title)}</title>
${description ? `<meta name="description" content="${xml(description)}">\n` : ''}${robots ? `<meta name="robots" content="${robots}">\n` : ''}${stylesheets}
<style>.kit-standalone{max-width:620px;margin:0 auto;padding:32px 16px}</style>
${scripts}
</head>
<body>
${body}
</body>
</html>
`;
}
