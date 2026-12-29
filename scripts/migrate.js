import { fileURLToPath } from 'node:url';
import { connect } from './_env.js';
import { loadMigrations, runMigrations } from './_migrate.js';
import { KIT_VERSION } from '../shared/version.js';

const check = process.argv.includes('--check');

try {
  const { db, kit } = await connect();
  const migrations = await loadMigrations(fileURLToPath(new URL('../migrations/', import.meta.url)));
  const res = await runMigrations({ db, kit, migrations, check, log: (m) => console.log(`  ${m}`) });

  if (check) {
    console.log(`Database is on kit ${res.from || 'unversioned'}. This copy of the kit is ${KIT_VERSION}.`);
    if (!res.pending.length) console.log('No data changes are waiting.');
    else {
      console.log(`${res.pending.length} data change${res.pending.length === 1 ? ' is' : 's are'} waiting:`);
      res.pending.forEach((p) => console.log(`  ${p.id}: ${p.describe}`));
      console.log('Run npm run migrate to apply them.');
    }
    process.exit(0);
  }

  if (res.failed) {
    console.error(`\nStopped at ${res.failed.id}: ${res.failed.message}`);
    console.error('Nothing after it was run. Fix the cause and run npm run migrate again; finished steps are not repeated.');
    process.exit(1);
  }
  console.log(res.ran.length ? `\nDone. ${res.ran.length} data change${res.ran.length === 1 ? '' : 's'} applied. Database is on kit ${KIT_VERSION}.` : `\nNothing to change. Database is on kit ${KIT_VERSION}.`);
} catch (err) {
  console.error(`\n${err.message}\n`);
  process.exit(1);
}
