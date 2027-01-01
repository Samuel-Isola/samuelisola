import { pages } from './schema.js';

export const DESIGN_DOCS = ['theme', 'seasons', 'popups', 'forms', 'schema', 'meta', 'finder', 'cro', 'surveys', 'personas', 'reviews'];
export const VERSION_DOCS = ['site', 'settings', 'seo', ...DESIGN_DOCS];
const STAMPS = ['id', 'updatedAt', 'updatedBy', 'updatedByName', '_live', 'care'];

export const bare = (d) => Object.fromEntries(Object.entries(d || {}).filter(([k]) => !STAMPS.includes(k)));

export async function gatherVersion(page, doc) {
  const data = { pages: {} };
  for (const key of Object.keys(pages)) data.pages[key] = bare(await page(key));
  const docs = await Promise.all(VERSION_DOCS.map((n) => doc(n)));
  VERSION_DOCS.forEach((n, i) => { data[n] = bare(docs[i] || {}); });
  return data;
}
