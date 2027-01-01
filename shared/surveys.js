import { safeId, clip } from './safe.js';

export const SURVEY_LIMITS = { items: 8, questions: 4, options: 7, textChars: 300 };
export const SURVEY_TRIGGERS = [
  { value: 'exit', label: 'When they are about to leave' },
  { value: 'scroll', label: 'After scrolling part of the page' },
  { value: 'delay', label: 'After some seconds' },
  { value: 'click', label: 'Only when they tap a button you choose' },
];
export const QUESTION_KINDS = [
  { value: 'one', label: 'Tap one answer' },
  { value: 'text', label: 'Type a short answer' },
];
export const MIN_ANSWERS = 30;

const q = (id, text, options, optional = false) => ({ id, text, kind: options ? 'one' : 'text', options: (options || []).map(([oid, label]) => ({ id: oid, label })), optional });

export const PRESETS = {
  stopped: {
    label: 'What stopped you?',
    why: 'Ask people who are leaving without getting in touch.',
    survey: {
      name: 'What stopped you?',
      thanks: 'Thank you. That helps us do better.',
      trigger: { on: 'exit', value: 50 },
      skipContacted: true,
      questions: [
        q('stopped', 'What stopped you from getting in touch today?', [['price', 'The price'], ['delivery', 'Delivery or timing'], ['trust', 'Not sure I can trust it yet'], ['missing', "I couldn't find what I need"], ['looking', 'Just looking']]),
        q('more', 'Anything else we should know?', null, true),
      ],
    },
    tips: {
      price: 'Show what the price includes, and offer a smaller first step.',
      delivery: 'Say plainly how long it takes, what delivery costs and where you reach.',
      trust: 'Add real proof near the button: photos of your work, named reviews, your address and how refunds work.',
      missing: 'Read the typed answers, then put the missing information near the top.',
      looking: 'Give a reason to come back, such as a sign-up for new items.',
    },
  },
  found: {
    label: 'Did you find it?',
    why: 'Learn what is missing from the page.',
    survey: {
      name: 'Did you find it?',
      thanks: 'Thank you.',
      trigger: { on: 'scroll', value: 70 },
      questions: [
        q('found', 'Did you find what you came for?', [['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No']]),
        q('what', 'What were you looking for?', null, true),
      ],
    },
    tips: { partly: 'Read the typed answers for what is missing.', no: 'Read the typed answers for what is missing.' },
  },
  heard: {
    label: 'How did you hear about us?',
    why: 'Learn which places bring people, including word of mouth.',
    survey: {
      name: 'How did you hear about us?',
      thanks: 'Thank you.',
      trigger: { on: 'delay', value: 20 },
      questions: [q('heard', 'How did you hear about us?', [['friend', 'A friend or family'], ['whatsapp', 'WhatsApp'], ['instagram', 'Instagram'], ['search', 'Google search'], ['flyer', 'A flyer or sign'], ['other', 'Somewhere else']])],
    },
    tips: {},
  },
};

const int = (v, min, max, d) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : d);
const list = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' ? v : {});

function cleanQuestion(raw, i) {
  const x = obj(raw);
  const kind = x.kind === 'text' ? 'text' : 'one';
  const seen = new Set();
  const options = kind === 'one' ? list(x.options).slice(0, SURVEY_LIMITS.options).map((o, j) => ({ id: safeId(obj(o).id) || `o${j + 1}`, label: clip(obj(o).label, 60) })).filter((o) => o.label && !seen.has(o.id) && seen.add(o.id)) : [];
  return { id: safeId(x.id) || `q${i + 1}`, text: clip(x.text, 120), kind, options, optional: x.optional === true };
}

export function cleanSurvey(raw, i = 0) {
  const s = obj(raw);
  const on = SURVEY_TRIGGERS.some((t) => t.value === obj(s.trigger).on) ? s.trigger.on : 'exit';
  const value = on === 'scroll' ? int(obj(s.trigger).value, 10, 90, 50) : int(obj(s.trigger).value, 3, 600, 30);
  const ids = new Set();
  return {
    id: safeId(s.id) || `survey${i + 1}`,
    name: clip(s.name, 60) || 'Questions',
    on: s.on === true,
    preset: Object.hasOwn(PRESETS, s.preset) ? s.preset : '',
    thanks: clip(s.thanks, 120) || 'Thank you.',
    trigger: { on, value },
    selector: clip(s.selector, 60).replace(/[^A-Za-z0-9_-]/g, ''),
    pages: list(s.pages).map((p) => clip(p, 40).replace(/[^A-Za-z0-9_-]/g, '')).filter(Boolean).slice(0, 30),
    skipContacted: s.skipContacted === true,
    questions: list(s.questions).slice(0, SURVEY_LIMITS.questions).map(cleanQuestion).filter((x, j, all) => all.findIndex((y) => y.id === x.id) === j),
  };
}

export const cleanSurveys = (doc) => ({ items: list(obj(doc).items).slice(0, SURVEY_LIMITS.items).map(cleanSurvey) });

export function surveyProblems(items) {
  const out = [];
  for (const raw of list(items)) {
    if (!raw?.on) continue;
    const s = cleanSurvey(raw);
    if (!s.questions.length) out.push(`Questions "${s.name}": add at least one question, or switch it off.`);
    if (s.questions.some((x) => !x.text)) out.push(`Questions "${s.name}": one question has no words.`);
    if (s.questions.some((x) => x.kind === 'one' && x.options.length < 2)) out.push(`Questions "${s.name}": a tap question needs at least two answers.`);
    if (s.trigger.on === 'click' && !s.selector) out.push(`Questions "${s.name}": add the button name it should open from.`);
  }
  return out;
}

export function readSurveyAnswers(survey, sent) {
  const given = obj(sent);
  const out = {};
  for (const x of survey.questions) {
    if (!Object.hasOwn(given, x.id)) continue;
    const v = given[x.id];
    if (x.kind === 'one') {
      if (x.options.some((o) => o.id === v)) out[x.id] = v;
    } else {
      const text = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, SURVEY_LIMITS.textChars) : '';
      if (text) out[x.id] = text;
    }
  }
  return out;
}

export function surveyResults(survey, records) {
  const mine = list(records).filter((r) => r?.survey === survey.id);
  return {
    answered: mine.length,
    questions: survey.questions.map((x) => {
      const values = mine.map((r) => (r.answers && typeof r.answers === 'object' && Object.hasOwn(r.answers, x.id) ? r.answers[x.id] : undefined)).filter((v) => typeof v === 'string');
      if (x.kind === 'text') return { id: x.id, text: x.text, kind: x.kind, total: values.length, said: mine.filter((r) => typeof r.answers?.[x.id] === 'string').map((r) => ({ text: String(r.answers[x.id]).slice(0, SURVEY_LIMITS.textChars), at: Number(r.createdAt) || 0, page: clip(r.page, 40) })).slice(0, 40) };
      const options = x.options.map((o) => ({ ...o, n: values.filter((v) => v === o.id).length })).sort((a, b) => b.n - a.n);
      return { id: x.id, text: x.text, kind: x.kind, total: options.reduce((n, o) => n + o.n, 0), options };
    }),
  };
}
