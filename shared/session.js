export const SESSION = {
  idleMinutes: 20,
  hiddenMinutes: 10,
  warnSeconds: 60,
  maxHours: 12,
};

export const IDLE_CHOICES = [5, 10, 15, 20, 30, 45, 60];

export function sessionLimits(settings = {}) {
  const idle = Number(settings.idleMinutes);
  const idleMinutes = IDLE_CHOICES.includes(idle) ? idle : SESSION.idleMinutes;
  return {
    idleMs: idleMinutes * 60000,
    hiddenMs: Math.min(SESSION.hiddenMinutes, idleMinutes) * 60000,
    warnMs: SESSION.warnSeconds * 1000,
    maxMs: SESSION.maxHours * 3600000 - 300000,
    idleMinutes,
    hiddenMinutes: Math.min(SESSION.hiddenMinutes, idleMinutes),
  };
}

export function expiry({ now, lastActive, hiddenAt, signedInAt }, limits) {
  if (signedInAt && now - signedInAt >= limits.maxMs) return 'max';
  if (hiddenAt && now - hiddenAt >= limits.hiddenMs && now - lastActive >= limits.hiddenMs) return 'away';
  if (lastActive && now - lastActive >= limits.idleMs) return 'idle';
  return '';
}
