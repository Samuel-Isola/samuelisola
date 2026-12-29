import { html, raw, debounce } from './dom.js';
import { toast } from './ui.js';
import { toSiteInput, fromSiteInput } from './format.js';

export function setAt(obj, path, v) {
  const keys = path.split('.');
  let o = obj;
  keys.slice(0, -1).forEach((k) => {
    if (o[k] === null || typeof o[k] !== 'object') o[k] = {};
    o = o[k];
  });
  o[keys[keys.length - 1]] = v;
}

const read = (el) => {
  if (el.type === 'checkbox') return el.checked;
  if (el.dataset.type === 'number') return el.value === '' ? 0 : Number(el.value);
  if (el.dataset.type === 'datetime') return el.value ? fromSiteInput(el.value) : null;
  if (el.dataset.type === 'monthday') return el.value ? el.value.slice(5) : '';
  return el.value;
};

export function bindModel(root, model, onChange) {
  const late = (el) => el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'date' || el.type === 'datetime-local';
  const handle = (ev) => {
    const el = ev.target.closest?.('[data-k]');
    if (!el || !root.contains(el)) return;
    if (late(el) !== (ev.type === 'change')) return;
    setAt(model(), el.dataset.k, read(el));
    onChange(el.dataset.k, el);
  };
  root.addEventListener('input', handle);
  root.addEventListener('change', handle);
  return () => {
    root.removeEventListener('input', handle);
    root.removeEventListener('change', handle);
  };
}

export function saveMark(text, bad) {
  const el = document.querySelector('[data-saved]');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('err-text', !!bad);
}

export const SAVED_SLOT = html`<span class="tiny muted save-state" data-saved aria-live="polite"></span>`;

export function autosave(ctx, save, delay = 900) {
  let dirty = false;
  let chain = Promise.resolve();
  const run = async () => {
    if (!dirty) return;
    dirty = false;
    saveMark('Saving…');
    try {
      await save();
      saveMark('Saved');
    } catch (e) {
      dirty = true;
      saveMark('Not saved', true);
      toast(e.message, { tone: 'bad', action: { label: 'Try again', run: () => flush() } });
    }
  };
  const flush = () => (chain = chain.then(run));
  const later = debounce(flush, delay);
  const now = () => { later.cancel(); return flush(); };
  ctx.guard(async () => { await now(); return true; });
  return { touch: () => { dirty = true; saveMark(''); later(); }, flush: now };
}

let uid = 0;
const nextId = () => `m${++uid}`;

export function textIn(k, label, value, { help = '', max = 0, placeholder = '', type = 'text', area = 0, num = false, disabled = false } = {}) {
  const id = nextId();
  const attrs = raw(`${max ? `maxlength="${max}" ` : ''}${disabled ? 'disabled ' : ''}${num ? 'data-type="number" ' : ''}`);
  return html`<div class="field"><label class="label" for="${id}">${label}</label>${area
    ? html`<textarea id="${id}" class="input" data-k="${k}" rows="${area}" placeholder="${placeholder}" ${attrs}>${value ?? ''}</textarea>`
    : html`<input id="${id}" class="input" data-k="${k}" type="${type}" value="${value ?? ''}" placeholder="${placeholder}" ${attrs}>`}${help ? html`<p class="help">${help}</p>` : ''}</div>`;
}

export function selectIn(k, label, value, options, { help = '', disabled = false } = {}) {
  const id = nextId();
  return html`<div class="field"><label class="label" for="${id}">${label}</label><select id="${id}" class="input" data-k="${k}" ${raw(disabled ? 'disabled' : '')}>${options.map((o) => {
    const [v, text] = Array.isArray(o) ? o : typeof o === 'object' ? [o.value, o.label] : [o, o];
    return html`<option value="${v}" ${String(v) === String(value) ? raw('selected') : ''}>${text}</option>`;
  })}</select>${help ? html`<p class="help">${help}</p>` : ''}</div>`;
}

export function toggleIn(k, label, checked, help = '') {
  return html`<label class="switch"><input type="checkbox" role="switch" data-k="${k}" ${raw(checked ? 'checked' : '')}><span class="switch-ui"></span><span class="switch-text"><span class="small strong">${label}</span>${help ? html`<span class="help">${help}</span>` : ''}</span></label>`;
}

export function dateTimeIn(k, label, ms, help = '') {
  const id = nextId();
  return html`<div class="field"><label class="label" for="${id}">${label}</label><input id="${id}" class="input" type="datetime-local" data-k="${k}" data-type="datetime" value="${toSiteInput(ms)}">${help ? html`<p class="help">${help}</p>` : ''}</div>`;
}

export function monthDayIn(k, label, md) {
  const id = nextId();
  return html`<div class="field"><label class="label" for="${id}">${label}</label><input id="${id}" class="input" type="date" data-k="${k}" data-type="monthday" value="${md ? `${new Date().getFullYear()}-${md}` : ''}"></div>`;
}

export function moreBox(title, body, { open = false, id = '' } = {}) {
  return html`<details class="card more" data-more="${id}" ${raw(open ? 'open' : '')}><summary><span class="h3">${title}</span></summary><div class="stack">${body}</div></details>`;
}

export function keepOpen(root) {
  const open = [...root.querySelectorAll('details[data-more][open]')].map((d) => d.dataset.more);
  const y = window.scrollY;
  return () => {
    root.querySelectorAll('details[data-more]').forEach((d) => { if (open.includes(d.dataset.more)) d.open = true; });
    window.scrollTo(0, y);
  };
}
