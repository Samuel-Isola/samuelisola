import { cp, rm, readFile, writeFile, stat, readdir } from 'node:fs/promises';
import { injectHead, injectTags, injectPreview, pageKeyOf } from '../shared/head.js';
import { loadExtras, rewriteText, headExtras, addRuntime, addPersonas, writeSiteFiles } from './_site-extras.js';
import { tagsPrelude } from '../shared/tracking.js';
import { adminManifest, appIcons, brandAdminHtml } from '../shared/pwa.js';
import { loadEnv } from './_env.js';
import { scopeSiteRules } from './_headers.js';
import { buildDetailPages } from './_detail.js';
import { loadTests, addTest } from './_tests.js';
import { types } from '../shared/schema.js';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
const exists = (u) => stat(u).then(() => true, () => false);

const env = await loadEnv();
const siteDir = new URL(`${(env.SITE_DIR || 'site').replace(/\/?$/, '/')}`, root);
if (!(await exists(siteDir))) throw new Error(`No site folder at ${siteDir.pathname}. Put your website in site/ or set SITE_DIR.`);

await rm(dist, { recursive: true, force: true });
await cp(siteDir, dist, { recursive: true });
for (const dir of ['content', 'admin', 'shared', 'site-snippets']) {
  if (await exists(new URL(`${dir}/`, root))) await cp(new URL(`${dir}/`, root), new URL(`${dir}/`, dist), { recursive: true });
}
const contentDir = new URL(`${(env.CONTENT_DIR || 'content').replace(/\/?$/, '/')}`, root);
const seo = await readFile(new URL('seo.json', contentDir), 'utf8').then(JSON.parse, () => null);
const SKIP = new Set(['admin', 'shared', 'content', 'site-snippets']);
async function htmlFiles(dir, rel = '') {
  const out = [];
  for (const d of await readdir(dir, { withFileTypes: true })) {
    if (!rel && SKIP.has(d.name)) continue;
    if (d.isDirectory()) out.push(...await htmlFiles(new URL(`${d.name}/`, dir), `${rel}${d.name}/`));
    else if (d.name.endsWith('.html')) out.push(`${rel}${d.name}`);
  }
  return out;
}
const settingsDoc = await readFile(new URL('settings.json', contentDir), 'utf8').then(JSON.parse, () => null);
const meta = await readFile(new URL('meta.json', contentDir), 'utf8').then(JSON.parse, () => null);
const extras = await loadExtras(contentDir);
const allPages = await htmlFiles(dist);
const templates = new Set(Object.values(types).map((t) => t.detail?.template).filter(Boolean));
const tests = await loadTests(contentDir, allPages, templates);
let testPlaced = false;
const indexable = [];
const tags = await readFile(new URL('tags.json', contentDir), 'utf8').then(JSON.parse, () => null);
if (tags && typeof tags === 'object') await writeFile(new URL('kit-tags-config.js', dist), tagsPrelude(tags));
let tagged = 0;
let tracked = 0;
for (const rel of allPages) {
  const file = new URL(rel, dist);
  const text = await readFile(file, 'utf8');
  let next = rewriteText(extras, rel, text);
  const key = pageKeyOf(text);
  const path = rel.replace(/(^|\/)index\.html$/, '$1');
  const head = seo?.pages && key && seo.pages[key];
  if (head) {
    let url = head.url;
    try { url = new URL(path, head.url).href; } catch { }
    next = injectHead(next, headExtras(extras, key, { ...head, url }, { settings: settingsDoc || {}, html: next }));
    tagged++;
  }
  next = addTest(tests, next, { rel, key, base: settingsDoc?.url });
  if (next.includes('/site-snippets/kit-ab.js')) testPlaced = true;
  if (rel !== '404.html' && !templates.has(rel) && !tests.copies.has(rel) && !extras.meta.pages[key]?.noindex && !/<meta\s+name=["']robots["'][^>]*noindex/i.test(next)) indexable.push(path);
  if (tags) {
    const withTags = injectTags(next);
    if (withTags !== next) tracked++;
    next = withTags;
  }
  next = injectPreview(addPersonas(extras, addRuntime(extras, next, { cloudName: meta?.cloudName }), rel));
  if (next !== text) await writeFile(file, next);
}
if (tests.run && !testPlaced) console.warn(`Test "${tests.run.id}" is not running on the website: no page is named "${tests.run.page}" in its kit-page tag.`);
await writeSiteFiles(extras, { dist, settings: settingsDoc, indexable, publishedAt: meta?.publishedAt });
const detail = await buildDetailPages({ types, dist, contentDir, seo, settings: settingsDoc, meta, schema: extras.schema });
for (const m of extras.missing) console.warn(`Wording change: the text "${m.text.slice(0, 60)}" is no longer on ${m.page}, so that change was skipped.`);
if (settingsDoc?.name && (await exists(new URL('admin/index.html', dist)))) {
  const icons = appIcons(seo?.favicon, meta?.cloudName);
  await writeFile(new URL('admin/manifest.webmanifest', dist), JSON.stringify(adminManifest({ name: settingsDoc.name, language: settingsDoc.language, icons }), null, 1));
  const indexUrl = new URL('admin/index.html', dist);
  await writeFile(indexUrl, brandAdminHtml(await readFile(indexUrl, 'utf8'), { name: settingsDoc.name, icons }));
}
const kitHeaders = await readFile(new URL('_headers', root), 'utf8');
const siteHeaders = await readFile(new URL('_headers', siteDir), 'utf8').catch(() => '');
const entries = (await readdir(siteDir, { withFileTypes: true })).map((d) => ({ name: d.name, dir: d.isDirectory() }));
await writeFile(new URL('_headers', dist), `${scopeSiteRules(siteHeaders, entries).trim()}\n\n${kitHeaders.trim()}\n`.trimStart());
console.log(`Site assembled in dist/.${detail.length ? ` ${detail.length} detail page${detail.length === 1 ? '' : 's'} built.` : ''}${tagged ? ` Search and sharing tags added to ${tagged} page${tagged === 1 ? '' : 's'}.` : ''}${tracked ? ` Tracking added to ${tracked} page${tracked === 1 ? '' : 's'}.` : ''}`);
