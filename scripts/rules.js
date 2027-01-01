import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { types, pages, site, typeKeys } from '../shared/schema.js';
import { SYSTEM_FIELDS, optionValues } from '../shared/content.js';
import { settingsDef, projectDef } from '../shared/settings.js';
import { seoDef } from '../shared/seo.js';
import { trackingDef } from '../shared/tracking.js';
import { connectionsDef } from '../shared/connections.js';
import { FEATURES, rank } from '../shared/plans.js';
import { SESSION } from '../shared/session.js';
import { STAGES } from '../shared/forms.js';

const STATUSES = ['draft', 'ready', 'live', 'hidden'];
const q = (a) => `[${a.map((s) => `'${s}'`).join(', ')}]`;
const slack = (max) => max * 2 + 20;
const featureTiers = `{${Object.entries(FEATURES).map(([k, f]) => `'${k}': ${rank(f.from)}`).join(', ')}}`;

function fieldCheck(v, f) {
  switch (f.type) {
    case 'text': case 'textarea':
      return `(${v} is string && ${v}.size() <= ${slack(f.max || 500)})`;
    case 'code':
      return `(${v} is string && (${v} == '' || (${v}.size() <= ${f.max || 100} && ${v}.matches('${f.pattern.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'))))`;
    case 'secret':
      return `(${v} is string && ${v}.size() <= 24)`;
    case 'url': case 'email': case 'phone':
      return `(${v} is string && ${v}.size() <= 300)`;
    case 'money': case 'number':
      return `(${v} == null || ${v} is number)`;
    case 'date': case 'datetime':
      return `(${v} == null || ${v} is int)`;
    case 'toggle':
      return `${v} is bool`;
    case 'select':
      return `(${v} == null || ${v} == '' || ${v} in ${q(optionValues(f.options))})`;
    case 'color':
      return `(${v} == null || ${v} == '' || (${v} is string && ${v}.matches('^#[0-9a-fA-F]{6}$')))`;
    case 'currency':
      return `(${v} is string && ${v}.matches('^[A-Z]{3}$'))`;
    case 'timezone':
      return `(${v} is string && ${v}.size() <= 64 && ${v}.matches('^[A-Za-z0-9_+/-]+$'))`;
    case 'locale':
      return `(${v} is string && ${v}.size() <= 35 && ${v}.matches('^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$'))`;
    case 'keywords':
      return `(${v} is list && ${v}.size() <= 10)`;
    case 'image':
      return `(${v} == null || (${v} is map && ${v}.keys().hasOnly(['id', 'w', 'h', 'alt', 'focus', 'src', 'srcset']) && (!('id' in ${v}) || (${v}.id is string && ${v}.id.size() <= 300))))`;
    case 'tags':
      return `(${v} is list && ${v}.size() <= ${f.options.length} && ${v}.toSet().difference(${q(f.options)}.toSet()).size() == 0)`;
    case 'images': {
      const max = f.max || 10;
      const each = Array.from({ length: max }, (_, i) => `(${v}.size() <= ${i} || (${v}[${i}] is map && ${v}[${i}].get('id', '') is string && ${v}[${i}].get('alt', '') is string && ${v}[${i}].get('alt', '').size() <= 300))`).join(' && ');
      return `(${v} is list && ${v}.size() <= ${max} && ${each})`;
    }
    case 'list':
      return `(${v} is list && ${v}.size() <= ${f.max || 50})`;
    default:
      return 'true';
  }
}

const optional = (obj, key, f) => `(!('${key}' in ${obj}) || ${fieldCheck(`${obj}.${key}`, f)})`;

function typeBlock(key, def, first) {
  const fields = Object.keys(def.fields);
  const checks = Object.entries(def.fields).map(([k, f]) => `        && ${optional('d', k, f)}`).join('\n');
  const fn = `valid_${key}`;
  return `
    function ${fn}(d) {
      return d.keys().hasOnly(${q([...fields, ...SYSTEM_FIELDS])})
        && d.get('status', 'draft') in ${q(STATUSES)}
        && (!('order' in d) || d.order is number)
        && (!('imageIds' in d) || (d.imageIds is list && d.imageIds.size() <= 60))
        && (!('goLiveAt' in d) || d.goLiveAt == null || d.goLiveAt is int)
${checks};
    }
    match /${key}/{id} {
      allow read: if isStaff();
      allow create: if canWrite() && ${first ? 'true' : "has('allTypes')"} && stamped() && statusOk() && scheduleOk() && ${fn}(request.resource.data);
      allow update: if canWrite() && ${first ? 'true' : "has('allTypes')"} && stamped() && statusOk() && scheduleOk() && ${fn}(request.resource.data);
      allow delete: if canWrite() && removable();
    }`;
}

function sectionedCheck(def, extraKeys = []) {
  const lines = [];
  for (const [sKey, s] of Object.entries(def.sections)) {
    const inner = Object.entries(s.fields).map(([k, f]) => optional(`d.${sKey}`, k, f)).join('\n          && ');
    lines.push(`(!('${sKey}' in d) || (d.${sKey} is map && d.${sKey}.keys().hasOnly(${q(Object.keys(s.fields))})\n          && ${inner}))`);
  }
  return `d.keys().hasOnly(${q([...Object.keys(def.sections), ...extraKeys])})\n        && ${lines.join('\n        && ')}`;
}

export function buildRules() {
  const pageKeys = Object.keys(pages);
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() { return request.auth != null; }
    function me() { return /databases/$(database)/documents/users/$(request.auth.uid); }
    function fresh() { return signedIn() && request.time.toMillis() < (request.auth.token.get('auth_time', 0) + ${SESSION.maxHours * 3600}) * 1000; }
    function notSignedOut() { return !exists(me()) || request.auth.token.get('auth_time', 0) * 1000 >= get(me()).data.get('signedOutAt', 0) - 1000; }
    function switchedOn() { return !exists(me()) || get(me()).data.get('active', true) == true; }
    function role() { return signedIn() ? request.auth.token.get('role', '') : ''; }
    function isSuper() { return fresh() && request.auth.token.get('super', false) == true && notSignedOut(); }
    function isOwner() { return (role() == 'owner' && fresh() && notSignedOut() && switchedOn()) || isSuper(); }
    function isStaff() { return (role() in ['owner', 'editor'] && fresh() && notSignedOut() && switchedOn()) || isSuper(); }
    function plan() { return get(/databases/$(database)/documents/config/plan).data; }
    function tierRank() { return plan().get('tier', 'starter') == 'pro' ? 2 : (plan().get('tier', 'starter') == 'growth' ? 1 : 0); }
    function has(f) { return isSuper() || plan().get('features', {}).get(f, tierRank() >= ${featureTiers}.get(f, 2)) == true; }
    function paused() { return !isSuper() && plan().get('maintenance', {}).get('on', false) == true; }
    function canWrite() { return isStaff() && !paused(); }
    function canPublish() { return isOwner() || (role() == 'editor' && request.auth.token.get('publish', false) == true && has('directPublish')); }
    function stamped() { return request.resource.data.get('updatedBy', '') == request.auth.uid && request.resource.data.get('updatedAt', 0) is int && mine(request.resource.data.get('updatedByName', '')); }
    function statusOk() {
      let s = request.resource.data.get('status', 'draft');
      return canPublish() || (resource == null ? s in ['draft', 'ready']
        : (s == resource.data.get('status', 'draft') || (s in ['draft', 'ready'] && resource.data.get('status', 'draft') in ['draft', 'ready'])));
    }
    function scheduleOk() {
      return canPublish() || (resource == null ? request.resource.data.get('goLiveAt', null) == null
        : (resource.data.get('goLiveAt', null) == null ? request.resource.data.get('goLiveAt', null) == null
          : request.resource.data.diff(resource.data).affectedKeys().hasOnly(['order', 'updatedAt', 'updatedBy', 'updatedByName'])));
    }
    function removable() {
      return canPublish() || (resource.data.get('status', 'draft') in ['draft', 'ready'] && resource.data.get('goLiveAt', null) == null);
    }
    function mine(name) { return !exists(me()) || get(me()).data.get('name', '') == '' || name == get(me()).data.get('name', ''); }
${typeKeys.map((k, i) => typeBlock(k, types[k], i === 0)).join('\n')}

${pageKeys.map((k) => `    function validPage_${k}(d) {
      return ${sectionedCheck(pages[k], ['_live', 'updatedAt', 'updatedBy', 'updatedByName'])};
    }`).join('\n')}
    match /pages/{key} {
      allow read: if isStaff();
      allow create, update: if canWrite() && stamped()
        && !request.resource.data.diff(resource == null ? {} : resource.data).affectedKeys().hasAny(['_live'])
        && (${pageKeys.map((k) => `(key == '${k}' && validPage_${k}(request.resource.data))`).join('\n          || ')});
    }

    function validSite(d) {
      return ${sectionedCheck(site, ['care', 'updatedAt', 'updatedBy', 'updatedByName'])}
        && (!('care' in d) || (d.care is map && d.care.keys().hasOnly(['hiddenUntil', 'never'])));
    }
    match /config/site {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && validSite(request.resource.data);
    }
    function validSettings(d) {
      return ${sectionedCheck(settingsDef, ['updatedAt', 'updatedBy', 'updatedByName'])};
    }
    match /config/settings {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && validSettings(request.resource.data);
    }

    function validProject(d) {
      return ${sectionedCheck(projectDef, ['updatedAt', 'updatedBy', 'updatedByName'])};
    }
    match /config/project {
      allow read: if isOwner();
      allow create, update: if isOwner() && !paused() && validProject(request.resource.data)
        && (isSuper() || !request.resource.data.diff(resource == null ? {} : resource.data).affectedKeys().hasAny(['maker']));
    }

    function validSeo(d) {
      return ${sectionedCheck(seoDef, ['updatedAt', 'updatedBy', 'updatedByName'])};
    }
    match /config/seo {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && validSeo(request.resource.data);
    }

    function validTracking(d) {
      return ${sectionedCheck(trackingDef, ['updatedAt', 'updatedBy', 'updatedByName'])};
    }
    match /config/tracking {
      allow read: if isOwner();
      allow create, update: if isOwner() && !paused() && has('tracking') && validTracking(request.resource.data);
    }

    function validConnections(d) {
      return ${sectionedCheck(connectionsDef, ['updatedAt', 'updatedBy', 'updatedByName'])};
    }
    match /config/connections {
      allow read: if isOwner();
      allow create, update: if isOwner() && !paused() && has('crm') && validConnections(request.resource.data);
    }

    match /secrets/{doc} { allow read, write: if false; }

    match /config/kit { allow read: if isSuper(); }

    match /config/plan {
      allow read: if isStaff();
      allow write: if isSuper();
    }

    function stampKeys() { return ['updatedAt', 'updatedBy', 'updatedByName']; }
    function onlyKeys(keys) { return request.resource.data.keys().hasOnly(keys.concat(stampKeys())); }
    function listMax(f, n) { return !(f in request.resource.data) || (request.resource.data[f] is list && request.resource.data[f].size() <= n); }
    function mapMax(f, n) { return !(f in request.resource.data) || (request.resource.data[f] is map && request.resource.data[f].size() <= n); }

    match /config/theme {
      allow read: if isStaff();
      allow create, update: if canWrite() && has('design') && stamped() && onlyKeys(['vars', 'fonts', 'presets'])
        && mapMax('vars', 40) && mapMax('fonts', 2) && listMax('presets', 12);
    }
    match /config/seasons {
      allow read: if isStaff();
      allow create, update: if canWrite() && has('seasons') && stamped() && onlyKeys(['list']) && mapMax('list', 12);
    }
    match /config/popups {
      allow read: if isStaff();
      allow create, update: if canWrite() && has('popups') && stamped() && onlyKeys(['items', 'types']) && listMax('items', 20) && listMax('types', 10);
    }
    match /config/forms {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && has('forms') && stamped() && onlyKeys(['forms', 'applications']) && mapMax('forms', 4) && listMax('applications', 10);
    }
    match /config/formsLive { allow read: if isStaff(); }
    match /config/schema {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && has('advanced') && stamped() && onlyKeys(['auto', 'businessType', 'priceRange', 'custom']) && mapMax('auto', 10) && listMax('custom', 12);
    }
    match /config/meta {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && has('advanced') && stamped() && onlyKeys(['pages']) && mapMax('pages', 40);
    }
    match /config/finder {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && has('advanced') && stamped() && onlyKeys(['changes']) && listMax('changes', 200);
    }
    match /config/cro {
      allow read: if isStaff() && has('insights');
      allow create, update: if isOwner() && !paused() && has('insights') && stamped() && onlyKeys(['funnels', 'changes', 'aov', 'spend'])
        && listMax('funnels', 4) && listMax('changes', 100) && mapMax('spend', 36);
    }

    match /config/personas {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && has('personas') && stamped() && onlyKeys(['items']) && listMax('items', 8);
    }

    match /config/reviews {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && has('reviews') && stamped() && onlyKeys(['items']) && listMax('items', 60);
    }

    match /config/links {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && has('links') && stamped() && onlyKeys(['items']) && listMax('items', 40);
    }

    match /config/surveys {
      allow read: if isStaff();
      allow create, update: if isOwner() && !paused() && has('questions') && stamped() && onlyKeys(['items']) && listMax('items', 8);
    }
    match /answers/{id} {
      allow read: if isStaff() && has('questions');
      allow delete: if isOwner() && has('questions');
    }
    match /config/experiments {
      allow read: if isStaff() && has('abtests');
      allow create, update: if isOwner() && !paused() && has('abtests') && stamped() && onlyKeys(['tests']) && listMax('tests', 30);
    }

    match /versions/{id} {
      allow read: if isStaff();
      allow create: if isOwner() && !paused()
        && request.resource.data.keys().hasOnly(['label', 'kind', 'at', 'by', 'byName', 'data'])
        && request.resource.data.by == request.auth.uid && request.resource.data.data is map;
      allow delete: if isOwner() && !paused() && id != 'starting-point';
    }

    match /media/{id} {
      allow read: if isStaff();
      allow create, update: if canWrite() && has('media')
        && request.resource.data.keys().hasOnly(['publicId', 'w', 'h', 'bytes', 'format', 'alt', 'focus', 'src', 'createdAt', 'by', 'updatedAt', 'updatedBy', 'updatedByName'])
        && request.resource.data.get('alt', '') is string && request.resource.data.get('alt', '').size() <= 200;
    }

    match /inbox/{id} {
      allow read: if isStaff() && has('inbox');
      allow update: if canWrite() && has('inbox')
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'handledBy', 'handledAt', 'stage', 'notes', 'sale', 'saleAt'])
        && request.resource.data.status in ['new', 'replied', 'done']
        && request.resource.data.get('stage', 'new') in ${q(STAGES.map((s) => s.value))}
        && request.resource.data.get('notes', '') is string && request.resource.data.get('notes', '').size() <= 2000
        && (request.resource.data.get('sale', null) == null || (request.resource.data.sale is number && request.resource.data.sale >= 0 && request.resource.data.sale <= 1000000000000))
        && (request.resource.data.get('saleAt', null) == null || request.resource.data.saleAt is number)
        && (!request.resource.data.diff(resource.data).affectedKeys().hasAny(['handledBy']) || mine(request.resource.data.handledBy));
      allow delete: if isOwner() && has('inbox');
    }

    match /publishes/{id} { allow read: if isStaff(); }
    match /insights/{day} { allow read: if isStaff() && has('insights'); }

    match /activity/{id} {
      allow read: if isOwner() && has('history');
      allow create: if isStaff() && has('activity')
        && request.resource.data.by == request.auth.uid && mine(request.resource.data.get('byName', ''))
        && request.resource.data.keys().hasOnly(['type', 'col', 'id', 'title', 'before', 'reason', 'by', 'byName', 'at'])
        && request.resource.data.get('col', ${q([typeKeys[0]])}[0]) in ${q(typeKeys)}
        && request.resource.data.get('id', 'x').matches('^[A-Za-z0-9_-]{1,64}$')
        && request.resource.data.get('title', '') is string && request.resource.data.get('title', '').size() <= 200
        && request.resource.data.get('reason', '') is string && request.resource.data.get('reason', '').size() <= 300
        && request.resource.data.at is int
        && request.resource.data.at > request.time.toMillis() - 86400000 && request.resource.data.at < request.time.toMillis() + 86400000
        && request.resource.data.type in ['entry.update', 'entry.delete', 'entry.restore', 'entry.undelete', 'publish', 'config.restore'];
    }

    match /users/{uid} {
      allow read: if isOwner() || (fresh() && request.auth.uid == uid);
      allow update: if fresh() && notSignedOut() && request.auth.uid == uid
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['lastSignIn', 'invited'])
        && request.resource.data.invited == false && request.resource.data.lastSignIn is int;
    }
  }
}
`;
}

export async function deploy(source) {
  const { loadEnv } = await import('./_env.js');
  const { googleToken } = await import('../server/google.js');
  const env = await loadEnv();
  const kit = (await import('../shared/site.config.js')).default;
  const projectId = env.FIREBASE_PROJECT_ID || kit.firebase.projectId;
  const token = await googleToken(env);
  const api = `https://firebaserules.googleapis.com/v1/projects/${projectId}`;
  const call = async (url, method, body) => {
    const r = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${url}: ${d.error?.message || r.status}`);
    return d;
  };
  const rs = await call(`${api}/rulesets`, 'POST', { source: { files: [{ name: 'firestore.rules', content: source }] } });
  const release = `projects/${projectId}/releases/cloud.firestore`;
  try {
    await call(`https://firebaserules.googleapis.com/v1/${release}`, 'PATCH', { release: { name: release, rulesetName: rs.name } });
  } catch {
    await call(`${api}/releases`, 'POST', { name: release, rulesetName: rs.name });
  }
  console.log(`Rules published to ${projectId}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const source = buildRules();
  await writeFile(new URL('../firestore.rules', import.meta.url), source);
  console.log('Wrote firestore.rules');
  if (process.argv.includes('--deploy')) await deploy(source);
}
