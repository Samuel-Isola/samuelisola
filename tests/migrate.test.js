import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT, docs, reset } from './_mock.js';
import { createFirestore } from '../shared/firestore.js';
import { loadMigrations, runMigrations } from '../scripts/_migrate.js';
import { KIT_VERSION } from '../shared/version.js';
import { tierFeatures } from '../shared/plans.js';

const db = () => createFirestore({ projectId: PROJECT, getToken: null });
const REAL = fileURLToPath(new URL('../migrations/', import.meta.url));
const mig = (id, fn) => ({ id, describe: id, run: fn });

test('migrations run in order and are recorded with the kit version', async () => {
  reset();
  const order = [];
  const res = await runMigrations({ db: db(), kit: {}, version: '2.0.0', now: () => 111, migrations: [mig('0001-a', () => order.push('a')), mig('0002-b', () => order.push('b'))] });
  assert.deepEqual(order, ['a', 'b']);
  assert.deepEqual(res.ran, ['0001-a', '0002-b']);
  assert.equal(res.failed, null);
  assert.deepEqual(docs.get('config/kit'), { version: '2.0.0', migrated: ['0001-a', '0002-b'], migratedAt: 111 });
});

test('migrations that already ran are not run again', async () => {
  reset({ 'config/kit': { version: '1.0.0', migrated: ['0001-a'], migratedAt: 1 } });
  const order = [];
  const res = await runMigrations({ db: db(), kit: {}, version: '1.1.0', migrations: [mig('0001-a', () => order.push('a')), mig('0002-b', () => order.push('b'))] });
  assert.deepEqual(order, ['b']);
  assert.deepEqual(res.ran, ['0002-b']);
  assert.deepEqual(docs.get('config/kit').migrated, ['0001-a', '0002-b']);
  const again = await runMigrations({ db: db(), kit: {}, version: '1.1.0', migrations: [mig('0001-a', () => order.push('x')), mig('0002-b', () => order.push('y'))] });
  assert.deepEqual(again.ran, []);
  assert.deepEqual(order, ['b']);
});

test('a failure stops the run, keeps finished steps and leaves the version alone', async () => {
  reset({ 'config/kit': { version: '1.0.0', migrated: [], migratedAt: 1 } });
  const order = [];
  const res = await runMigrations({ db: db(), kit: {}, version: '1.1.0', migrations: [
    mig('0001-a', () => order.push('a')),
    mig('0002-b', () => { throw new Error('boom'); }),
    mig('0003-c', () => order.push('c')),
  ] });
  assert.deepEqual(order, ['a']);
  assert.deepEqual(res.failed, { id: '0002-b', message: 'boom' });
  assert.deepEqual(res.ran, ['0001-a']);
  const saved = docs.get('config/kit');
  assert.equal(saved.version, '1.0.0');
  assert.deepEqual(saved.migrated, ['0001-a']);
  const retry = await runMigrations({ db: db(), kit: {}, version: '1.1.0', migrations: [
    mig('0001-a', () => order.push('a2')),
    mig('0002-b', () => order.push('b')),
    mig('0003-c', () => order.push('c')),
  ] });
  assert.deepEqual(order, ['a', 'b', 'c']);
  assert.equal(retry.failed, null);
  assert.equal(docs.get('config/kit').version, '1.1.0');
});

test('a failure on the first step writes nothing', async () => {
  reset();
  const res = await runMigrations({ db: db(), kit: {}, version: '1.1.0', migrations: [mig('0001-a', () => { throw new Error('no'); })] });
  assert.equal(res.failed.id, '0001-a');
  assert.equal(docs.has('config/kit'), false);
});

test('check mode lists what is waiting and writes nothing', async () => {
  reset({ 'config/kit': { version: '1.0.0', migrated: ['0001-a'], migratedAt: 1 } });
  let ran = 0;
  const res = await runMigrations({ db: db(), kit: {}, check: true, migrations: [mig('0001-a', () => ran++), mig('0002-b', () => ran++)] });
  assert.equal(ran, 0);
  assert.deepEqual(res.pending.map((p) => p.id), ['0002-b']);
  assert.equal(res.from, '1.0.0');
  assert.deepEqual(docs.get('config/kit'), { version: '1.0.0', migrated: ['0001-a'], migratedAt: 1 });
});

test('with no steps waiting, only the version is brought up to date', async () => {
  reset({ 'config/kit': { version: '1.0.0', migrated: ['0001-a'], migratedAt: 1 } });
  const res = await runMigrations({ db: db(), kit: {}, version: '1.0.1', migrations: [mig('0001-a', () => {})] });
  assert.deepEqual(res.ran, []);
  assert.equal(docs.get('config/kit').version, '1.0.1');
});

test('the real migrations load in order and carry a description', async () => {
  const list = await loadMigrations(REAL);
  assert.ok(list.length >= 1);
  assert.deepEqual(list.map((m) => m.id), [...list.map((m) => m.id)].sort());
  assert.equal(list[0].id, '0001-plan-features');
  for (const m of list) { assert.equal(typeof m.run, 'function'); assert.ok(m.describe.length > 5); }
});

test('two migrations with the same number are refused', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kit-mig-'));
  try {
    await writeFile(join(dir, '0001-a.js'), 'export default { describe: "a", run() {} };');
    await writeFile(join(dir, '0001-b.js'), 'export default { describe: "b", run() {} };');
    await writeFile(join(dir, 'notes.txt'), 'ignored');
    await assert.rejects(loadMigrations(dir), /share the number 0001/);
    await rm(join(dir, '0001-b.js'));
    await writeFile(join(dir, '0002-c.js'), 'export default { describe: "c" };');
    await assert.rejects(loadMigrations(dir), /no run function/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a missing migrations folder means nothing to run', async () => {
  assert.deepEqual(await loadMigrations(join(tmpdir(), 'kit-does-not-exist')), []);
});

test('plan switches are added only where missing, and set switches are never changed', async () => {
  const all = tierFeatures('growth');
  const { crm, tracking, ...old } = all;
  reset({ 'config/plan': { tier: 'growth', features: { ...old, media: false }, limits: { a: 1 }, care: true } });
  const logs = [];
  const migrations = await loadMigrations(REAL);
  const res = await runMigrations({ db: db(), kit: {}, migrations, log: (m) => logs.push(m) });
  assert.equal(res.failed, null);
  const plan = docs.get('config/plan');
  assert.equal(plan.features.crm, true);
  assert.equal(plan.features.tracking, true);
  assert.equal(plan.features.media, false);
  assert.equal(plan.care, true);
  assert.deepEqual(plan.limits, { a: 1 });
  assert.ok(logs.some((l) => /Added 2 switches: .*crm/.test(l)));
  assert.equal(docs.get('config/kit').version, KIT_VERSION);

  const before = structuredClone(docs.get('config/plan'));
  reset({ 'config/plan': before, 'config/kit': { version: '1.0.0', migrated: [] } });
  await runMigrations({ db: db(), kit: {}, migrations });
  assert.deepEqual(docs.get('config/plan'), before);
});

test('the plan migration copes with a project that has no plan yet', async () => {
  reset();
  const res = await runMigrations({ db: db(), kit: {}, migrations: await loadMigrations(REAL) });
  assert.equal(res.failed, null);
  assert.equal(docs.has('config/plan'), false);
});

test('only the super admin can read the kit record, and nobody can write it from a browser', async () => {
  const { buildRules } = await import('../scripts/rules.js');
  const rules = buildRules();
  assert.match(rules, /match \/config\/kit \{ allow read: if isSuper\(\); \}/);
  assert.doesNotMatch(rules, /match \/config\/kit[^}]*allow (create|update|write)/);
});
