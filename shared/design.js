import { safeColor, safeId, clip, pick } from './safe.js';

export const SYSTEM_FONTS = {
  system: { label: 'Phone default', stack: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
  serif: { label: 'Classic serif', stack: "Georgia, 'Times New Roman', serif" },
  rounded: { label: 'Rounded', stack: "ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, sans-serif" },
  narrow: { label: 'Narrow', stack: "'Arial Narrow', 'Roboto Condensed', system-ui, sans-serif" },
  mono: { label: 'Typewriter', stack: "ui-monospace, 'SF Mono', Consolas, monospace" },
};
const google = (label, family, fallback = 'sans-serif', weights = '400;500;600;700') => ({ label, stack: `'${family}', ${fallback}`, google: `${family.replace(/ /g, '+')}:wght@${weights}` });
export const FONTS = {
  ...SYSTEM_FONTS,
  inter: google('Inter', 'Inter'),
  dmsans: google('DM Sans', 'DM Sans'),
  manrope: google('Manrope', 'Manrope'),
  jakarta: google('Plus Jakarta Sans', 'Plus Jakarta Sans'),
  worksans: google('Work Sans', 'Work Sans'),
  space: google('Space Grotesk', 'Space Grotesk'),
  poppins: google('Poppins', 'Poppins'),
  nunito: google('Nunito', 'Nunito'),
  playfair: google('Playfair Display', 'Playfair Display', 'serif'),
  fraunces: google('Fraunces', 'Fraunces', 'serif'),
  lora: google('Lora', 'Lora', 'serif'),
  baskerville: google('Libre Baskerville', 'Libre Baskerville', 'serif', '400;700'),
};

export const fontsHref = (ids) => {
  const fams = [...new Set(ids)].map((id) => FONTS[id]?.google).filter(Boolean);
  return fams.length ? `https://fonts.googleapis.com/css2?${fams.map((f) => `family=${f}`).join('&')}&display=swap` : '';
};

const VAR_RE = /^[a-z][a-z0-9-]{0,40}$/i;

export function parseColorVars(css) {
  const out = {};
  const blocks = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '').match(/:root\s*\{[^}]*\}/g) || [];
  for (const block of blocks) {
    for (const m of block.matchAll(/--([a-z0-9-]+)\s*:\s*([^;}]+)/gi)) {
      const value = safeColor(m[2].trim());
      if (value && VAR_RE.test(m[1])) out[m[1]] = value;
    }
  }
  return out;
}

export function parseFontVars(css) {
  const out = {};
  const clean = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of clean.matchAll(/--font-(body|heading)\s*:\s*([^;}]+)/gi)) out[m[1].toLowerCase()] = m[2].trim().slice(0, 200);
  const body = /(?:^|\})\s*(?:html|body)[^{}]*\{[^}]*?font(?:-family)?\s*:\s*([^;}]+)/i.exec(clean);
  if (!out.body && body) out.body = body[1].replace(/^[\s\S]*?\d+(?:\.\d+)?(?:px|rem|em|pt|%)(?:\/[\d.]+)?\s+/, '').trim().slice(0, 200);
  return out;
}

const ROLE = [
  [/^(bg|background|paper|page)$/, 'bg', 'Page background'],
  [/^(ink|text|fg|foreground)$/, 'ink', 'Text'],
  [/^(accent|primary|brand|main)$/, 'accent', 'Main colour (buttons and links)'],
  [/^(accent-ink|on-accent|accent-text|button-ink|primary-ink)$/, 'accentInk', 'Text on buttons'],
  [/^(surface|card|panel)$/, 'surface', 'Cards'],
  [/^(muted|subtle|ink-muted|text-muted)$/, 'muted', 'Quiet text'],
  [/^(line|border)$/, 'line', 'Borders'],
];

export function varRole(name) { return ROLE.find(([re]) => re.test(name))?.[1] || ''; }
export function varLabel(name, labels = {}) {
  if (labels[name]) return labels[name];
  const role = ROLE.find(([re]) => re.test(name));
  if (role) return role[2];
  const s = name.replace(/-/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function cleanTheme(doc = {}) {
  const vars = {};
  for (const [k, v] of Object.entries(doc.vars && typeof doc.vars === 'object' ? doc.vars : {}).slice(0, 40)) {
    const value = safeColor(v);
    if (VAR_RE.test(k) && value) vars[k] = value;
  }
  const fonts = {};
  for (const slot of ['body', 'heading']) if (FONTS[doc.fonts?.[slot]]) fonts[slot] = doc.fonts[slot];
  return { vars, fonts };
}

export function cleanPresets(list) {
  return (Array.isArray(list) ? list : []).slice(0, 12).map((p, i) => ({ id: safeId(p?.id) || `preset${i + 1}`, name: clip(p?.name, 40) || `Saved look ${i + 1}`, ...cleanTheme(p || {}) }));
}

export const themeIsEmpty = (t) => !Object.keys(t?.vars || {}).length && !Object.keys(t?.fonts || {}).length;

export function themeCss(theme) {
  const t = cleanTheme(theme);
  const rules = [];
  const vars = Object.entries(t.vars).map(([k, v]) => `--${k}:${v}`);
  for (const [slot, id] of Object.entries(t.fonts)) vars.push(`--font-${slot}:${FONTS[id].stack}`);
  if (vars.length) rules.push(`:root:root{${vars.join(';')}}`);
  if (t.fonts.body) rules.push(`html body{font-family:${FONTS[t.fonts.body].stack}}`);
  if (t.fonts.heading) rules.push(`html body :is(h1,h2,h3,h4){font-family:${FONTS[t.fonts.heading].stack}}`);
  return rules.join('\n');
}

export function themeFontsHref(theme) {
  return fontsHref(Object.values(cleanTheme(theme).fonts));
}

const channel = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export function rgbOf(color) {
  const c = safeColor(color);
  if (!c) return null;
  if (c.startsWith('#')) {
    const h = c.slice(1);
    const full = h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6);
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  }
  if (c.startsWith('rgb')) return (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  return null;
}
export function contrast(a, b) {
  const x = rgbOf(a), y = rgbOf(b);
  if (!x || !y) return null;
  const lum = (r) => 0.2126 * channel(r[0]) + 0.7152 * channel(r[1]) + 0.0722 * channel(r[2]);
  const [hi, lo] = [lum(x), lum(y)].sort((m, n) => n - m);
  return (hi + 0.05) / (lo + 0.05);
}

const PAIRS = [['ink', 'bg', 'Text on the page background'], ['ink', 'surface', 'Text on cards'], ['muted', 'bg', 'Quiet text on the page background'], ['accentInk', 'accent', 'Text on buttons'], ['accent', 'bg', 'Links on the page background']];

export function contrastProblems(siteVars = {}, theme = {}) {
  const t = cleanTheme(theme);
  const merged = { ...siteVars, ...t.vars };
  const byRole = {};
  const changed = new Set();
  for (const [name, value] of Object.entries(merged)) {
    const role = varRole(name);
    if (role && !byRole[role]) { byRole[role] = value; if (t.vars[name]) changed.add(role); }
  }
  const out = [];
  for (const [a, b, label] of PAIRS) {
    if (!changed.has(a) && !changed.has(b)) continue;
    const ratio = contrast(byRole[a], byRole[b]);
    const need = a === 'accent' ? 3 : 4.5;
    if (ratio !== null && ratio < need) out.push({ label, ratio: Math.round(ratio * 10) / 10, severe: ratio < 2.5, message: `${label} is hard to read (contrast ${Math.round(ratio * 10) / 10}, aim for ${need}).` });
  }
  return out;
}

export const EFFECTS = [
  { value: 'none', label: 'No animation' },
  { value: 'snow', label: 'Falling snow' },
  { value: 'confetti', label: 'Confetti' },
  { value: 'hearts', label: 'Floating hearts' },
  { value: 'leaves', label: 'Falling leaves' },
  { value: 'stars', label: 'Twinkling stars' },
];

export const SEASONS = {
  christmas: { label: 'Christmas', accent: '#b3261e', accentInk: '#ffffff', ribbon: '#14532d', ribbonInk: '#ffffff', effect: 'snow', from: '12-01', to: '12-26', message: 'Merry Christmas from all of us.' },
  newyear: { label: 'New Year', accent: '#8a6d1d', accentInk: '#ffffff', ribbon: '#111827', ribbonInk: '#fde68a', effect: 'confetti', from: '12-29', to: '01-07', message: 'Happy New Year.' },
  valentine: { label: "Valentine's", accent: '#be185d', accentInk: '#ffffff', ribbon: '#9d174d', ribbonInk: '#ffffff', effect: 'hearts', from: '02-07', to: '02-14', message: "Valentine's orders are open." },
  easter: { label: 'Easter', accent: '#6d28d9', accentInk: '#ffffff', ribbon: '#ede9fe', ribbonInk: '#4c1d95', effect: 'none', from: '', to: '', message: 'Happy Easter.' },
  ramadan: { label: 'Ramadan', accent: '#0f766e', accentInk: '#ffffff', ribbon: '#134e4a', ribbonInk: '#fcd34d', effect: 'stars', from: '', to: '', message: 'Ramadan Kareem.' },
  eid: { label: 'Eid', accent: '#166534', accentInk: '#ffffff', ribbon: '#14532d', ribbonInk: '#fde68a', effect: 'stars', from: '', to: '', message: 'Eid Mubarak.' },
  national: { label: 'Independence or national day', accent: '#166534', accentInk: '#ffffff', ribbon: '#166534', ribbonInk: '#ffffff', effect: 'confetti', from: '', to: '', message: 'Happy Independence Day.' },
  blackfriday: { label: 'Black Friday', accent: '#111111', accentInk: '#facc15', ribbon: '#111111', ribbonInk: '#facc15', effect: 'none', from: '11-23', to: '11-30', message: 'Black Friday prices are live.' },
  backtoschool: { label: 'Back to school', accent: '#1d4ed8', accentInk: '#ffffff', ribbon: '#facc15', ribbonInk: '#1e3a8a', effect: 'none', from: '09-01', to: '09-15', message: 'Back to school.' },
  halloween: { label: 'Halloween', accent: '#c2410c', accentInk: '#ffffff', ribbon: '#3b0764', ribbonInk: '#fed7aa', effect: 'leaves', from: '10-24', to: '10-31', message: 'Happy Halloween.' },
};

const MD_RE = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function cleanSeason(key, raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const base = SEASONS[key];
  return {
    mode: pick(s.mode, ['off', 'dates', 'now'], 'off'),
    from: MD_RE.test(s.from || '') ? s.from : base.from,
    to: MD_RE.test(s.to || '') ? s.to : base.to,
    message: s.message === undefined ? base.message : clip(s.message, 90),
    effect: pick(s.effect, EFFECTS.map((e) => e.value), base.effect),
    colors: s.colors !== false,
  };
}

export function cleanSeasons(doc = {}) {
  const out = {};
  for (const key of Object.keys(SEASONS)) out[key] = cleanSeason(key, doc?.list?.[key] || {});
  return { list: out };
}

export function publicSeasons(doc) {
  const { list } = cleanSeasons(doc);
  return Object.entries(list).filter(([, s]) => s.mode === 'now' || (s.mode === 'dates' && s.from && s.to)).map(([key, s]) => {
    const b = SEASONS[key];
    return { key, ...s, accent: b.accent, accentInk: b.accentInk, ribbon: b.ribbon, ribbonInk: b.ribbonInk };
  });
}

export function seasonActive(list, monthDay) {
  const now = (list || []).find((s) => s.mode === 'now');
  if (now) return now;
  return (list || []).find((s) => s.mode === 'dates' && s.from && s.to && (s.from <= s.to ? monthDay >= s.from && monthDay <= s.to : monthDay >= s.from || monthDay <= s.to)) || null;
}
