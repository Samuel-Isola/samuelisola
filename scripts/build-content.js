import { mkdir, writeFile, rm } from 'node:fs/promises';
import { loadEnv, connect, HANDOFF } from './_env.js';
import { types, typeKeys, pages as pageDefs } from '../shared/schema.js';
import { resolvePlan, allowedTypes } from '../shared/plans.js';
import { prepareContent, contentFiles } from '../shared/publish-check.js';

const OUT = process.env.CONTENT_DIR ? new URL(`file://${process.env.CONTENT_DIR.replace(/\/?$/, '/')}`) : new URL('../content/', import.meta.url);
const EXTRA_DOCS = ['theme', 'seasons', 'popups', 'forms', 'schema', 'meta', 'finder', 'cro', 'experiments', 'surveys', 'personas', 'reviews'];
const write = (name, data) => writeFile(new URL(name, OUT), JSON.stringify(data, null, 1));

async function main() {
  const env0 = await loadEnv();
  if (!env0.GOOGLE_SERVICE_ACCOUNT) {
    console.warn('No GOOGLE_SERVICE_ACCOUNT set, so the site builds with the files already in content/.');
    await rm(HANDOFF, { force: true });
    return;
  }
  const { kit, db } = await connect();

  const building = await db.query('publishes', { where: [['status', '==', 'building']], limit: 10 });
  const pub = building.sort((a, b) => b.startedAt - a.startedAt)[0] || null;

  let result;
  let counts = null;
  try {
    const plan = resolvePlan(await db.get('config/plan'));
    const entries = {};
    for (const t of allowedTypes(plan, typeKeys)) entries[t] = await db.query(t, { where: [['status', '==', 'live']] });
    const pageKeys = Object.keys(pageDefs);
    const pageDocs = Object.fromEntries(await Promise.all(pageKeys.map(async (k) => [k, (await db.get(`pages/${k}`)) || {}])));
    const [site, settings, seo, tracking, ...rest] = await Promise.all(['site', 'settings', 'seo', 'tracking', ...EXTRA_DOCS].map(async (k) => (await db.get(`config/${k}`)) || {}));
    const docs = Object.fromEntries(EXTRA_DOCS.map((k, i) => [k, rest[i]]));
    result = prepareContent({ ...docs, plan, entries, pages: pageDocs, site, settings, seo, tracking, kit });
    const counted = typeKeys.filter((t) => types[t].publicCounts);
    if (counted.length && plan.features.insights) {
      const days = await db.query('insights', { orderBy: [['date', 'desc']], limit: 400 }).catch(() => []);
      const ids = new Set(counted.flatMap((t) => (result.content.types[t] || []).map((e) => e.id)));
      counts = {};
      for (const day of days) for (const [id, n] of Object.entries(day.items || {})) if (ids.has(id)) counts[id] = (counts[id] || 0) + n;
    }
  } catch (e) {
    console.error(e);
    if (pub) {
      await db.update(`publishes/${pub.id}`, { status: 'failed', finishedAt: Date.now(), errors: [{ message: "The build couldn't read your content. Nothing changed. Try again in a minute." }] }).catch(() => {});
    }
    return process.exit(1);
  }

  const { errors, live, content } = result;
  if (errors.length) {
    console.error(`Publish stopped. ${errors.length} thing${errors.length === 1 ? '' : 's'} to fix:`);
    errors.forEach((e) => console.error(`  - ${e.message}`));
    if (pub) await db.update(`publishes/${pub.id}`, { status: 'failed', finishedAt: Date.now(), errors: errors.slice(0, 30) });
    return process.exit(1);
  }

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  const files = contentFiles(content, { cloudName: kit.cloudinary.cloudName, entries: live });
  for (const [name, data] of Object.entries(files)) await write(`${name}.json`, data);
  await db.set('config/formsLive', { applications: content.forms.applications, at: Date.now() }).catch((e) => console.warn('Could not record the published forms:', e.message));
  if (counts) await write('counts.json', counts);
  await writeFile(HANDOFF, JSON.stringify({ id: pub?.id || null, live, pages: content.pages }));
  console.log(`Content ready: ${live} live entries, ${Object.keys(content.pages).length} pages.`);
}

await main();
