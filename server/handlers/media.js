import { handler, readJson, json, fail, staff, loadPlan, serverDb, canPublish, kit, sha1Hex } from '../core.js';
import { typeKeys, pages } from '../../shared/schema.js';

const cloud = (env) => ({
  name: env.CLOUDINARY_CLOUD_NAME || kit.cloudinary.cloudName,
  key: env.CLOUDINARY_API_KEY,
  secret: env.CLOUDINARY_API_SECRET,
  folder: env.CLOUDINARY_FOLDER || kit.cloudinary.folder || 'site',
});

async function sign(params, secret) {
  const base = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
  return sha1Hex(base + secret);
}

const SITE_DOCS = ['site', 'settings', 'project', 'seo', 'theme', 'seasons', 'popups'];

async function mustBeUnused(db, user, id) {
  const quoted = JSON.stringify(id);
  const uses = (v) => {
    const text = JSON.stringify(v ?? null);
    return text.includes(quoted) || text.includes(`/${id}"`) || text.includes(`/${id}.`);
  };
  for (const t of typeKeys) {
    const live = await db.query(t, { where: [['status', '==', 'live']] });
    if (live.some(uses)) fail(409, 'A live entry uses this photo. Hide that entry or swap the photo first.');
    const booked = await db.query(t, { where: [['goLiveAt', '>', 0]], limit: 200 });
    if (booked.some(uses)) fail(409, 'A scheduled entry uses this photo. Swap the photo or cancel the date first.');
  }
  if (user.isOwner) return;
  const docs = await Promise.all([...SITE_DOCS.map((n) => db.get(`config/${n}`)), ...Object.keys(pages).map((k) => db.get(`pages/${k}`))]);
  if (docs.some(uses)) fail(409, 'This photo is used on the website. Ask the owner to remove it there first.');
}

let usageCache = { at: 0, data: null };

export default handler(async (request, env) => {
  const user = await staff(request, env);
  const { action, folder, publicId } = await readJson(request);
  const c = cloud(env);
  if (!c.key || !c.secret || !c.name) fail(500, 'Photo uploads are not set up yet. Ask your site maker.');

  if (action === 'sign') {
    const plan = await loadPlan(env);
    if (plan.maintenance.on && !user.super) fail(423, plan.maintenance.message || 'Updates are paused for maintenance.');
    const f = String(folder || c.folder);
    const nested = f.startsWith(`${c.folder}/`) && /^[\w-]+(\/[\w-]+)*$/.test(f.slice(c.folder.length + 1));
    if (f !== c.folder && !nested) fail(400, 'That folder is not allowed.');
    const params = { allowed_formats: 'jpg,jpeg,png,webp,gif,avif,heic', folder: f, timestamp: Math.floor(Date.now() / 1000) };
    return json({ cloudName: c.name, apiKey: c.key, params, signature: await sign(params, c.secret) });
  }

  if (action === 'delete') {
    const id = String(publicId || '');
    if (!id.startsWith(`${c.folder}/`) || !/^[\w.-]+(\/[\w.-]+)*$/.test(id) || id.split('/').some((s) => s === '..' || s === '.')) fail(400, 'That photo is not part of this site.');
    const plan = await loadPlan(env);
    if (!canPublish(user, plan)) fail(403, 'Deleting a photo is permanent, so only someone who can publish can do it.');
    if (plan.maintenance.on && !user.super) fail(423, plan.maintenance.message || 'Updates are paused for maintenance.');
    const db = serverDb(env);
    await mustBeUnused(db, user, id);
    const params = { public_id: id, timestamp: Math.floor(Date.now() / 1000) };
    const form = new URLSearchParams({ ...params, api_key: c.key, signature: await sign(params, c.secret) });
    const r = await fetch(`https://api.cloudinary.com/v1_1/${c.name}/image/destroy`, { method: 'POST', body: form });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || (d.result !== 'ok' && d.result !== 'not found')) fail(502, 'The photo could not be deleted right now. Try again.');
    await db.remove(`media/${id.replace(/\//g, '__')}`).catch(() => {});
    return json({ ok: true });
  }

  if (action === 'usage') {
    if (usageCache.data && Date.now() - usageCache.at < 10 * 60000) return json(usageCache.data);
    const r = await fetch(`https://api.cloudinary.com/v1_1/${c.name}/usage`, { headers: { Authorization: `Basic ${btoa(`${c.key}:${c.secret}`)}` } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) fail(502, 'Photo usage is not available right now.');
    const data = {
      credits: Math.round((d.credits?.usage || 0) * 10) / 10,
      limit: d.credits?.limit || kit.cloudinary.freeCredits || 25,
      storageMb: Math.round((d.storage?.usage || 0) / 1048576),
      bandwidthMb: Math.round((d.bandwidth?.usage || 0) / 1048576),
      transformations: d.transformations?.usage || 0,
    };
    usageCache = { at: Date.now(), data };
    return json(data);
  }

  return fail(400, 'Unknown action.');
});
