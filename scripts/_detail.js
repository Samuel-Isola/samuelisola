import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { injectHead } from '../shared/head.js';
import { imageUrl } from '../shared/cloudinary.js';
import { itemSchema } from '../shared/advanced.js';

const SLUG = /^[a-z0-9][a-z0-9-]{0,90}$/;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function buildDetailPages({ types, dist, contentDir, seo, settings, meta, schema }) {
  const made = [];
  if (!settings?.url) return made;
  const home = settings.url.replace(/([^/])$/, '$1/');
  for (const [key, type] of Object.entries(types)) {
    const d = type.detail;
    if (!d) continue;
    const rows = await readFile(new URL(`${key}.json`, contentDir), 'utf8').then(JSON.parse, () => []);
    const template = await readFile(new URL(d.template, dist), 'utf8').catch(() => null);
    if (!template) continue;
    const base = seo?.pages?.[d.page || key] || seo?.pages?.home || {};
    for (const row of rows) {
      if (!SLUG.test(row.slug || '')) continue;
      const head = d.head ? d.head(row, settings) : { title: row[type.title], description: base.description };
      const url = new URL(`${d.path}/${row.slug}/`, home).href;
      const pic = row[type.image]?.[0];
      const image = pic ? new URL(imageUrl(meta?.cloudName || '', pic, { w: 1200, h: 630, format: 'jpg' }), home).href : base.image;
      const jsonLd = itemSchema({ schema, row, type, url, image, description: head.description || base.description, settings });
      const html = injectHead(template, { ...base, title: `${head.title} | ${settings.name}`, description: head.description || base.description, url, image, imageAlt: pic ? pic.alt : base.imageAlt, ogType: typeof row.price === 'number' ? 'product' : 'website', jsonLd });
      const dir = new URL(`${d.path}/${row.slug}/`, dist);
      await mkdir(dir, { recursive: true });
      await writeFile(new URL('index.html', dir), html);
      made.push(url);
    }
  }
  if (made.length) {
    const sitemap = new URL('sitemap.xml', dist);
    const xml = await readFile(sitemap, 'utf8').catch(() => null);
    if (xml?.includes('</urlset>')) await writeFile(sitemap, xml.replace('</urlset>', `${made.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>`));
  }
  return made;
}
