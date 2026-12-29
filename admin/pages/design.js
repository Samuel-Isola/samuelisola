import { html, setHtml, on } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox, askText } from '../core/ui.js';
import { autosave, SAVED_SLOT } from '../core/model.js';
import { siteLook } from '../core/site-look.js';
import { newId } from '../../shared/content.js';
import { FONTS, cleanTheme, cleanPresets, themeIsEmpty, themeFontsHref, contrastProblems, varRole, varLabel, rgbOf } from '../../shared/design.js';

const ORDER = ['bg', 'ink', 'accent', 'accentInk', 'surface', 'muted', 'line'];
const rank = (name) => {
  const i = ORDER.indexOf(varRole(name));
  return i < 0 ? ORDER.length : i;
};
const hex = (value) => {
  const rgb = rgbOf(value);
  return rgb ? `#${rgb.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}` : '';
};

export default async function design(page, ctx) {
  const { store } = ctx;
  setHtml(page, html`<div class="sk sk-card"></div><div class="sk sk-row"></div>`);
  const [look, saved] = await Promise.all([siteLook({ fresh: true }), store.doc('theme', { fresh: true })]);
  if (!ctx.alive) return;
  const theme = cleanTheme(saved);
  let presets = cleanPresets(saved.presets);
  const names = [...new Set([...Object.keys(look.vars), ...Object.keys(theme.vars)])].sort((a, b) => rank(a) - rank(b));
  ctx.top({ title: 'Colours and fonts', actions: SAVED_SLOT });
  const saver = autosave(ctx, () => store.saveDoc('theme', { vars: { ...theme.vars }, fonts: { ...theme.fonts }, presets }));

  const value = (name) => theme.vars[name] || look.vars[name] || '#000000';
  const byRole = (role, fallback) => {
    const name = names.find((n) => varRole(n) === role);
    return name ? value(name) : fallback;
  };

  const rows = () => (names.length
    ? names.map((n) => html`<div class="colour-row">
        ${hex(value(n))
          ? html`<input type="color" class="color-in" data-var="${n}" value="${hex(value(n))}" aria-label="${varLabel(n)}">`
          : html`<input type="text" class="input input-sm input-code" data-var="${n}" value="${value(n)}" aria-label="${varLabel(n)}">`}
        <span class="grow"><span class="small strong">${varLabel(n)}</span><span class="tiny muted" data-code="${n}">${theme.vars[n] ? theme.vars[n] : 'Original'}</span></span>
        <button type="button" class="btn btn-sm btn-ghost" data-act="undo-var" data-v="${n}" ${theme.vars[n] ? '' : 'hidden'}>Original</button>
      </div>`)
    : html`<p class="small muted">This website's colours aren't set up for changing yet. Fonts still work. Ask ${store.maker.name} to set the colours up.</p>`);

  const fontSelect = (slot, label) => html`<div class="field"><label class="label" for="font-${slot}">${label}</label>
    <select id="font-${slot}" class="input" data-font="${slot}">
      <option value="">The website's own</option>
      ${Object.entries(FONTS).map(([id, f]) => html`<option value="${id}" ${theme.fonts[slot] === id ? 'selected' : ''}>${f.label}</option>`)}
    </select></div>`;

  const sample = () => {
    const bg = byRole('bg', '#ffffff');
    const ink = byRole('ink', '#1a1a19');
    const accent = byRole('accent', '#1d4ed8');
    const onAccent = byRole('accentInk', '#ffffff');
    const card = byRole('surface', bg);
    const head = theme.fonts.heading ? FONTS[theme.fonts.heading].stack : look.fonts.heading || look.fonts.body || 'system-ui';
    const body = theme.fonts.body ? FONTS[theme.fonts.body].stack : look.fonts.body || 'system-ui';
    return html`<div class="look-sample" data-css="--s-bg:${bg};--s-ink:${ink};--s-accent:${accent};--s-on:${onAccent};--s-card:${card}">
      <div class="look-hero" data-css="font-family:${body}">
        <strong class="look-title" data-css="font-family:${head}">${store.settings.name}</strong>
        <span>This is how your text and buttons will look.</span>
        <span class="look-btn">Order now</span>
        <span class="look-card">A card with <span class="look-link">a link</span> in it.</span>
      </div>
    </div>`;
  };
  const warnings = () => {
    const list = contrastProblems(look.vars, theme);
    return list.length
      ? html`<ul class="warn-list">${list.map((w) => html`<li>${icon('alert', 16)}<span>${w.message}</span></li>`)}</ul>`
      : html`<p class="small muted hint">${icon('checkCircle', 16)}<span>Everything you changed is easy to read.</span></p>`;
  };
  const looks = () => (presets.length
    ? html`<div class="list">${presets.map((p) => html`<div class="li li-tall">
        <span class="look-dots" aria-hidden="true">${Object.values(p.vars).slice(0, 4).map((c) => html`<i data-css="--sw:${c}"></i>`)}</span>
        <span class="li-main"><span class="li-title">${p.name}</span><span class="li-sub">${Object.keys(p.vars).length} colour${Object.keys(p.vars).length === 1 ? '' : 's'} changed${Object.keys(p.fonts).length ? ', own fonts' : ''}</span></span>
        <button type="button" class="btn btn-sm" data-act="use-look" data-id="${p.id}">Use</button>
        <button type="button" class="icon-btn" data-act="drop-look" data-id="${p.id}" aria-label="Delete ${p.name}">${icon('trash', 18)}</button>
      </div>`)}</div>`
    : html`<p class="small muted">Like how it looks? Save it, and switch back to it any time.</p>`);

  const loadFonts = () => {
    const href = themeFontsHref(theme);
    let link = document.getElementById('look-fonts');
    if (!href) return link?.remove();
    if (!link) {
      link = document.createElement('link');
      link.id = 'look-fonts';
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    if (link.href !== href) link.href = href;
  };

  const draw = () => {
    setHtml(page, html`
      <p class="small muted">Try anything. Your website's own design is the original: it is never written over, and one button brings it back.</p>
      <div class="split">
        <div class="stack">
          <section class="card stack" aria-labelledby="co-h"><h2 class="h2" id="co-h">Colours</h2>${rows()}</section>
          <section class="card stack" aria-labelledby="fo-h"><h2 class="h2" id="fo-h">Fonts</h2>${fontSelect('heading', 'Headings')}${fontSelect('body', 'Everything else')}</section>
        </div>
        <div class="stack split-side">
          <section class="card stack" aria-label="Preview">
            <div data-sample></div>
            <div data-warnings></div>
            <a class="btn" href="#/preview">${icon('eye', 18)} See it on the website</a>
          </section>
          <section class="card stack" aria-labelledby="lk-h">
            <h2 class="h2" id="lk-h">Saved looks</h2>
            <div data-looks></div>
            <div><button type="button" class="btn btn-sm" data-act="save-look" ${themeIsEmpty(theme) ? 'disabled' : ''}>${icon('plus', 16)} Save this look</button></div>
          </section>
          <div><button type="button" class="btn btn-ghost" data-act="original" ${themeIsEmpty(theme) ? 'disabled' : ''}>${icon('undo', 18)} Back to the website's original</button></div>
        </div>
      </div>`);
    repaint();
  };
  const repaint = () => {
    loadFonts();
    setHtml(page.querySelector('[data-sample]'), sample());
    setHtml(page.querySelector('[data-warnings]'), warnings());
    setHtml(page.querySelector('[data-looks]'), looks());
    const empty = themeIsEmpty(theme);
    page.querySelectorAll('[data-act="save-look"],[data-act="original"]').forEach((b) => { b.disabled = empty; });
    for (const n of names) {
      const code = page.querySelector(`[data-code="${n}"]`);
      if (code) code.textContent = theme.vars[n] || 'Original';
      const undo = page.querySelector(`[data-act="undo-var"][data-v="${n}"]`);
      if (undo) undo.hidden = !theme.vars[n];
    }
  };
  draw();

  const use = (next) => {
    theme.vars = { ...next.vars };
    theme.fonts = { ...next.fonts };
    saver.touch();
    draw();
  };

  ctx.act({
    'undo-var': (b) => { delete theme.vars[b.dataset.v]; saver.touch(); draw(); },
    original: async () => {
      if (!(await confirmBox({ title: "Back to the website's original?", body: 'Your colour and font changes are removed. Saved looks stay, so you can use them again.', ok: 'Use the original' }))) return;
      use({ vars: {}, fonts: {} });
      toast('Original colours and fonts are back. Publish to show it.');
    },
    'save-look': async () => {
      if (presets.length >= 12) return toast('You have 12 saved looks. Delete one first.', { tone: 'bad' });
      const name = await askText({ title: 'Save this look', label: 'Name', placeholder: 'Green for Sallah' });
      if (!name) return;
      presets = cleanPresets([...presets, { id: newId(), name, ...cleanTheme(theme) }]);
      saver.touch();
      repaint();
    },
    'use-look': (b) => { const p = presets.find((x) => x.id === b.dataset.id); if (p) { use(p); toast(`${p.name} applied. Publish to show it.`); } },
    'drop-look': async (b) => {
      const p = presets.find((x) => x.id === b.dataset.id);
      if (!p || !(await confirmBox({ title: `Delete ${p.name}?`, ok: 'Delete', danger: true }))) return;
      presets = presets.filter((x) => x.id !== p.id);
      saver.touch();
      repaint();
    },
  });

  const setVar = (el) => {
    const n = el.dataset.var;
    const v = el.value.trim();
    if (el.type === 'text' && !rgbOf(v) && !/^hsl/i.test(v)) return;
    if (!v || v.toLowerCase() === String(look.vars[n] || '').toLowerCase() || v.toLowerCase() === hex(look.vars[n])) delete theme.vars[n];
    else theme.vars[n] = v;
    saver.touch();
    repaint();
  };
  const offs = [
    on(page, 'input', 'input[type="color"][data-var]', setVar),
    on(page, 'change', 'input[type="text"][data-var]', setVar),
    on(page, 'change', '[data-font]', (el) => {
      if (el.value) theme.fonts[el.dataset.font] = el.value;
      else delete theme.fonts[el.dataset.font];
      saver.touch();
      repaint();
    }),
  ];
  return () => offs.forEach((f) => f());
}
