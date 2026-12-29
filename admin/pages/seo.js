import { html, setHtml } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { sectionForm } from '../core/section-form.js';
import { imageUrl } from '../../shared/cloudinary.js';
import { stuffingWarnings, defaultPageTitle, SHARE } from '../../shared/seo.js';
import { seoHealth } from '../../shared/seo-health.js';

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export default function seoPage(page, ctx) {
  const { store, kit } = ctx;
  const cloud = kit.cloudinary.cloudName;
  const host = () => { try { return new URL(store.settings.url).host; } catch { return store.settings.url || 'yoursite.com'; } };
  const doc = { ...store.seo, site: { sameEverywhere: true, title: store.settings.name, ...(store.seo.site || {}) } };

  const read = (v) => {
    const seo = {};
    for (const [p, val] of Object.entries(v)) {
      const [s, f] = p.split('.');
      (seo[s] ||= {})[f] = val;
    }
    return seo;
  };
  const headFor = (v, key) => {
    const seo = read(v);
    const p = seo[`p_${key}`] || {};
    const same = seo.site?.sameEverywhere !== false;
    return {
      title: p.title || defaultPageTitle(key, store.settings, seo),
      description: (!same && p.description) || seo.site?.description || '',
      image: p.share || seo.images?.share || null,
    };
  };

  const serp = (h) => html`<div class="serp" aria-label="How it can look in Google">
    <span class="tiny muted">${host()}</span>
    <span class="serp-title">${clip(h.title || store.settings.name, 62)}</span>
    <span class="small">${h.description ? clip(h.description, 160) : 'Add a description so Google shows your own words here.'}</span>
  </div>`;
  const card = (h) => html`<div class="share-card" aria-label="How a shared link can look">
    ${h.image ? html`<img class="share-img" src="${imageUrl(cloud, h.image, { w: 600, h: Math.round(600 / (SHARE.w / SHARE.h)) })}" alt="">` : html`<span class="share-ph">No preview image yet. Apps show a plain link instead.</span>`}
    <span class="share-text"><span class="tiny muted">${host().toUpperCase()}</span><span class="share-title">${h.title}</span><span class="tiny muted">${clip(h.description, 110)}</span></span>
  </div>`;
  const tab = (v) => {
    const fav = v['images.favicon'];
    return html`<span class="tab-prev" aria-label="How it looks on a browser tab">${fav ? html`<img src="${imageUrl(cloud, fav, { w: 32, h: 32 })}" alt="">` : html`<span class="tab-ico"></span>`}<span>${headFor(v, 'home').title}</span></span>`;
  };
  const warnings = (v) => {
    const list = stuffingWarnings(read(v));
    if (!list.length) return html`<p class="small muted hint">${icon('checkCircle', 16)}<span>No repeated keywords. Your text reads naturally.</span></p>`;
    return html`<ul class="warn-list">${list.map((w) => html`<li>${icon('alert', 16)}<span>${w}</span></li>`)}</ul>`;
  };

  const pageKeys = Object.keys(store.pageDefs);
  const live = {
    'home-serp': (v) => serp(headFor(v, 'home')),
    'home-card': (v) => card(headFor(v, 'home')),
    tab,
    warnings,
  };
  const below = {
    'site.description': () => html`<div data-live="home-serp"></div>`,
    'site.keywords': () => html`<div class="stack-sm"><span class="eyebrow">Spam check</span><div data-live="warnings"></div></div>`,
    'images.favicon': () => html`<div data-live="tab"></div>`,
    'images.share': () => html`<div data-live="home-card"></div>`,
  };
  for (const key of pageKeys) {
    live[`p-${key}`] = (v) => html`${serp(headFor(v, key))}${card(headFor(v, key))}`;
    live[`fold-p_${key}`] = (v) => {
      const own = ['title', 'description', 'share'].filter((f) => v[`p_${key}.${f}`] && (f !== 'description' || v['site.sameEverywhere'] === false));
      return own.length ? `Own ${own.map((f) => ({ title: 'title', description: 'description', share: 'preview image' }[f])).join(', ')}` : 'Uses the site-wide title, description and image';
    };
    below[`p_${key}`] = () => html`<div class="stack-sm"><span class="eyebrow">Preview</span><div class="stack-sm" data-live="p-${key}"></div></div>`;
  }

  const form = sectionForm(page, ctx, {
    def: store.seoDef,
    doc,
    title: 'Search and sharing',
    intro: 'What Google and social apps show for your site: the title, the description, the small tab icon and the picture on shared links. Changes go live the next time you publish.',
    top: html`<div class="narrow" data-health></div>`,
    save: (p) => store.saveConfig('seo', p),
    hidden: (p, v) => p.endsWith('.description') && p.startsWith('p_') && v['site.sameEverywhere'] !== false,
    note: (sKey, s) => (s.page
      ? ''
      : sKey === 'site' ? html`<p class="tiny muted hint">${icon('info', 14)}<span>Write for people first. Search engines rank pages that read naturally, and they push down pages that repeat the same words.</span></p>` : ''),
    below,
    live,
  });
  drawHealth(page, ctx);
  return form.cleanup;
}

async function drawHealth(page, ctx) {
  const { store, access } = ctx;
  const host = page.querySelector('[data-health]');
  if (!host) return;
  const types = store.allowedTypes();
  const [lists, media, meta] = await Promise.all([
    Promise.all(types.map((t) => store.entries(t).catch(() => []))),
    access.can('media') ? store.media().catch(() => []) : [],
    store.doc('meta').catch(() => ({})),
  ]);
  if (!ctx.alive) return;
  const r = seoHealth({
    seo: store.seo, settings: store.settings, site: store.site, pageDefs: store.pageDefs,
    types: Object.fromEntries(types.map((t) => [t, store.types[t]])),
    entries: Object.fromEntries(types.map((t, i) => [t, lists[i]])),
    media, meta: meta || {},
  });
  const todo = r.checks.filter((c) => c.level !== 'ok');
  setHtml(host, html`<details class="card more" ${todo.some((c) => c.level === 'bad') ? 'open' : ''}>
    <summary>Search health<span class="tiny muted">${todo.length ? `${r.passed} of ${r.total} checks pass, ${todo.length} to look at` : 'All checks pass'}</span></summary>
    <ul class="health">${r.checks.map((c) => html`<li class="health-${c.level}">${icon(c.level === 'ok' ? 'checkCircle' : 'alert', 18)}<span class="grow">${c.text}${c.href && c.href !== '#/seo' ? html` <a href="${c.href}">${c.fix}</a>` : ''}</span></li>`)}</ul>
    <p class="tiny muted">These checks cover what the admin can see. They do not promise a position in search results.</p>
  </details>`);
}
