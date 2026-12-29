import { readdir, readFile, writeFile, mkdir, copyFile, rm, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

export const CLIENT_OWNED = [
  'shared/site.config.js',
  'shared/schema.js',
  'site/**',
  'content/**',
  'seed/**',
  'dist/**',
  'node_modules/**',
  '.git/**',
  '.wrangler/**',
  '.netlify/**',
  '.kit-backup/**',
  '.env',
  '.env.local',
  '.env.*.local',
  '.kit-publish.json',
  '.kit-keep',
  'kit.lock.json',
  '.DS_Store',
  '**/.DS_Store',
  '*.service-account.json',
];

const LOCK = 'kit.lock.json';
const VERSION_FILE = 'shared/version.js';

const rx = (pattern) => new RegExp(`^${pattern
  .split('**/').join('\u0001')
  .replace(/[.+^${}()|[\]\\]/g, '\\$&')
  .replace(/\*\*/g, '\u0002')
  .replace(/\*/g, '[^/]*')
  .replace(/\u0002/g, '.*')
  .replace(/\u0001/g, '(?:.*/)?')}$`);

export const matcher = (patterns) => {
  const list = patterns.map((p) => (p.endsWith('/') ? `${p}**` : p)).map(rx);
  return (path) => list.some((r) => r.test(path));
};

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const exists = (p) => lstat(p).then((s) => s, () => null);

export const safeRel = (p) => typeof p === 'string' && p !== '' && !p.startsWith('/') && !/(^|\/)\.\.(\/|$)/.test(p) && !p.includes('\\') && !p.includes('\0');

export const cmpVersion = (a, b) => {
  const pa = String(a || '0').split('.').map(Number);
  const pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
};

const HIDDEN = [['scripts/templates/gitignore', '.gitignore'], ['scripts/templates/env.example', '.env.example']];

export async function restoreHidden(dir) {
  for (const [from, to] of HIDDEN) {
    if (!(await exists(join(dir, to))) && (await exists(join(dir, from)))) await copyFile(join(dir, from), join(dir, to));
  }
}

export async function readVersion(dir) {
  const text = await readFile(join(dir, VERSION_FILE), 'utf8').catch(() => '');
  return text.match(/KIT_VERSION\s*=\s*['"]([^'"]+)['"]/)?.[1] || null;
}

async function walk(root, skip, rel = '', out = new Map()) {
  for (const d of await readdir(join(root, rel), { withFileTypes: true })) {
    const path = rel ? `${rel}/${d.name}` : d.name;
    if (d.isSymbolicLink()) continue;
    if (d.isDirectory()) {
      if (skip(`${path}/x`) && skip(`${path}/y/z`)) continue;
      await walk(root, skip, path, out);
    } else if (d.isFile() && !skip(path)) out.set(path, sha(await readFile(join(root, path))));
  }
  return out;
}

async function readLock(dst) {
  try {
    const lock = JSON.parse(await readFile(join(dst, LOCK), 'utf8'));
    const files = Object.fromEntries(Object.entries(lock.files || {}).filter(([p, h]) => safeRel(p) && typeof h === 'string'));
    return { version: lock.version || null, files };
  } catch { return null; }
}

async function keepList(dst) {
  const text = await readFile(join(dst, '.kit-keep'), 'utf8').catch(() => '');
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

const flat = (o, p = '') => Object.entries(o || {}).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flat(v, `${p}${k}.`) : [`${p}${k}`]));

async function newSettings(src, dst) {
  const load = async (dir) => (await import(`${pathToFileURL(join(dir, 'shared/site.config.js')).href}?t=${Date.now()}${Math.random()}`)).default;
  try {
    const have = new Set(flat(await load(dst)));
    return flat(await load(src)).filter((k) => !have.has(k) && !k.startsWith('help.'));
  } catch { return []; }
}

export async function planUpgrade({ src, dst, force = false }) {
  if (!(await exists(join(dst, 'shared/site.config.js')))) throw new Error("That folder doesn't look like a copy of the kit: shared/site.config.js is missing.");
  if (!(await exists(join(src, VERSION_FILE)))) throw new Error('The source kit has no shared/version.js, so it cannot be used for an upgrade.');
  const [from, to] = [await readVersion(dst), await readVersion(src)];
  if (from && to && cmpVersion(from, to) > 0 && !force) throw new Error(`That copy is on version ${from}, newer than ${to}. Use --force only if you mean to go back.`);

  const owned = matcher([...CLIENT_OWNED, ...(await keepList(dst))]);
  const lock = await readLock(dst);
  await restoreHidden(src);
  const have = await walk(src, owned);
  const items = [];

  for (const [path, srcHash] of have) {
    const target = join(dst, path);
    const st = await exists(target);
    if (!st) { items.push({ path, action: 'add' }); continue; }
    if (st.isSymbolicLink() || !st.isFile()) { items.push({ path, action: 'skip', note: 'a link or folder is in the way' }); continue; }
    const dstHash = sha(await readFile(target));
    if (dstHash === srcHash) continue;
    const locked = lock?.files[path];
    if (!locked) items.push({ path, action: 'update', legacy: true });
    else if (dstHash === locked) items.push({ path, action: 'update' });
    else if (locked === srcHash) items.push({ path, action: 'keep', note: 'changed here, unchanged in the kit' });
    else items.push({ path, action: force ? 'update' : 'conflict', forced: force });
  }

  if (lock) {
    for (const [path, locked] of Object.entries(lock.files)) {
      if (have.has(path) || owned(path)) continue;
      const st = await exists(join(dst, path));
      if (!st || !st.isFile()) continue;
      const same = sha(await readFile(join(dst, path))) === locked;
      items.push({ path, action: same || force ? 'remove' : 'orphan' });
    }
  }

  const count = (a) => items.filter((i) => i.action === a).length;
  return {
    from, to, legacy: !lock, hashes: Object.fromEntries(have), items,
    settings: await newSettings(src, dst),
    counts: { add: count('add'), update: count('update'), remove: count('remove'), conflict: count('conflict'), keep: count('keep'), orphan: count('orphan'), skip: count('skip') },
  };
}

const stamp = (now) => new Date(now).toISOString().replace(/[:.]/g, '-').slice(0, 19);

export async function applyUpgrade(plan, { src, dst, now = Date.now() }) {
  const changed = plan.items.filter((i) => ['update', 'remove', 'conflict'].includes(i.action));
  const backup = changed.some((i) => i.action !== 'conflict') ? join('.kit-backup', `${plan.from || 'unversioned'}-to-${plan.to}-${stamp(now)}`) : null;
  const done = { added: 0, updated: 0, removed: 0, conflicts: [], backup };

  for (const item of plan.items) {
    if (!safeRel(item.path)) continue;
    const from = join(src, item.path);
    const to = join(dst, item.path);
    if (item.action === 'add') {
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
      done.added++;
    } else if (item.action === 'update') {
      await mkdir(dirname(join(dst, backup, item.path)), { recursive: true });
      await copyFile(to, join(dst, backup, item.path));
      await copyFile(from, to);
      done.updated++;
    } else if (item.action === 'remove') {
      await mkdir(dirname(join(dst, backup, item.path)), { recursive: true });
      await copyFile(to, join(dst, backup, item.path));
      await rm(to);
      done.removed++;
    } else if (item.action === 'conflict') {
      await copyFile(from, `${to}.kit-new`);
      done.conflicts.push(item.path);
    }
  }

  const lock = { version: plan.to, files: plan.hashes };
  await writeFile(join(dst, LOCK), `${JSON.stringify(lock, null, 1)}\n`);
  return done;
}

export async function stampLock(dir) {
  const version = await readVersion(dir);
  if (!version) throw new Error('shared/version.js is missing, so there is nothing to stamp.');
  await restoreHidden(dir);
  const files = Object.fromEntries(await walk(dir, matcher(CLIENT_OWNED)));
  await writeFile(join(dir, LOCK), `${JSON.stringify({ version, files }, null, 1)}\n`);
  return { version, count: Object.keys(files).length };
}
