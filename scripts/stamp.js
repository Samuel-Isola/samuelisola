import { resolve } from 'node:path';
import { stampLock } from './_upgrade.js';

try {
  const { version, count } = await stampLock(resolve(new URL('..', import.meta.url).pathname));
  console.log(`Stamped kit ${version}: ${count} files recorded in kit.lock.json. Copy the kit for a new client after this, so later upgrades know exactly what came from the kit.`);
} catch (err) {
  console.error(`\n${err.message}\n`);
  process.exit(1);
}
