import { escHtml, safeId, clip } from './safe.js';

export const FINDER_ATTRS = ['alt', 'placeholder', 'title', 'aria-label'];
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
export const SKIP = new Set(['script', 'style', 'textarea', 'title', 'template', 'noscript', 'svg', 'math', 'iframe']);
const MANAGED = /\sdata-(bind|items|faq|contact-main|contact-all|announce|kit-status|popup-body)\b/i;
const TAG = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\/([a-zA-Z][\w:-]*)[^>]*>|<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', copy: '©', reg: '®', trade: '™', middot: '·', bull: '•', times: '×' };

export const decodeEntities = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
});

export const normalText = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const worth = (s) => s.length > 1 && /[\p{L}\p{N}]/u.test(s);
export const segmentKey = (s) => `${s.kind}|${s.tag}|${s.attr || ''}|${s.text}`;

export function scanHtml(html) {
  const out = [];
  const seen = new Map();
  const stack = [];
  let inBody = !/<body[\s>]/i.test(html);
  let last = 0;
  const skipping = () => stack.some((f) => SKIP.has(f.tag));
  const managed = () => stack.some((f) => f.managed);
  const push = (seg) => {
    const key = segmentKey(seg);
    const nth = seen.get(key) || 0;
    seen.set(key, nth + 1);
    if (!seg.managed && worth(seg.text)) out.push({ ...seg, nth });
  };
  const text = (from, to) => {
    if (!inBody || to <= from || skipping()) return;
    const raw = html.slice(from, to);
    const value = normalText(decodeEntities(raw));
    if (!value) return;
    const lead = raw.length - raw.trimStart().length;
    const trail = raw.length - raw.trimEnd().length;
    push({ kind: 'text', tag: stack.at(-1)?.tag || 'body', text: value, start: from + lead, end: to - trail, managed: managed() });
  };
  TAG.lastIndex = 0;
  let m;
  while ((m = TAG.exec(html))) {
    text(last, m.index);
    last = TAG.lastIndex;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      const i = stack.map((f) => f.tag).lastIndexOf(tag);
      if (i >= 0) stack.length = i;
      if (tag === 'body') inBody = false;
      continue;
    }
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    const attrs = m[3] || '';
    if (tag === 'body') inBody = true;
    if (tag === 'li' && stack.at(-1)?.tag === 'li') stack.pop();
    if (tag === 'p' && stack.at(-1)?.tag === 'p') stack.pop();
    const isManaged = MANAGED.test(attrs);
    if (inBody && !skipping() && !SKIP.has(tag)) {
      const offset = m.index + 1 + m[2].length;
      for (const a of attrs.matchAll(/\s([a-zA-Z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const name = a[1].toLowerCase();
        if (!FINDER_ATTRS.includes(name)) continue;
        const raw = a[2] ?? a[3] ?? '';
        const start = offset + a.index + a[0].length - 1 - raw.length;
        push({ kind: 'attr', tag, attr: name, text: normalText(decodeEntities(raw)), start, end: start + raw.length, managed: managed() || isManaged });
      }
    }
    if (VOID.has(tag) || /\/\s*$/.test(attrs)) continue;
    stack.push({ tag, managed: isManaged });
    if (RAW.has(tag)) {
      const close = new RegExp(`</${tag}\\s*>`, 'ig');
      close.lastIndex = TAG.lastIndex;
      const end = close.exec(html);
      TAG.lastIndex = end ? end.index : html.length;
      last = TAG.lastIndex;
    }
  }
  text(last, html.length);
  return out;
}

export function cleanChanges(list) {
  return (Array.isArray(list) ? list : []).slice(0, 200).map((c, i) => ({
    id: safeId(c?.id) || `c${i + 1}`,
    page: String(c?.page || '').replace(/[^A-Za-z0-9_./-]/g, '').replace(/\.\./g, '').slice(0, 120),
    kind: c?.kind === 'attr' ? 'attr' : 'text',
    tag: String(c?.tag || '').toLowerCase().replace(/[^a-z0-9:-]/g, '').slice(0, 20),
    attr: c?.kind === 'attr' && FINDER_ATTRS.includes(c?.attr) ? c.attr : '',
    text: normalText(String(c?.text || '')).slice(0, 2000),
    nth: Math.max(0, Math.round(Number(c?.nth) || 0)),
    value: clip(c?.value, 2000),
  })).filter((c) => c.page && c.tag && c.text && c.value);
}

export function applyChanges(html, changes) {
  if (!changes.length) return { html, applied: [], missing: [] };
  const segments = scanHtml(html);
  const found = [];
  const missing = [];
  for (const c of changes) {
    const hit = segments.find((s) => segmentKey(s) === segmentKey(c) && s.nth === c.nth);
    hit ? found.push([hit, c]) : missing.push(c.id);
  }
  let out = html;
  for (const [s, c] of found.sort((a, b) => b[0].start - a[0].start)) out = out.slice(0, s.start) + escHtml(c.value) + out.slice(s.end);
  return { html: out, applied: found.map(([, c]) => c.id), missing };
}
