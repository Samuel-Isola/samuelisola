import { types, pages as pageDefs, site as siteDef, typeKeys } from './schema.js';
import { settingsDef, resolveSettings } from './settings.js';
import { seoDef, resolveHead, keywordProblems } from './seo.js';
import { dayKey } from './locale.js';
import { allowedTypes } from './plans.js';
import { validateEntry, validateSections } from './checks.js';
import { entryTitle, getPath, isShown, isEmpty } from './content.js';
import { publicTags } from './tracking.js';
import { cleanTheme, publicSeasons } from './design.js';
import { cleanPopups, popupProblems } from './popups.js';
import { cleanForms, applicationProblems } from './forms.js';
import { cleanSchema, cleanMeta, advancedProblems } from './advanced.js';
import { cleanChanges } from './finder.js';
import { publicFunnels } from './cro.js';

const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);
export const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (b.createdAt ?? 0) - (a.createdAt ?? 0);

function publicValue(field, v) {
  if (field.type === 'images') {
    return (Array.isArray(v) ? v : []).filter((img) => img && typeof img === 'object').map((img) => ({
      id: img.id, w: img.w, h: img.h, alt: img.alt || '', focus: img.focus || null,
      ...(img.src ? { src: img.src } : {}), ...(img.srcset ? { srcset: img.srcset } : {}),
    }));
  }
  if (field.type === 'list') return (Array.isArray(v) ? v : []).map((row) => Object.fromEntries(Object.keys(field.fields || {}).map((k) => [k, row?.[k] ?? ''])));
  return v ?? null;
}

export function publicEntry(type, e) {
  const out = { id: e.id };
  for (const [k, f] of Object.entries(type.fields)) out[k] = isShown(f, e) ? publicValue(f, e[k]) : null;
  if (type.detail) out.slug = type.detail.slug ? type.detail.slug(e) : String(e.id).toLowerCase();
  return out;
}

export function publicSections(def, doc = {}) {
  const out = {};
  for (const [sKey, s] of Object.entries(def.sections)) {
    out[sKey] = {};
    for (const [fKey, f] of Object.entries(s.fields)) out[sKey][fKey] = publicValue(f, getPath(doc, `${sKey}.${fKey}`));
  }
  return out;
}

function extras({ plan, docs, now }, errors) {
  const on = (f) => !!plan.features[f];
  const theme = on('design') ? cleanTheme(docs.theme || {}) : { vars: {}, fonts: {} };
  const seasons = on('seasons') ? publicSeasons(docs.seasons) : [];
  const popups = on('popups') ? cleanPopups(docs.popups).items : [];
  if (on('popups')) for (const m of popupProblems(docs.popups?.items || [])) errors.push({ settings: 'popups', message: m });
  const forms = cleanForms(docs.forms || {});
  if (!on('forms')) forms.applications = [];
  for (const m of applicationProblems(forms.applications.filter((a) => a.open))) errors.push({ settings: 'forms', message: m });
  const advanced = { schema: cleanSchema(on('advanced') ? docs.schema : {}), meta: cleanMeta(on('advanced') ? docs.meta : {}), finder: on('advanced') ? cleanChanges(docs.finder?.changes) : [] };
  if (on('advanced')) for (const m of advancedProblems({ schema: docs.schema, meta: docs.meta })) errors.push({ settings: 'advanced', message: m });
  const funnels = on('insights') ? publicFunnels(docs.cro || {}) : [];
  return { theme, seasons, popups: popups.filter((p) => p.on && (!p.to || p.to > now)).map(({ name, ...p }) => p), forms, advanced, funnels };
}

export function contentFiles(content, { cloudName = '', entries = 0, at = Date.now() } = {}) {
  const files = {};
  for (const k of ['site', 'pages', 'settings', 'seo', 'tags', 'theme', 'seasons', 'popups', 'forms', 'advanced', 'funnels']) files[k] = content[k];
  for (const [t, rows] of Object.entries(content.types)) files[t] = rows;
  files.meta = { publishedAt: at, cloudName, currency: content.settings.currency, language: content.settings.language, timezone: content.settings.timezone, types: Object.keys(content.types), entries };
  return files;
}

export function prepareContent({ plan, entries = {}, pages = {}, site = {}, settings: settingsDoc = {}, seo = {}, tracking = {}, kit = {}, now = Date.now(), ...docs }) {
  const errors = [];
  const content = { site: {}, pages: {}, types: {}, settings: {}, seo: {}, tags: null };
  const settings = resolveSettings(settingsDoc, kit);
  let live = 0;

  for (const t of allowedTypes(plan, typeKeys)) {
    const rows = (entries[t] || []).filter((e) => e.status === 'live').sort(byOrder);
    live += rows.length;
    for (const e of rows) {
      const title = entryTitle(types[t], e);
      for (const p of validateEntry(types[t], e)) errors.push({ type: t, id: e.id, title, message: `${title}: ${lc(p.message)}` });
    }
    content.types[t] = rows.map((e) => publicEntry(types[t], e));
  }
  if (live > plan.limits.liveEntries) {
    errors.push({ message: `You have ${live} live entries and your plan allows ${plan.limits.liveEntries}. Hide some, or ask about a bigger plan.` });
  }

  for (const [key, def] of Object.entries(pageDefs)) {
    const doc = pages[key] || {};
    for (const p of validateSections(def, doc)) errors.push({ page: key, message: `${def.label} page: ${lc(p.message)}` });
    content.pages[key] = publicSections(def, doc);
  }

  for (const p of validateSections(siteDef, site)) errors.push({ settings: 'site', message: `Site info: ${lc(p.message)}` });
  content.site = publicSections(siteDef, site);
  const a = content.site.announcement;
  if (a && a.until && dayKey(now, settings.timezone) > dayKey(a.until, 'UTC')) a.on = false;

  const saved = (part, key) => (isEmpty(settingsDoc?.[part]?.[key]) ? settings[key] : settingsDoc[part][key]);
  const flatSettings = Object.fromEntries(['site', 'region'].map((part) => [part, Object.fromEntries(Object.keys(settingsDef.sections[part].fields).map((key) => [key, saved(part, key)]))]));
  for (const p of validateSections(settingsDef, flatSettings)) errors.push({ settings: 'settings', message: `Site settings: ${lc(p.message)}` });
  const { idleMinutes, ...publicSettings } = settings;
  content.settings = publicSettings;

  const seoDoc = { ...seo, site: { title: settings.name, ...(seo.site || {}) } };
  const seoProblems = [...validateSections(seoDef, seoDoc).map((p) => p.message), ...keywordProblems(seoDoc.site.keywords || [])];
  for (const m of [...new Set(seoProblems)]) errors.push({ settings: 'seo', message: `Search and sharing: ${lc(m)}` });
  const cloudName = kit.cloudinary?.cloudName || '';
  content.seo = {
    pages: Object.fromEntries(Object.keys(pageDefs).map((k) => [k, resolveHead({ seo: seoDoc, settings, pageKey: k, cloudName })])),
    favicon: seoDoc.images?.favicon || null,
  };

  content.tags = plan.features.tracking ? publicTags(tracking, { insights: !!plan.features.insights }) : null;

  Object.assign(content, extras({ plan, docs, now }, errors));

  return { errors, live, content };
}
