export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const plainText = (v) => (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
export const safeId = (v) => {
  const s = plainText(v);
  return ID_RE.test(s) && !BAD_KEYS.has(s) ? s : '';
};
export const clip = (v, n) => plainText(v).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').trim().slice(0, n);
export const clipText = (v, n) => plainText(v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escHtml = (s) => plainText(s).replace(/[&<>"']/g, (c) => ESC[c]);
export function safeUrl(v, { relative = true } = {}) {
  const s = plainText(v).trim();
  if (!s || s.length > 500 || /[\u0000-\u001f\\]/.test(s)) return '';
  if (/^(https?:\/\/|mailto:|tel:|sms:)/i.test(s)) {
    try { new URL(s); return s; } catch { return ''; }
  }
  if (relative && /^(\/(?!\/)|#|\?)/.test(s)) return s;
  return '';
}
export const safeImageSrc = (v) => {
  const s = plainText(v);
  return /^(https:\/\/|blob:|data:image\/(png|jpe?g|webp|gif|avif|svg\+xml)[;,])/i.test(s) || /^\/(?!\/)[^\\\s"'<>]*$/.test(s) ? s : '';
};
export const safeColor = (v) => {
  const s = plainText(v).trim();
  if (s.length > 60) return '';
  return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s) || /^(rgb|hsl)a?\(\s*[\d.]+%?(deg)?(\s*[,\s/]\s*[\d.]+%?){2,3}\s*\)$/i.test(s) ? s : '';
};
export const pick = (v, list, fallback) => (list.includes(v) ? v : fallback);
export const int = (v, min, max, fallback = min) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
