import { types, typeKeys } from '../shared/schema.js';
import { imageIdsOf } from '../shared/content.js';

export function prune(value) {
  if (Array.isArray(value)) return value.map(prune);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== null && v !== undefined)
        .map(([k, v]) => [k, prune(v)]),
    );
  }
  return value;
}

export function seedWrites({ entries, pages, site, settings, seo }, livePages, now) {
  const stamp = { updatedAt: now, updatedBy: 'seed', updatedByName: 'Seed' };
  const writes = [];
  for (const t of typeKeys) {
    for (const row of entries[t]) {
      const { id, slug, ...rest } = row;
      const fields = prune('slug' in types[t].fields ? { ...rest, slug } : rest);
      writes.push({ op: 'set', path: `${t}/${id}`, data: { ...fields, imageIds: imageIdsOf(types[t], fields), createdAt: now - fields.order, ...stamp } });
    }
  }
  for (const [key, doc] of Object.entries(pages)) writes.push({ op: 'set', path: `pages/${key}`, data: { ...prune(doc), _live: livePages[key], ...stamp } });
  writes.push({ op: 'set', path: 'config/site', data: { ...prune(site), ...stamp } });
  writes.push({ op: 'set', path: 'config/settings', data: { ...prune(settings), ...stamp } });
  writes.push({ op: 'set', path: 'config/seo', data: { ...prune(seo), ...stamp } });
  return writes;
}
