import { resolve, join } from 'node:path';
import { planUpgrade, applyUpgrade } from './_upgrade.js';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const target = args.find((a) => !a.startsWith('--'));
const apply = flags.has('--apply');
const force = flags.has('--force');

const src = resolve(new URL('..', import.meta.url).pathname);

const fail = (msg) => {
  console.error(`\n${msg}\n`);
  process.exit(1);
};

if (!target) fail('Tell me which client folder to upgrade, for example:\n  npm run upgrade -- ../clients/acme-fitness\nAdd --apply to make the changes. Without it nothing is touched.');

const dst = resolve(target);
if (dst === src) fail('That is the master kit itself. Point this at a client folder.');

const list = (title, items, show = (i) => i.path, cap = 12) => {
  if (!items.length) return;
  console.log(`\n${title} (${items.length})`);
  for (const i of items.slice(0, cap)) console.log(`  ${show(i)}`);
  if (items.length > cap) console.log(`  …and ${items.length - cap} more`);
};

try {
  const plan = await planUpgrade({ src, dst, force });
  const by = (a) => plan.items.filter((i) => i.action === a);

  console.log(`\nKit upgrade: ${plan.from || 'unversioned'} → ${plan.to}${plan.legacy ? '  (first upgrade for this folder, so every changed file is treated as a kit update)' : ''}`);
  console.log(`Folder: ${dst}`);

  list('New files', by('add'));
  list('Updated files', by('update'));
  list('Removed (no longer in the kit)', by('remove'));
  list('Kept as they are here (changed in this client, not in the kit)', by('keep'));
  list('Changed in both places. Your version stays; the kit version is saved next to it as .kit-new', by('conflict'), (i) => `${i.path}`);
  list('No longer in the kit but changed here, so left alone', by('orphan'));
  list('Skipped', by('skip'), (i) => `${i.path} (${i.note})`);
  if (plan.settings.length) list('New settings in site.config.js this client does not have yet', plan.settings.map((path) => ({ path })));

  const touched = plan.counts.add + plan.counts.update + plan.counts.remove + plan.counts.conflict;
  if (!touched) {
    console.log('\nNothing to change. This folder is up to date.');
    if (apply && plan.from !== plan.to) {
      await applyUpgrade(plan, { src, dst });
      console.log('Version record updated.');
    }
    process.exit(0);
  }

  if (!apply) {
    console.log('\nDry run only. Nothing was changed. Run again with --apply to make these changes.');
    process.exit(0);
  }

  const done = await applyUpgrade(plan, { src, dst });
  console.log(`\nDone. ${done.added} added, ${done.updated} updated, ${done.removed} removed.`);
  if (done.backup) console.log(`Old copies of changed files are in ${join(dst, done.backup)}`);
  if (done.conflicts.length) console.log(`${done.conflicts.length} file(s) need a look: compare each with its .kit-new copy, merge by hand, then delete the .kit-new file.`);
  console.log('\nNext, inside the client folder:');
  console.log('  npm test');
  console.log('  npm run migrate');
  console.log('  npm run rules:deploy');
  console.log('  then push, and publish once from the admin.');
} catch (err) {
  fail(err.message);
}
