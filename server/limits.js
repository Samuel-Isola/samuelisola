import { fail } from './core.js';

const spent = new Map();
export const resetSpent = () => spent.clear();

export function burstLimit(max, window) {
  const tries = new Map();
  const check = (who, message) => {
    const now = Date.now();
    if (tries.size > 5000) tries.clear();
    const t = tries.get(who);
    if (!t || now - t.at > window) { tries.set(who, { at: now, n: 1 }); return; }
    t.n += 1;
    if (t.n > max) fail(429, message);
  };
  check.reset = () => tries.clear();
  return check;
}

export const countAt = async (db, path) => Number((await db.get(path))?.n || 0);

export async function bump(db, path, day) {
  const [out] = (await db.commit([{ op: 'increment', path, data: { n: 1 }, set: { day } }])) || [];
  return Number(out?.[0] ?? await countAt(db, path));
}

export async function room(db, path, max, message) {
  if (spent.get(path) >= max) fail(429, message);
  const n = await countAt(db, path);
  if (spent.size > 2000) spent.clear();
  if (n >= max) { spent.set(path, n); fail(429, message); }
}

export async function take(db, path, max, day, message) {
  if (await bump(db, path, day) > max) fail(429, message);
}
