import { safeId, safeUrl, clip, clipText, int, pick } from './safe.js';

export const BUILTIN_FORMS = { enquiry: 'Enquiry form', order: 'Order form', bulk: 'Bulk order form' };

export const QUESTION_KINDS = [
  { value: 'short', label: 'Short answer' },
  { value: 'long', label: 'Paragraph' },
  { value: 'email', label: 'Email address' },
  { value: 'phone', label: 'Phone number' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'choice', label: 'Pick one' },
  { value: 'multi', label: 'Pick several' },
  { value: 'yesno', label: 'Yes or no' },
  { value: 'consent', label: 'Agreement tick box' },
  { value: 'signature', label: 'Typed signature' },
];
const KINDS = QUESTION_KINDS.map((k) => k.value);

export const STAGES = [
  { value: 'new', label: 'New' },
  { value: 'reviewing', label: 'Reviewing' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'declined', label: 'Declined' },
];
export const QUALIFIED_STAGES = ['shortlisted', 'accepted'];

export const FORM_LIMITS = { apps: 10, sections: 6, questions: 40, options: 30 };

const when = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

export function cleanGate(raw) {
  const g = raw && typeof raw === 'object' ? raw : {};
  return {
    open: g.open !== false,
    closedMessage: clip(g.closedMessage, 200),
    success: clip(g.success, 200),
    redirect: safeUrl(g.redirect),
    opens: when(g.opens),
    closes: when(g.closes),
    limit: int(g.limit, 0, 100000, 0),
  };
}

export function gateState(gate, now = Date.now(), count = 0) {
  if (!gate) return 'open';
  if (gate.open === false) return 'closed';
  if (gate.opens && now < gate.opens) return 'soon';
  if (gate.closes && now > gate.closes) return 'closed';
  if (gate.limit && count >= gate.limit) return 'full';
  return 'open';
}

export function closedText(gate, state) {
  if (gate?.closedMessage) return gate.closedMessage;
  if (state === 'soon') return 'This form is not open yet.';
  if (state === 'full') return 'All places are taken.';
  return 'This form is closed for now.';
}

export const splitOptions = (s) => (Array.isArray(s) ? s : String(s || '').split('\n'))
  .map((x) => clip(x, 80)).filter(Boolean).slice(0, FORM_LIMITS.options);

export function cleanQuestion(raw, i = 0) {
  const q = raw && typeof raw === 'object' ? raw : {};
  const kind = pick(q.kind, KINDS, 'short');
  const out = {
    id: safeId(q.id) || `q${i + 1}`,
    label: clip(q.label, 120),
    kind,
    required: q.required === true,
    help: clip(q.help, 160),
  };
  if (kind === 'choice' || kind === 'multi') out.options = splitOptions(q.options);
  if (kind === 'consent') out.text = clipText(q.text, 600);
  return out;
}

export function cleanApplication(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  let n = 0;
  const sections = (Array.isArray(a.sections) ? a.sections : []).slice(0, FORM_LIMITS.sections).map((s) => ({
    title: clip(s?.title, 80),
    questions: (Array.isArray(s?.questions) ? s.questions : []).slice(0, FORM_LIMITS.questions).map((q) => {
      const c = cleanQuestion(q, n++);
      while (seen.has(c.id)) c.id = `q${++n}`;
      seen.add(c.id);
      return c;
    }).filter((q) => q.label),
  })).filter((s) => s.questions.length);
  return {
    id: safeId(a.id),
    title: clip(a.title, 80),
    intro: clipText(a.intro, 600),
    button: clip(a.button, 40) || 'Send application',
    ...cleanGate(a),
    sections,
  };
}

export function cleanForms(doc = {}) {
  const forms = {};
  for (const key of Object.keys(BUILTIN_FORMS)) forms[key] = cleanGate(doc?.forms?.[key] || {});
  const applications = (Array.isArray(doc?.applications) ? doc.applications : [])
    .slice(0, FORM_LIMITS.apps).map(cleanApplication).filter((a) => a.id && a.title);
  return { forms, applications };
}

export const allQuestions = (app) => (app?.sections || []).flatMap((s) => s.questions);

export function starterApplication(id) {
  return {
    id,
    title: 'New application',
    intro: '',
    button: 'Send application',
    open: true,
    sections: [
      { title: 'About you', questions: [
        { id: 'name', label: 'Full name', kind: 'short', required: true },
        { id: 'email', label: 'Email address', kind: 'email', required: true },
        { id: 'phone', label: 'Phone number', kind: 'phone', required: false, help: 'With the country code, like +234.' },
      ] },
    ],
  };
}

export function applicationProblems(apps = []) {
  const out = [];
  const ids = new Set();
  for (const a of apps) {
    const name = a.title || 'A form';
    if (!a.title) out.push('Give every form a title.');
    if (ids.has(a.id)) out.push(`Two forms use the link name "${a.id}".`);
    ids.add(a.id);
    const qs = allQuestions(a);
    if (!qs.length) out.push(`${name} has no questions yet.`);
    if (!qs.some((q) => (q.kind === 'email' || q.kind === 'phone') && q.required)) out.push(`${name} needs a required email or phone question, so you can reply.`);
    for (const q of qs) if ((q.kind === 'choice' || q.kind === 'multi') && (q.options?.length || 0) < 2) out.push(`${name}: "${q.label}" needs at least two choices, one per line.`);
  }
  return out;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function readApplication(app, raw) {
  const given = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const answers = [];
  const contact = { name: '', phone: '', email: '' };
  for (const q of allQuestions(app)) {
    const v = Object.hasOwn(given, q.id) ? given[q.id] : '';
    let value = q.kind === 'multi'
      ? (Array.isArray(v) ? v : [v]).map((x) => clip(x, 80)).filter((x) => q.options.includes(x)).join(', ')
      : q.kind === 'long' ? clipText(v, 2000) : clip(v, 200);
    if (q.kind === 'consent') value = v === true || v === 'yes' || v === 'on' ? 'Agreed' : '';
    if (!value) {
      if (q.required) return { problem: q.kind === 'consent' ? 'Please tick the agreement to continue.' : `Please fill in "${q.label}".`, field: q.id };
      continue;
    }
    if (q.kind === 'email') {
      if (!EMAIL_RE.test(value)) return { problem: `Please check "${q.label}". It should look like name@example.com.`, field: q.id };
      contact.email ||= value.toLowerCase();
    }
    if (q.kind === 'phone') {
      value = value.replace(/[^\d+]/g, '');
      if (!/^\+?\d{7,15}$/.test(value)) return { problem: `Please check "${q.label}". Include the country code, like +234.`, field: q.id };
      contact.phone ||= value;
    }
    if (q.kind === 'number' && !/^-?\d+([.,]\d+)?$/.test(value)) return { problem: `"${q.label}" should be a number.`, field: q.id };
    if (q.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { problem: `Please pick a date for "${q.label}".`, field: q.id };
    if (q.kind === 'choice' && !q.options.includes(value)) return { problem: `Please pick an answer for "${q.label}".`, field: q.id };
    if (q.kind === 'yesno' && !['Yes', 'No'].includes(value)) return { problem: `Please answer "${q.label}".`, field: q.id };
    if (q.kind === 'short' && (q.id === 'name' || /\bname\b/i.test(q.label))) contact.name ||= value.slice(0, 80);
    answers.push({ id: q.id, label: q.label, value });
  }
  if (!contact.phone && !contact.email) return { problem: 'Add a phone number or an email address so we can reply.' };
  return { answers, contact };
}
