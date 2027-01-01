import { clip, safeId, plainText } from './safe.js';

export const REVIEW_LIMITS = { shown: 60, text: 600 };

export function readReview(b) {
  const r = b && typeof b === 'object' ? b : {};
  const name = clip(r.name, 60).trim();
  const rating = Number(r.rating);
  const message = clip(r.message, REVIEW_LIMITS.text).trim();
  if (!name) return { error: 'Please add your name.' };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Please pick from 1 to 5 stars.' };
  if (message.length < 3) return { error: 'Please write a few words.' };
  return { value: { name, rating, message, item: clip(r.item, 80).trim(), consent: r.consent === true || r.consent === 'yes' || r.consent === 'on' } };
}

export function publicName(name) {
  const [first = '', ...rest] = plainText(name).trim().split(/\s+/);
  const last = rest.at(-1);
  return clip(last ? `${first} ${[...last][0].toUpperCase()}.` : first, 40);
}

export const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

export function cleanReview(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const rating = Math.round(Number(r.rating));
  return {
    id: safeId(r.id),
    name: clip(r.name, 40),
    rating: rating >= 1 && rating <= 5 ? rating : 0,
    text: clip(r.text, REVIEW_LIMITS.text),
    item: clip(r.item, 80),
    at: Number.isFinite(Number(r.at)) ? Number(r.at) : 0,
  };
}

export function cleanReviews(doc) {
  const seen = new Set();
  const items = (Array.isArray(doc?.items) ? doc.items : []).slice(0, REVIEW_LIMITS.shown).map(cleanReview).filter((r) => {
    if (!r.id || !r.rating || !r.text || seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });
  return { items };
}

export const fromMessage = (m) => cleanReview({ id: m.id, name: publicName(m.name), rating: m.rating, text: m.message, item: m.item, at: m.createdAt });

export const publicReviews = (doc) => cleanReviews(doc).items.sort((a, b) => b.at - a.at).map(({ id, ...r }) => r);
