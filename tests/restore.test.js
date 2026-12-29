import { test } from 'node:test';
import assert from 'node:assert/strict';
import kit from '../shared/site.config.js';

const saved = new Map();
globalThis.localStorage = {
  getItem: (k) => saved.get(k) ?? null,
  setItem: (k, v) => saved.set(k, String(v)),
  removeItem: (k) => saved.delete(k),
};

const { createDemoBackend } = await import('../admin/data/demo.js');
const { createStore } = await import('../admin/data/store.js');

async function ownerStore() {
  saved.clear();
  const backend = createDemoBackend(kit);
  const session = await backend.auth.signIn('owner@example.com', 'demo-password');
  const store = createStore(backend, kit);
  await store.start(session);
  return store;
}

test('restore: experiments can always be undone back to the starting point', async () => {
  const store = await ownerStore();
  await store.backend.db.remove('versions/starting-point').catch(() => {});
  await store.saveDoc('finder', { changes: [] });
  await store.ensureStartingPoint();
  const before = structuredClone(await store.doc('theme', { fresh: true }));
  await store.saveDoc('theme', { vars: { accent: '#123456' } });
  await store.saveDoc('finder', { changes: [{ id: 'c1', page: 'index.html', kind: 'text', tag: 'h2', attr: '', text: 'Old', nth: 0, value: 'New' }] });
  const start = await store.startingPoint();
  assert.equal(start.kind, 'locked');
  assert.ok(await store.restoreVersion(start) > 0);
  assert.deepEqual((await store.doc('theme', { fresh: true })).vars, before.vars);
  assert.deepEqual((await store.doc('finder', { fresh: true })).changes, []);
  await assert.rejects(store.deleteRestorePoint('starting-point'));
  const kept = await store.versions({ fresh: true });
  assert.ok(kept.some((v) => v.label.startsWith('Before going back')), 'the state before restoring is saved too');
});
