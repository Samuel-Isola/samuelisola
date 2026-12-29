import { handler, readJson, json, fail, staff, loadPlan, serverDb } from '../core.js';
import { authAdmin, ensureUser, setClaims, loginLink } from '../auth-admin.js';
import { safeId } from '../../shared/safe.js';

const isProtected = (doc, user) => !user.super && (doc.role === 'super' || doc.hidden === true);
const endSessions = (env, uid) => authAdmin(env, 'accounts:update', { localId: uid, validSince: String(Math.floor(Date.now() / 1000)) });

export default handler(async (request, env) => {
  const user = await staff(request, env);
  const body = await readJson(request);
  const db = serverDb(env);
  if (body.uid !== undefined && !safeId(body.uid)) fail(404, 'That person is not on the team.');

  if (body.action === 'signoutAll') {
    const uid = body.uid || user.uid;
    if (uid !== user.uid) {
      if (!user.isOwner) fail(403, 'Only the owner can sign other people out.');
      const other = await db.get(`users/${uid}`);
      if (!other || isProtected(other, user)) fail(404, 'That person is not on the team.');
    }
    await endSessions(env, uid);
    await db.update(`users/${uid}`, { signedOutAt: Date.now() });
    return json({ ok: true });
  }

  if (!user.isOwner) fail(403, 'Only the owner can manage the team.');
  const plan = await loadPlan(env, { fresh: true });
  if (plan.maintenance.on && !user.super) fail(423, plan.maintenance.message || 'Updates are paused for maintenance.');

  if (body.action === 'invite') {
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Add their name and a full email address.');
    const active = (await db.query('users', { where: [['active', '==', true]] })).filter((u) => !u.hidden).length;
    if (active >= plan.limits.logins) fail(403, `All ${plan.limits.logins} logins on your plan are in use. Remove someone first, or ask about a bigger plan.`);

    const found = await authAdmin(env, 'accounts:lookup', { email: [email] });
    const account = found.users?.[0];
    const existing = account && await db.get(`users/${account.localId}`);
    if (account && /"super"\s*:\s*true|"role"\s*:\s*"(owner|super)"/.test(account.customAttributes || '')) fail(400, 'That email is already on the team.');
    if (existing && (existing.active || isProtected(existing, user))) fail(400, 'That email is already on the team.');
    const uid = await ensureUser(env, email, name, { reset: true });
    await setClaims(env, uid, { role: 'editor', publish: false });
    await db.set(`users/${uid}`, { name, email, role: 'editor', publish: false, active: true, invited: true, createdAt: Date.now(), invitedBy: user.uid, ...(account ? { signedOutAt: Date.now() } : {}) });
    return json({ uid, link: await loginLink(env, email) });
  }

  const target = body.uid ? await db.get(`users/${body.uid}`) : null;
  if (!target || isProtected(target, user)) fail(404, 'That person is not on the team.');
  if (target.role === 'owner' && !user.super) fail(403, "The owner's login can't be changed here.");

  if (body.action === 'resend') {
    return json({ link: await loginLink(env, target.email) });
  }

  if (body.action === 'setPublish') {
    const on = body.on === true;
    if (on && !plan.features.directPublish) fail(403, 'Your plan does not include this.');
    await setClaims(env, body.uid, { role: 'editor', publish: on });
    if (!on) await endSessions(env, body.uid);
    await db.update(`users/${body.uid}`, { publish: on, ...(on ? {} : { signedOutAt: Date.now() }) });
    return json({ ok: true });
  }

  if (body.action === 'remove') {
    if (body.uid === user.uid) fail(400, "You can't remove yourself.");
    await authAdmin(env, 'accounts:update', { localId: body.uid, disableUser: true, validSince: String(Math.floor(Date.now() / 1000)) });
    await db.update(`users/${body.uid}`, { active: false, publish: false, signedOutAt: Date.now(), removedAt: Date.now(), removedBy: user.uid });
    return json({ ok: true });
  }

  return fail(400, 'Unknown action.');
});
