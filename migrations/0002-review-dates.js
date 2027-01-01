export default {
  describe: 'Date the reviews already received, so the newest always show on the Reviews page',
  async run({ db, log }) {
    const rows = await db.query('inbox', { where: [['type', '==', 'review']] });
    const old = rows.filter((m) => !m.reviewAt);
    for (const m of old) await db.update(`inbox/${m.id}`, { reviewAt: Number(m.createdAt) || Date.now() }, { mustExist: true });
    log(old.length ? `Dated ${old.length} review${old.length === 1 ? '' : 's'}.` : 'No reviews needed a date.');
  },
};
