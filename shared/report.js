import { analyse, stepCounts, sumMap, sumPath, MIN_SAMPLE } from './cro.js';
import { surveyResults } from './surveys.js';
import { SOURCE_LABEL, wasSold } from './links.js';

export const REPORT_MIN_VISITS = 100;
const MIN_SAID = 5;

export function shiftMonth(month, by) {
  const [y, m] = String(month).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

function totals(days) {
  const sum = (k) => days.reduce((n, d) => n + (Number(d[k]) || 0), 0);
  const visits = sum('views');
  const taps = days.reduce((n, d) => n + (Number(d.taps ?? d.wa) || 0), 0);
  const forms = sum('forms');
  const contacts = taps + forms;
  return { visits, taps, forms, contacts, rate: visits ? contacts / visits : 0 };
}

export function buildReport({ month, days, messages, answers, surveys, links, funnel, monthOf }) {
  const before = shiftMonth(month, -1);
  const inMonth = (m) => list(days).filter((d) => String(d.date).startsWith(m));
  const mine = inMonth(month);
  const now = totals(mine);
  const then = totals(inMonth(before));
  const sold = list(messages).filter((m) => wasSold(m) && monthOf(m.saleAt || m.createdAt) === month);
  const reviews = list(messages).filter((m) => m.type === 'review' && monthOf(m.createdAt) === month);
  const sources = Object.entries(sumMap(mine, 'src')).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => ({ label: SOURCE_LABEL[k] || 'Another website', visits: n }));
  const link = list(links).map((l) => ({ name: l.name, visits: sumPath(mine, ['ln', l.code, 'see']), contacts: sumPath(mine, ['ln', l.code, 'win']) }))
    .filter((l) => l.visits > 0).sort((a, b) => b.contacts - a.contacts || b.visits - a.visits)[0] || null;

  const answered = list(answers).filter((a) => monthOf(a.createdAt) === month);
  let said = null;
  let stopped = null;
  let worry = null;
  for (const survey of list(surveys)) {
    for (const q of surveyResults(survey, answered).questions) {
      const top = q.options?.[0];
      if (!top?.n) continue;
      const line = (o) => ({ question: q.text, answer: o.label, n: o.n, total: q.total });
      said ||= line(top);
      if (survey.preset !== 'stopped' || q.id !== 'stopped') continue;
      stopped ||= line(top);
      const first = q.options.find((o) => o.id !== 'looking' && o.n);
      if (first && first.n > (worry?.n || 0)) worry = line(first);
    }
  }

  let path = null;
  if (funnel?.steps?.length > 1) {
    const found = analyse(stepCounts(mine, funnel));
    if (found.enough && found.worst > 0) path = { from: funnel.steps[found.worst - 1].name, to: funnel.steps[found.worst].name, share: found.steps[found.worst].drop, lost: found.steps[found.worst].lost };
  }

  return {
    month, before, now, then, sources, link, said: stopped || said, path,
    sales: { count: sold.length, amount: sold.reduce((n, m) => n + m.sale, 0) },
    reviews: reviews.length,
    fix: fixFirst({ now, then, path, worry }),
  };
}

export function fixFirst({ now, then, path, worry }) {
  if (now.visits < REPORT_MIN_VISITS) {
    return { title: 'Get more people to your website', why: `${now.visits} ${now.visits === 1 ? 'visit is' : 'visits are'} too few to say what is wrong with the page. Share your links where your customers already are.` };
  }
  if (worry && worry.n >= MIN_SAID && worry.n / worry.total >= 0.3) {
    return { title: `Answer this worry on your website: “${worry.answer}”`, why: `${worry.n} of ${worry.total} people who answered chose it. Put the answer near the top, in plain words.` };
  }
  if (path && path.share >= 0.5) {
    return { title: `Look at the step from “${path.from}” to “${path.to}”`, why: `${Math.round(path.share * 100)}% of people stopped there, about ${path.lost} of them.` };
  }
  if (then.visits >= REPORT_MIN_VISITS && then.contacts >= MIN_SAMPLE && now.rate < then.rate * 0.8) {
    return { title: 'Find out why fewer visitors got in touch', why: 'The share who contacted you fell compared with the month before. Check what changed: wording, prices, photos or where visitors came from.' };
  }
  return { title: 'Change one thing and compare next month', why: 'No single problem stands out. Try a clearer headline or a more visible contact button, and leave the rest alone so you can tell what it did.' };
}

export function reportText(r, { business, label, money, part }) {
  const share = (n) => `${Math.round(n * 1000) / 10}%`;
  return [
    `${business}: ${label}${part ? ' so far' : ''}`,
    '',
    `Visits: ${r.now.visits} (month before: ${r.then.visits})`,
    `Got in touch: ${r.now.contacts} (month before: ${r.then.contacts})`,
    r.now.visits ? `That is ${share(r.now.rate)} of visits (month before: ${share(r.then.rate)})` : '',
    r.sales.count ? `Sales marked: ${r.sales.count}${r.sales.amount ? `, ${money(r.sales.amount)}` : ''}` : '',
    r.reviews ? `New reviews: ${r.reviews}` : '',
    r.sources.length ? `Most visitors came from: ${r.sources.map((s) => `${s.label} (${s.visits})`).join(', ')}` : '',
    r.link ? `Best link: ${r.link.name} (${r.link.contacts} got in touch)` : '',
    r.said ? `Most common answer to “${r.said.question}”: ${r.said.answer} (${r.said.n} of ${r.said.total})` : '',
    '',
    `Fix first: ${r.fix.title}`,
    r.fix.why,
  ].filter((line, i, all) => line !== '' || all[i - 1] !== '').join('\n');
}
