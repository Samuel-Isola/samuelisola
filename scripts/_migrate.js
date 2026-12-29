import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { KIT_VERSION } from '../shared/version.js';

export const STATE = 'config/kit';

export async function loadMigrations(dir) {
  const names = (await readdir(dir).catch(() => [])).filter((n) => /^\d{4}-[a-z0-9-]+\.js$/.test(n)).sort();
  const seen = new Set();
  const out = [];
  for (const name of names) {
    const number = name.slice(0, 4);
    if (seen.has(number)) throw new Error(`Two migrations share the number ${number}. Rename one.`);
    seen.add(number);
    const mod = (await import(pathToFileURL(join(dir, name)).href)).default;
    if (!mod || typeof mod.run !== 'function') throw new Error(`Migration ${name} has no run function.`);
    out.push({ id: name.replace(/\.js$/, ''), describe: mod.describe || name, run: mod.run });
  }
  return out;
}

export async function runMigrations({ db, kit, migrations, version = KIT_VERSION, check = false, log = () => {}, now = Date.now }) {
  const state = (await db.get(STATE)) || {};
  const done = Array.isArray(state.migrated) ? state.migrated.filter((x) => typeof x === 'string') : [];
  const pending = migrations.filter((m) => !done.includes(m.id));
  const result = { from: state.version || null, to: version, pending: pending.map((m) => ({ id: m.id, describe: m.describe })), ran: [], failed: null };
  if (check) return result;

  const save = (v) => db.set(STATE, { version: v, migrated: done, migratedAt: now() });
  for (const m of pending) {
    log(`Running ${m.id}: ${m.describe}`);
    try {
      await m.run({ db, kit, log });
    } catch (err) {
      result.failed = { id: m.id, message: err?.message || String(err) };
      if (result.ran.length) await save(state.version || '');
      return result;
    }
    done.push(m.id);
    result.ran.push(m.id);
  }
  if (result.ran.length || state.version !== version) await save(version);
  return result;
}
