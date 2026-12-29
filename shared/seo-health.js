import { stuffingWarnings, defaultPageTitle } from './seo.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function seoHealth({ seo = {}, settings = {}, site = {}, pageDefs = {}, types = {}, entries = {}, media = [], meta = {} }) {
  const out = [];
  const add = (level, text, href = '', fix = '') => out.push({ level, text, href, fix });
  const s = seo.site || {};
  const url = String(settings.url || '');

  if (!/^https:\/\/[^/]+\.[^/]+/i.test(url)) add('bad', 'The website address is missing or does not start with https, so search engines and shared links can point to the wrong place.', '#/settings', 'Set the address');
  else add('ok', 'The website address is set and secure.');

  const title = String(s.title || settings.name || '').trim();
  if (!s.title) add('warn', 'The site title is only your business name. Add what you sell or do, then your name.', '#/seo', 'Write a title');
  else if (title.length < 25) add('warn', `The site title is short (${title.length} characters). Aim for 40 to 60.`, '#/seo', 'Lengthen it');
  else add('ok', 'The site title is a good length.');

  const description = String(s.description || '').trim();
  if (!description) add('bad', 'There is no site description, so Google picks its own words to show under your name.', '#/seo', 'Write one');
  else if (description.length < 70) add('warn', `The site description is short (${description.length} characters). Aim for 120 to 160.`, '#/seo', 'Add more detail');
  else add('ok', 'The site description is a good length.');

  if (!seo.images?.share) add('warn', 'There is no preview picture, so a shared link shows up as plain text.', '#/seo', 'Add a picture');
  else add('ok', 'Shared links have a preview picture.');
  if (!seo.images?.favicon) add('warn', 'There is no site icon for browser tabs and phone home screens.', '#/seo', 'Add an icon');
  else add('ok', 'The site icon is set.');

  const titles = new Map();
  for (const key of Object.keys(pageDefs)) {
    const t = String(seo[`p_${key}`]?.title || defaultPageTitle(key, settings, seo)).trim().toLowerCase();
    titles.set(t, [...(titles.get(t) || []), pageDefs[key].label]);
  }
  const twins = [...titles.values()].filter((list) => list.length > 1);
  if (twins.length) add('warn', `These pages share one title: ${twins[0].join(', ')}. Give each its own.`, '#/seo', 'Change titles');
  else add('ok', 'Every page has its own title.');

  const hidden = Object.entries(meta.pages || {}).filter(([, m]) => m?.noindex).map(([k]) => (k === 'all' ? 'the whole site' : pageDefs[k]?.label || k));
  if (hidden.length) add((meta.pages?.all?.noindex || meta.pages?.home?.noindex) ? 'bad' : 'warn', `Hidden from search engines: ${hidden.join(', ')}.`, '#/schema', 'Check this');
  else add('ok', 'No page is hidden from search engines.');

  const noAlt = media.filter((m) => !String(m.alt || '').trim()).length;
  if (noAlt) add('warn', `${plural(noAlt, 'photo')} ${noAlt === 1 ? 'has' : 'have'} no description. Descriptions help people using screen readers and image search.`, '#/media', 'Describe photos');
  else if (media.length) add('ok', 'Every photo has a description.');

  for (const [key, def] of Object.entries(types)) {
    if (!def.fields?.description) continue;
    const thin = (entries[key] || []).filter((e) => e.status === 'live' && String(e.description || '').trim().length < 30).length;
    if (thin) add('warn', `${plural(thin, `live ${def.one}`)} ${thin === 1 ? 'has' : 'have'} little or no description.`, '#/entries', 'Add descriptions');
  }

  if (!site.contact?.phone && !site.contact?.whatsapp && !site.contact?.email) add('warn', 'There are no contact details, which search engines use to trust a local business.', '#/site', 'Add contacts');
  if (!site.business?.address) add('warn', 'There is no address or area. Local searches rely on it, even if you only deliver.', '#/site', 'Add your area');

  const stuffed = stuffingWarnings(seo);
  if (stuffed.length) add('warn', stuffed[0], '#/seo', 'Reword it');

  const order = { bad: 0, warn: 1, ok: 2 };
  out.sort((a, b) => order[a.level] - order[b.level]);
  return { checks: out, passed: out.filter((c) => c.level === 'ok').length, total: out.length };
}
