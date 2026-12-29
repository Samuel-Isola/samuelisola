import { safeId, safeUrl, safeColor, safeImageSrc, clip, clipText, int, pick } from './safe.js';

export const POPUP_TYPES = {
  offer: { label: 'Offer or discount', sub: 'A deal with one button', base: { layout: 'center', eyebrow: 'This week', title: '10% off your first order', text: 'Use the code at checkout or mention it when you message us.', code: 'WELCOME10', button: { label: 'Order now', url: '#items' }, trigger: { on: 'scroll', value: 40 } } },
  signup: { label: 'Email or phone sign-up', sub: 'Collect contacts into your inbox', base: { layout: 'corner', title: 'Hear about new items first', text: 'One short message when something new arrives.', fields: ['email'], button: { label: 'Keep me posted', url: '' }, success: 'Thanks. You are on the list.', trigger: { on: 'delay', value: 30 } } },
  leadmagnet: { label: 'Free guide or download', sub: 'Trade something useful for contact details', base: { layout: 'center', title: 'Get the free size guide', text: 'One page that helps you pick the right size the first time.', fields: ['name', 'email'], button: { label: 'Send me the guide', url: '' }, success: 'Thanks. We will send it to you shortly.', trigger: { on: 'exit', value: 0 } } },
  announce: { label: 'Announcement bar', sub: 'A slim bar at the top or bottom', base: { layout: 'bar-top', title: '', text: 'We are open on public holidays.', button: { label: '', url: '' }, trigger: { on: 'load', value: 0 }, frequency: 'always' } },
  countdown: { label: 'Countdown', sub: 'Time left on a real deadline', base: { layout: 'sheet', title: 'Sale ends soon', text: 'Order before the timer runs out.', button: { label: 'Shop the sale', url: '#items' }, trigger: { on: 'delay', value: 30 } } },
  image: { label: 'Picture', sub: 'A poster with a link', base: { layout: 'center', title: '', text: '', button: { label: 'See more', url: '#items' }, trigger: { on: 'delay', value: 30 } } },
  exit: { label: 'Before they leave', sub: 'Shows when someone is about to go', base: { layout: 'center', title: 'Before you go', text: 'Questions about sizes or delivery? Send us a message and we will answer.', button: { label: 'Ask a question', url: '#contact' }, trigger: { on: 'exit', value: 0 } } },
};

export const LAYOUTS = [
  { value: 'center', label: 'Centre window' },
  { value: 'sheet', label: 'Slides up from the bottom' },
  { value: 'corner', label: 'Small corner card' },
  { value: 'bar-top', label: 'Bar at the top' },
  { value: 'bar-bottom', label: 'Bar at the bottom' },
  { value: 'full', label: 'Full screen' },
];
export const TRIGGERS = [
  { value: 'delay', label: 'After some seconds' },
  { value: 'scroll', label: 'After scrolling part of the page' },
  { value: 'exit', label: 'When they are about to leave' },
  { value: 'click', label: 'Only when they tap a button you choose' },
  { value: 'load', label: 'As soon as the page opens (bars only)' },
];
export const LOOKS = [
  { value: 'site', label: 'Match the website' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'custom', label: 'My own colours' },
];
export const FIELDS = [
  { value: 'name', label: 'Name' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
];
export const FREQUENCY = [
  { value: 'session', label: 'Once per visit' },
  { value: 'days', label: 'Once every few days' },
  { value: 'once', label: 'Once ever' },
  { value: 'always', label: 'Every page (bars only)' },
];

export const POPUP_LIMITS = { items: 20, types: 10 };
export const isBar = (layout) => layout === 'bar-top' || layout === 'bar-bottom';

const when = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

export function cleanImage(img) {
  if (!img || typeof img !== 'object') return null;
  const id = /^[\w/-]{1,300}$/.test(String(img.id || '')) ? String(img.id) : '';
  const src = safeImageSrc(img.src);
  if (!id && !src) return null;
  return { id, w: int(img.w, 0, 20000, 0), h: int(img.h, 0, 20000, 0), alt: clip(img.alt, 200), focus: img.focus && typeof img.focus === 'object' ? { x: Number(img.focus.x) || 0.5, y: Number(img.focus.y) || 0.5 } : null, ...(src ? { src } : {}) };
}

export function cleanPopup(raw = {}, i = 0) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const layout = pick(p.layout, LAYOUTS.map((x) => x.value), 'center');
  let on = pick(p.trigger?.on, TRIGGERS.map((x) => x.value), 'delay');
  if (on === 'load' && !isBar(layout)) on = 'delay';
  let value = int(p.trigger?.value, 0, 600, on === 'scroll' ? 40 : 30);
  if (on === 'delay') value = Math.max(3, value);
  if (on === 'scroll') value = Math.min(90, Math.max(10, value));
  let frequency = pick(p.frequency, FREQUENCY.map((x) => x.value), 'days');
  if (frequency === 'always' && !isBar(layout)) frequency = 'session';
  const fields = (Array.isArray(p.fields) ? p.fields : []).filter((f) => FIELDS.some((x) => x.value === f));
  if (fields.length && !fields.includes('email') && !fields.includes('phone')) fields.push('email');
  return {
    id: safeId(p.id) || `popup${i + 1}`,
    name: clip(p.name, 60) || 'Popup',
    on: p.on === true,
    type: clip(p.type, 40) || 'offer',
    layout,
    look: pick(p.look, LOOKS.map((x) => x.value), 'site'),
    colors: { bg: safeColor(p.colors?.bg), ink: safeColor(p.colors?.ink), accent: safeColor(p.colors?.accent), accentInk: safeColor(p.colors?.accentInk) },
    image: cleanImage(p.image),
    eyebrow: clip(p.eyebrow, 40),
    title: clip(p.title, 90),
    text: clipText(p.text, 300),
    code: clip(p.code, 30),
    countdown: when(p.countdown),
    button: { label: clip(p.button?.label, 40), url: safeUrl(p.button?.url) },
    fields,
    consent: clip(p.consent, 160),
    success: clip(p.success, 160),
    trigger: { on, value },
    selector: clip(p.selector, 60).replace(/[^A-Za-z0-9_-]/g, ''),
    pages: (Array.isArray(p.pages) ? p.pages : []).map((x) => clip(x, 40).replace(/[^A-Za-z0-9_-]/g, '')).filter(Boolean).slice(0, 30),
    device: pick(p.device, ['all', 'phone', 'computer'], 'all'),
    audience: pick(p.audience, ['all', 'new', 'returning'], 'all'),
    from: when(p.from),
    to: when(p.to),
    frequency,
    days: int(p.days, 1, 90, 7),
  };
}

export function cleanPopups(doc = {}) {
  const items = (Array.isArray(doc?.items) ? doc.items : []).slice(0, POPUP_LIMITS.items).map(cleanPopup);
  return { items };
}

export function popupProblems(items = []) {
  const out = [];
  for (const raw of Array.isArray(items) ? items : []) {
    if (!raw?.on) continue;
    const p = cleanPopup(raw);
    if (!p.title && !p.text && !p.image) out.push(`Popup "${p.name}" is on but empty. Add a headline, text or picture.`);
    if (p.button.label && !p.button.url && !p.fields.length) out.push(`Popup "${p.name}": the button has no link.`);
    if (raw.button?.url && !p.button.url) out.push(`Popup "${p.name}": the button link must start with https://, /, #, tel: or mailto:.`);
    if (p.trigger.on === 'click' && !p.selector) out.push(`Popup "${p.name}": add the button name it should open from.`);
    if (p.type === 'countdown' && !p.countdown) out.push(`Popup "${p.name}": pick the date the countdown ends.`);
  }
  return out;
}
