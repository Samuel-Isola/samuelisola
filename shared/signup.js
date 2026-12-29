export const ANSWER_KINDS = [
  { value: 'short', label: 'Short answer' },
  { value: 'long', label: 'Long answer' },
  { value: 'number', label: 'Number' },
  { value: 'phone', label: 'Phone number' },
  { value: 'email', label: 'Email address' },
  { value: 'choice', label: 'Pick from a list' },
  { value: 'yesno', label: 'Yes or no' },
  { value: 'roster', label: 'Player list (name and ID)' },
];

export const MAX_QUESTIONS = 20;
export const ROSTER_MAX = 30;

export const splitChoices = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
export const rosterSize = (q) => Math.min(ROSTER_MAX, Math.max(1, Math.round(Number(q?.rows) || 5)));

export function checkQuestions(list) {
  const seen = new Set();
  for (const q of list || []) {
    const label = String(q?.label || '').trim();
    if (!label) continue;
    if (seen.has(label.toLowerCase())) return `Two questions are both called "${label}". Give each one its own name`;
    seen.add(label.toLowerCase());
    if (q.kind === 'choice' && splitChoices(q.choices).length < 2) return `"${label}" needs at least two choices, separated by commas`;
  }
  return null;
}

export const questionList = (extra = {}) => ({
  type: 'list',
  label: 'Sign-up form questions',
  one: 'question',
  max: MAX_QUESTIONS,
  check: checkQuestions,
  fields: {
    label: { type: 'text', label: 'Question', required: true, max: 60, placeholder: 'Team name' },
    kind: { type: 'select', label: 'Type of answer', required: true, options: ANSWER_KINDS, default: 'short' },
    choices: { type: 'text', label: 'Choices, separated by commas', max: 200, showIf: { field: 'kind', equals: 'choice' } },
    rows: { type: 'number', label: 'Number of player rows', range: [1, ROSTER_MAX], showIf: { field: 'kind', equals: 'roster' } },
    help: { type: 'text', label: 'Hint under the question', max: 100 },
    required: { type: 'toggle', label: 'Must be answered' },
  },
  ...extra,
});

export function signupState(cfg, entry, now = Date.now()) {
  if (!cfg || !entry) return 'off';
  if (cfg.when && entry[cfg.when.field] !== cfg.when.equals) return 'off';
  if (!entry[cfg.questions]?.length) return 'off';
  if (cfg.open && entry[cfg.open.field] !== cfg.open.equals) return 'closed';
  if (cfg.closes && entry[cfg.closes] && now > entry[cfg.closes]) return 'closed';
  return 'open';
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (v, n) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);

export function readAnswers(questions, raw) {
  const given = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const asked = (Array.isArray(questions) ? questions : []).filter((q) => typeof q?.label === 'string' && q.label.trim()).slice(0, MAX_QUESTIONS);
  const sent = new Map(Object.entries(given).slice(0, MAX_QUESTIONS + 5).map(([k, v]) => [clean(k, 60).replace(/\n/g, ' '), v]));
  const answers = [];
  const contact = { name: '', phone: '', email: '' };
  for (const q of asked) {
    const label = clean(q.label, 60).replace(/\n/g, ' ');
    const long = q.kind === 'long' || q.kind === 'roster';
    let value = clean(sent.get(label), long ? 2000 : 200);
    if (!value) {
      if (q.required) return { problem: `Please fill in "${label}".` };
      continue;
    }
    if (q.kind === 'choice' && !splitChoices(q.choices).includes(value)) return { problem: `Please pick "${label}" from the list.` };
    if (q.kind === 'yesno' && !/^(yes|no)$/i.test(value)) return { problem: `Please answer "${label}" with yes or no.` };
    if (q.kind === 'email') {
      if (!EMAIL_RE.test(value)) return { problem: `Please check "${label}". It should look like name@example.com.` };
      contact.email ||= value.toLowerCase();
    }
    if (q.kind === 'phone') {
      value = value.replace(/[^\d+]/g, '');
      if (!/^\+?\d{7,15}$/.test(value)) return { problem: `Please check "${label}". Include the country code, like +234.` };
      contact.phone ||= value;
    }
    if (q.kind === 'number' && !/^-?\d+([.,]\d+)?$/.test(value)) return { problem: `"${label}" should be a number.` };
    if (q.kind === 'short') contact.name ||= value.slice(0, 80);
    answers.push({ label, value });
  }
  if (!answers.length) return { problem: 'Please fill in the form before sending it.' };
  return { answers, contact };
}
