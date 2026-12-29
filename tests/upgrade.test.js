import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { planUpgrade, applyUpgrade, matcher, CLIENT_OWNED, safeRel, cmpVersion, readVersion, stampLock } from '../scripts/_upgrade.js';

const put = async (root, files) => {
  for (const [p, body] of Object.entries(files)) {
    await mkdir(dirname(join(root, p)), { recursive: true });
    await writeFile(join(root, p), body);
  }
};
const read = (root, p) => readFile(join(root, p), 'utf8');
const has = (root, p) => stat(join(root, p)).then(() => true, () => false);
const ver = (v) => `export const KIT_VERSION = '${v}';\n`;
const config = (extra = '') => `export default { name: 'Site', firebase: { projectId: '' }, cloudinary: { cloudName: '' }${extra} };\n`;

async function fixture(t, { src = {}, dst = {}, from = '1.0.0', to = '1.1.0' } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'kit-up-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const s = join(root, 'master');
  const d = join(root, 'client');
  await put(s, { 'package.json': '{"type":"module"}', 'shared/version.js': ver(to), 'shared/site.config.js': config(), 'shared/a.js': 'a1', 'admin/b.js': 'b1', ...src });
  await put(d, { 'package.json': '{"type":"module"}', 'shared/version.js': ver(from), 'shared/site.config.js': config(", brand: 'Mine'"), 'shared/a.js': 'a1', 'admin/b.js': 'b1', ...dst });
  return { s, d };
}

const snapshot = async (root, rel = '', out = {}) => {
  for (const e of await readdir(join(root, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) await snapshot(root, p, out);
    else out[p] = createHash('sha256').update(await readFile(join(root, p))).digest('hex');
  }
  return out;
};

const acts = (plan) => Object.fromEntries(plan.items.map((i) => [i.path, i.action]));

test('client-owned files are matched, kit files are not', () => {
  const owned = matcher(CLIENT_OWNED);
  for (const p of ['shared/site.config.js', 'shared/schema.js', 'site/index.html', 'site/css/main.css', 'content/blog.json', 'seed/settings.json', '.env', '.env.local', '.kit-publish.json', 'kit.lock.json', '.kit-backup/1.0.0-to-1.1.0/x.js', 'node_modules/x/y.js', 'dist/index.html', 'a/b/.DS_Store', 'ak.service-account.json']) assert.ok(owned(p), p);
  for (const p of ['shared/plans.js', 'admin/app.js', '.env.example', 'scripts/upgrade.js', 'migrations/0001-plan-features.js', 'package.json', 'siteplans.js']) assert.ok(!owned(p), p);
});

test('safeRel rejects anything that could leave the folder', () => {
  for (const p of ['../x', 'a/../../x', '/etc/passwd', 'a\\b', '', 'a/..', null]) assert.equal(safeRel(p), false, String(p));
  for (const p of ['a.js', 'a/b/c.js', '.hidden/x', 'a..b/c']) assert.equal(safeRel(p), true, p);
});

test('versions compare numerically', () => {
  assert.equal(cmpVersion('1.10.0', '1.9.0'), 1);
  assert.equal(cmpVersion('1.0.0', '1.0.0'), 0);
  assert.equal(cmpVersion('0.9.9', '1.0.0'), -1);
  assert.equal(cmpVersion(null, '0.0.1'), -1);
});

test('a dry run reports changes and writes nothing', async (t) => {
  const { s, d } = await fixture(t, { src: { 'shared/a.js': 'a2', 'shared/new.js': 'n' } });
  const before = await snapshot(d);
  const plan = await planUpgrade({ src: s, dst: d });
  assert.equal(plan.from, '1.0.0');
  assert.equal(plan.to, '1.1.0');
  assert.equal(plan.legacy, true);
  assert.equal(acts(plan)['shared/a.js'], 'update');
  assert.equal(acts(plan)['shared/new.js'], 'add');
  assert.deepEqual(await snapshot(d), before);
});

test('first upgrade of an unversioned copy treats every changed file as a kit update', async (t) => {
  const { s, d } = await fixture(t, { src: { 'shared/a.js': 'a2' }, dst: { 'shared/a.js': 'old-local' } });
  const plan = await planUpgrade({ src: s, dst: d });
  const item = plan.items.find((i) => i.path === 'shared/a.js');
  assert.equal(item.action, 'update');
  assert.equal(item.legacy, true);
});

test('apply updates kit files, backs up what it overwrites and leaves client files alone', async (t) => {
  const { s, d } = await fixture(t, {
    src: { 'shared/a.js': 'a2', 'shared/new.js': 'n', 'site/index.html': 'master-site', 'content/x.json': 'master-content', '.env.example': 'KEY=' },
    dst: { 'site/index.html': 'client-site', 'content/blog.json': '[]', '.env': 'SECRET=1', '.kit-publish.json': '{}', 'seed/settings.json': '{}' },
  });
  const plan = await planUpgrade({ src: s, dst: d });
  const done = await applyUpgrade(plan, { src: s, dst: d, now: Date.UTC(2026, 11, 10, 9, 30, 0) });
  assert.equal(await read(d, 'shared/a.js'), 'a2');
  assert.equal(await read(d, 'shared/new.js'), 'n');
  assert.equal(await read(d, '.env.example'), 'KEY=');
  assert.equal(await read(d, 'shared/version.js'), ver('1.1.0'));
  assert.equal(await read(d, 'site/index.html'), 'client-site');
  assert.equal(await read(d, '.env'), 'SECRET=1');
  assert.equal(await read(d, 'content/blog.json'), '[]');
  assert.ok(!(await has(d, 'content/x.json')));
  assert.match(await read(d, 'shared/site.config.js'), /brand: 'Mine'/);
  assert.equal(done.backup, '.kit-backup/1.0.0-to-1.1.0-2026-12-10T09-30-00');
  assert.equal(await read(d, `${done.backup}/shared/a.js`), 'a1');
  assert.equal(await read(d, `${done.backup}/shared/version.js`), ver('1.0.0'));
  const lock = JSON.parse(await read(d, 'kit.lock.json'));
  assert.equal(lock.version, '1.1.0');
  assert.ok(lock.files['shared/a.js']);
  assert.ok(!('site/index.html' in lock.files));
  assert.ok(!('.env' in lock.files));
});

test('after an upgrade, running again finds nothing to do', async (t) => {
  const { s, d } = await fixture(t, { src: { 'shared/a.js': 'a2', 'shared/new.js': 'n' } });
  await applyUpgrade(await planUpgrade({ src: s, dst: d }), { src: s, dst: d });
  const again = await planUpgrade({ src: s, dst: d });
  assert.equal(again.legacy, false);
  assert.deepEqual(again.items, []);
  assert.equal(again.from, '1.1.0');
});

test('a file changed only in the client is kept, and a file changed in both gets a .kit-new copy', async (t) => {
  const { s, d } = await fixture(t);
  await applyUpgrade(await planUpgrade({ src: s, dst: d }), { src: s, dst: d });
  await put(d, { 'shared/a.js': 'client-a', 'admin/b.js': 'client-b' });
  await put(s, { 'admin/b.js': 'kit-b', 'shared/version.js': ver('1.2.0') });
  const plan = await planUpgrade({ src: s, dst: d });
  assert.equal(acts(plan)['shared/a.js'], 'keep');
  assert.equal(acts(plan)['admin/b.js'], 'conflict');
  const done = await applyUpgrade(plan, { src: s, dst: d });
  assert.deepEqual(done.conflicts, ['admin/b.js']);
  assert.equal(await read(d, 'admin/b.js'), 'client-b');
  assert.equal(await read(d, 'admin/b.js.kit-new'), 'kit-b');
  assert.equal(await read(d, 'shared/a.js'), 'client-a');
  const next = await planUpgrade({ src: s, dst: d });
  assert.equal(next.items.find((i) => i.path === 'admin/b.js')?.action, 'keep');
  assert.equal(next.items.find((i) => i.path === 'admin/b.js.kit-new'), undefined);
});

test('a client change the kit never touched is reported as kept', async (t) => {
  const { s, d } = await fixture(t);
  await applyUpgrade(await planUpgrade({ src: s, dst: d }), { src: s, dst: d });
  await put(d, { 'shared/a.js': 'client-a' });
  await put(s, { 'admin/b.js': 'kit-b' });
  const plan = await planUpgrade({ src: s, dst: d });
  assert.equal(acts(plan)['shared/a.js'], 'keep');
  assert.equal(acts(plan)['admin/b.js'], 'update');
  await applyUpgrade(plan, { src: s, dst: d });
  assert.equal(await read(d, 'shared/a.js'), 'client-a');
  assert.equal(await read(d, 'admin/b.js'), 'kit-b');
  const after = await planUpgrade({ src: s, dst: d });
  assert.equal(acts(after)['shared/a.js'], 'keep');
});

test('files the kit dropped are removed with a backup, unless the client changed them', async (t) => {
  const { s, d } = await fixture(t, { src: { 'admin/old.js': 'old', 'admin/old2.js': 'old2' }, dst: { 'admin/old.js': 'old', 'admin/old2.js': 'old2' } });
  await applyUpgrade(await planUpgrade({ src: s, dst: d }), { src: s, dst: d });
  await put(d, { 'admin/old2.js': 'client-edit' });
  await rm(join(s, 'admin/old.js'));
  await rm(join(s, 'admin/old2.js'));
  await put(s, { 'shared/version.js': ver('1.2.0') });
  const plan = await planUpgrade({ src: s, dst: d });
  assert.equal(acts(plan)['admin/old.js'], 'remove');
  assert.equal(acts(plan)['admin/old2.js'], 'orphan');
  const done = await applyUpgrade(plan, { src: s, dst: d });
  assert.ok(!(await has(d, 'admin/old.js')));
  assert.equal(await read(d, 'admin/old2.js'), 'client-edit');
  assert.equal(await read(d, `${done.backup}/admin/old.js`), 'old');
  assert.equal(done.removed, 1);
});

test('.kit-keep protects extra files from being touched', async (t) => {
  const { s, d } = await fixture(t, {
    src: { 'admin/b.js': 'kit-b', 'admin/pages/custom.js': 'kit-custom', 'shared/a.js': 'a2' },
    dst: { '.kit-keep': '# my own pages\nadmin/pages/custom.js\nadmin/b.js\n', 'admin/pages/custom.js': 'mine', 'admin/b.js': 'mine-b' },
  });
  const plan = await planUpgrade({ src: s, dst: d });
  assert.equal(acts(plan)['admin/pages/custom.js'], undefined);
  assert.equal(acts(plan)['admin/b.js'], undefined);
  assert.equal(acts(plan)['shared/a.js'], 'update');
  await applyUpgrade(plan, { src: s, dst: d });
  assert.equal(await read(d, 'admin/pages/custom.js'), 'mine');
  assert.equal(await read(d, 'admin/b.js'), 'mine-b');
  assert.ok(!(await has(d, 'kit.lock.json.kit-new')));
});

test('a poisoned lock file cannot make the upgrade touch files outside the folder', async (t) => {
  const { s, d } = await fixture(t);
  const outside = join(dirname(d), 'outside.txt');
  await writeFile(outside, 'keep me');
  await writeFile(join(d, 'kit.lock.json'), JSON.stringify({ version: '1.0.0', files: { '../outside.txt': createHash('sha256').update('keep me').digest('hex'), '/etc/hostname': 'x', 'shared/a.js': createHash('sha256').update('a1').digest('hex') } }));
  const plan = await planUpgrade({ src: s, dst: d });
  assert.ok(plan.items.every((i) => safeRel(i.path)));
  await applyUpgrade(plan, { src: s, dst: d });
  assert.equal(await readFile(outside, 'utf8'), 'keep me');
});

test('going back to an older version is refused unless forced', async (t) => {
  const { s, d } = await fixture(t, { from: '1.3.0', to: '1.1.0' });
  await assert.rejects(planUpgrade({ src: s, dst: d }), /newer than 1\.1\.0/);
  const plan = await planUpgrade({ src: s, dst: d, force: true });
  assert.equal(plan.to, '1.1.0');
});

test('a folder that is not a kit copy is refused', async (t) => {
  const { s } = await fixture(t);
  const empty = await mkdtemp(join(tmpdir(), 'kit-empty-'));
  t.after(() => rm(empty, { recursive: true, force: true }));
  await assert.rejects(planUpgrade({ src: s, dst: empty }), /doesn't look like a copy of the kit/);
});

test('settings the client config lacks are reported, and client values are not touched', async (t) => {
  const { s, d } = await fixture(t, { src: { 'shared/site.config.js': "export default { name: 'Site', firebase: { projectId: '' }, cloudinary: { cloudName: '' }, pwa: { color: '#fff' }, help: { x: 1 } };\n" } });
  const plan = await planUpgrade({ src: s, dst: d });
  assert.ok(plan.settings.includes('pwa.color'));
  assert.ok(!plan.settings.some((k) => k.startsWith('help.')));
  assert.ok(!plan.settings.includes('name'));
  assert.equal(acts(plan)['shared/site.config.js'], undefined);
});

test('links are never followed', async (t) => {
  const { s, d } = await fixture(t);
  const secret = join(dirname(d), 'secret.txt');
  await writeFile(secret, 'private');
  await symlink(secret, join(s, 'shared/leak.js'));
  await rm(join(d, 'shared/a.js'));
  await symlink(secret, join(d, 'shared/a.js'));
  await put(s, { 'shared/a.js': 'a2' });
  const plan = await planUpgrade({ src: s, dst: d });
  assert.ok(!plan.items.some((i) => i.path === 'shared/leak.js'));
  assert.equal(acts(plan)['shared/a.js'], 'skip');
  await applyUpgrade(plan, { src: s, dst: d });
  assert.equal(await readFile(secret, 'utf8'), 'private');
});

test('readVersion handles a missing file', async (t) => {
  const { s } = await fixture(t);
  assert.equal(await readVersion(s), '1.1.0');
  assert.equal(await readVersion(join(s, 'nope')), null);
});

test('a stamped kit gives new clients an exact record, so the first upgrade is not guesswork', async (t) => {
  const { s, d } = await fixture(t, { dst: {}, from: '1.1.0' });
  await put(s, { 'site/index.html': 'master-site', '.env': 'X=1' });
  const stamped = await stampLock(s);
  assert.equal(stamped.version, '1.1.0');
  const lock = JSON.parse(await read(s, 'kit.lock.json'));
  assert.ok(lock.files['shared/a.js']);
  assert.ok(!('site/index.html' in lock.files));
  assert.ok(!('.env' in lock.files));
  assert.ok(!('shared/site.config.js' in lock.files));
  await writeFile(join(d, 'kit.lock.json'), await read(s, 'kit.lock.json'));
  await put(d, { 'shared/a.js': 'client-a' });
  await put(s, { 'admin/b.js': 'kit-b', 'shared/version.js': ver('1.2.0') });
  const plan = await planUpgrade({ src: s, dst: d });
  assert.equal(plan.legacy, false);
  assert.equal(acts(plan)['admin/b.js'], 'update');
  assert.equal(acts(plan)['shared/a.js'], 'keep');
});

test('hidden files lost when the kit was copied around are put back before they are needed', async (t) => {
  const templates = { 'scripts/templates/gitignore': '.env\n', 'scripts/templates/env.example': 'SITE_URL=\n' };
  const { s, d } = await fixture(t, { src: templates });
  await stampLock(s);
  assert.equal(await read(s, '.gitignore'), '.env\n');
  await rm(join(s, '.env.example'));
  const plan = await planUpgrade({ src: s, dst: d });
  assert.equal(acts(plan)['.gitignore'], 'add');
  assert.equal(acts(plan)['.env.example'], 'add');
});
