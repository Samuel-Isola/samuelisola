import { tierFeatures } from '../shared/plans.js';

export default {
  describe: 'Add plan switches that were introduced after this client was set up',
  async run({ db, log }) {
    const plan = await db.get('config/plan');
    if (!plan) return log('No plan saved yet, nothing to add.');
    const want = tierFeatures(plan.tier);
    const have = plan.features || {};
    const patch = {};
    for (const [key, on] of Object.entries(want)) if (!(key in have)) patch[`features.${key}`] = on;
    const keys = Object.keys(patch);
    if (!keys.length) return log('Plan already has every switch.');
    await db.update('config/plan', patch, { mustExist: true });
    log(`Added ${keys.length} switch${keys.length === 1 ? '' : 'es'}: ${keys.map((k) => k.slice(9)).join(', ')}`);
  },
};
