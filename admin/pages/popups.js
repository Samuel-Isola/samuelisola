import { html, setHtml, on, pickFile } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmBox, askText, sheet } from '../core/ui.js';
import { autosave, bindModel, SAVED_SLOT, textIn, selectIn, toggleIn, dateTimeIn, moreBox, keepOpen } from '../core/model.js';
import { uploadPhotos } from '../core/photo-ui.js';
import { siteLook } from '../core/site-look.js';
import { dayKey, num } from '../core/format.js';
import { imageUrl } from '../../shared/cloudinary.js';
import { newId } from '../../shared/content.js';
import { clip } from '../../shared/safe.js';
import { varRole } from '../../shared/design.js';
import { POPUP_TYPES, LAYOUTS, TRIGGERS, LOOKS, FIELDS, FREQUENCY, POPUP_LIMITS, isBar, cleanPopup, popupProblems } from '../../shared/popups.js';
import { sumPath } from '../../shared/cro.js';

const DAY = 86400000;
const keepable = (p) => ({ ...cleanPopup(p), button: { label: clip(p.button?.label, 40), url: clip(p.button?.url, 500) } });
const typeLabel = (p, types) => POPUP_TYPES[p.type]?.label || types.find((t) => t.id === p.type)?.name || 'Popup';
const layoutLabel = (v) => LAYOUTS.find((l) => l.value === v)?.label || 'Centre window';

const whenText = (p) => {
  if (p.trigger.on === 'delay') return `after ${p.trigger.value} seconds`;
  if (p.trigger.on === 'scroll') return `after scrolling ${p.trigger.value}%`;
  if (p.trigger.on === 'exit') return 'when they are about to leave';
  if (p.trigger.on === 'click') return 'when a button is tapped';
  return 'as the page opens';
};

export default async function popups(page, ctx) {
  const { store, access } = ctx;
  setHtml(page, html`<div class="sk sk-card"></div>`);
  const saved = await store.doc('popups', { fresh: true });
  if (!ctx.alive) return;
  const items = structuredClone(saved.items || []);
  const types = structuredClone(saved.types || []);
  const write = () => store.saveDoc('popups', { items: items.map(keepable), types: types.map((t) => ({ id: t.id, name: t.name, base: t.base })) });

  const id = ctx.params[0];
  if (id) return editor(page, ctx, { items, types, write, id });

  ctx.top({ title: 'Popups' });
  let results = {};
  if (access.can('insights')) {
    const days = await store.insights(dayKey(Date.now() - 29 * DAY)).catch(() => []);
    if (!ctx.alive) return;
    for (const p of items) results[p.id] = { view: sumPath(days, ['pop', p.id, 'view']), click: sumPath(days, ['pop', p.id, 'click']), submit: sumPath(days, ['pop', p.id, 'submit']) };
  }

  const resultText = (p) => {
    const r = results[p.id];
    if (!r?.view) return '';
    const acted = r.click + r.submit;
    return ` · seen ${num(r.view)} times, ${num(acted)} acted (30 days)`;
  };

  const draw = () => setHtml(page, html`
    <div class="row between row-wrap">
      <p class="small muted grow">Offers, sign-ups and notices in your own design. Turn one on, then publish.</p>
      <button type="button" class="btn btn-primary" data-act="add">${icon('plus', 18)} New popup</button>
    </div>
    ${items.length ? html`<div class="list">${items.map((raw0) => {
      const p = cleanPopup(raw0);
      return html`<div class="li li-tall">
        <a class="li-link" href="#/popups/${p.id}">
          <span class="layout-ico" data-l="${p.layout}" aria-hidden="true"><i></i></span>
          <span class="li-main"><span class="li-title">${p.name}</span><span class="li-sub">${typeLabel(p, types)} · ${whenText(p)}${resultText(p)}</span></span>
        </a>
        <label class="switch switch-sm" title="On or off"><input type="checkbox" role="switch" data-on="${p.id}" ${p.on ? 'checked' : ''} aria-label="${p.name} on"><span class="switch-ui"></span></label>
      </div>`;
    })}</div>`
      : html`<div class="card empty">${icon('sparkle', 28)}<p class="h2">No popups yet</p><p class="small">Start from a ready design. Nothing shows on the site until you turn it on and publish.</p></div>`}
    ${moreBox('What works', html`<ul class="tips">
      <li>Wait before showing it: 30 to 60 seconds, or halfway down the page. Straight away feels like a door slammed in the face.</li>
      <li>Ask for one thing. An email or a phone number is enough to follow up.</li>
      <li>Say what they get on the button, like "Send me the price list".</li>
      <li>Only one popup window shows per page, plus one bar. The first one switched on in this list wins.</li>
    </ul>`, { id: 'tips' })}`);
  draw();

  const create = async (type, base) => {
    if (items.length >= POPUP_LIMITS.items) return toast(`You have ${POPUP_LIMITS.items} popups. Delete one first.`, { tone: 'bad' });
    const item = { ...structuredClone(base), id: newId(), type, name: POPUP_TYPES[type]?.label || types.find((t) => t.id === type)?.name || 'Popup', on: false };
    items.push(item);
    await write();
    ctx.nav(`#/popups/${item.id}`);
  };

  ctx.act({
    add: () => sheet('What kind of popup?', [
      ...Object.entries(POPUP_TYPES).map(([key, t]) => ({ label: t.label, sub: t.sub, run: () => create(key, t.base) })),
      ...types.map((t) => ({ label: t.name, sub: 'Your own type', run: () => create(t.id, t.base) })),
      ...(types.length ? [{ label: 'Remove one of your own types', icon: 'trash', run: () => sheet('Remove which type?', types.map((t) => ({ label: t.name, danger: true, run: async () => { const at = types.indexOf(t); if (at < 0) return; types.splice(at, 1); await write(); toast('Type removed. Popups made from it stay.'); } }))) }] : []),
    ]),
  });
  return on(page, 'change', '[data-on]', async (el) => {
    const item = items.find((p) => p.id === el.dataset.on);
    const trial = popupProblems([{ ...item, on: true }]);
    if (el.checked && trial.length) {
      el.checked = false;
      return toast(trial[0], { tone: 'bad', action: { label: 'Fix it', run: () => ctx.nav(`#/popups/${item.id}`) } });
    }
    item.on = el.checked;
    try {
      await write();
      toast(item.on ? 'On. Publish to show it.' : 'Off. Publish to take it down.');
    } catch (e) {
      item.on = !el.checked;
      el.checked = item.on;
      toast(e.message, { tone: 'bad' });
    }
  });
}

async function editor(page, ctx, { items, types, write, id }) {
  const { store, kit } = ctx;
  const item = items.find((p) => p.id === id);
  if (!item) {
    setHtml(page, html`<div class="card empty"><p class="h2">That popup is gone</p><a class="btn" href="#/popups">All popups</a></div>`);
    return;
  }
  const look = await siteLook();
  if (!ctx.alive) return;
  item.button ||= { label: '', url: '' };
  item.trigger ||= { on: 'delay', value: 30 };
  item.colors ||= {};
  item.fields ||= [];
  item.pages ||= [];
  ctx.top({ title: item.name || 'Popup', back: '#/popups', actions: SAVED_SLOT });
  const saver = autosave(ctx, write);

  const siteColor = (role, fallback) => Object.entries(look.vars).find(([n]) => varRole(n) === role)?.[1] || fallback;
  const tones = (p) => {
    if (p.look === 'light') return ['#ffffff', '#161616', siteColor('accent', '#1d4ed8'), siteColor('accentInk', '#ffffff')];
    if (p.look === 'dark') return ['#161618', '#f4f4f2', siteColor('accent', '#1d4ed8'), siteColor('accentInk', '#ffffff')];
    const own = p.look === 'custom' ? p.colors : {};
    return [own.bg || siteColor('surface', siteColor('bg', '#ffffff')), own.ink || siteColor('ink', '#161616'), own.accent || siteColor('accent', '#1d4ed8'), own.accentInk || siteColor('accentInk', '#ffffff')];
  };

  const preview = () => {
    const p = cleanPopup(item);
    const [bg, ink, accent, onAccent] = tones(p);
    const img = p.image ? imageUrl(kit.cloudinary.cloudName, p.image, { w: 600, h: 314 }) : '';
    const css = `--p-bg:${bg};--p-ink:${ink};--p-accent:${accent};--p-on:${onAccent}`;
    if (isBar(p.layout)) return html`<div class="pop-stage" data-l="${p.layout}" data-css="${css}"><div class="pop-bar">${[p.title, p.text].filter(Boolean).join(' · ') || 'Your message'}${p.button.label ? html` <u>${p.button.label}</u>` : ''} <b>×</b></div></div>`;
    return html`<div class="pop-stage" data-l="${p.layout}" data-css="${css}"><div class="pop-box">
      <b class="pop-x">×</b>
      ${img ? html`<img src="${img}" alt="">` : ''}
      <div class="pop-body">
        ${p.eyebrow ? html`<span class="pop-eyebrow">${p.eyebrow}</span>` : ''}
        ${p.title ? html`<strong class="pop-title">${p.title}</strong>` : ''}
        ${p.text ? html`<span>${p.text}</span>` : ''}
        ${p.code ? html`<span class="pop-code">${p.code}</span>` : ''}
        ${p.countdown ? html`<span class="pop-code">Countdown</span>` : ''}
        ${p.fields.map((f) => html`<span class="pop-input">${FIELDS.find((x) => x.value === f).label}</span>`)}
        ${p.button.label || p.fields.length ? html`<span class="pop-btn">${p.button.label || 'Send'}</span>` : ''}
        ${p.consent ? html`<small>${p.consent}</small>` : ''}
      </div></div></div>`;
  };

  const problems = () => {
    const list = popupProblems([{ ...item, on: true }]);
    return list.length ? html`<ul class="warn-list">${list.map((m) => html`<li>${icon('alert', 16)}<span>${m.replace(/^Popup "[^"]*"( is on but empty\.|:)\s*/, '')}</span></li>`)}</ul>` : '';
  };

  const chips = (name, options, selected) => html`<div class="chips-wrap">${options.map((o) => html`<button type="button" class="chip" data-chip="${name}" data-v="${o.value}" aria-pressed="${selected.includes(o.value)}">${o.label}</button>`)}</div>`;
  const pageOptions = Object.entries(store.pageDefs).map(([value, d]) => ({ value, label: d.label }));

  const draw = () => {
    const restore = keepOpen(page);
    const t = item.trigger.on;
    const bar = isBar(item.layout);
    setHtml(page, html`
      <div class="split">
        <div class="stack">
          <section class="card stack">
            ${textIn('name', 'Name (only you see this)', item.name, { max: 60 })}
            ${toggleIn('on', 'Show it on the website', item.on === true, 'Takes effect when you publish.')}
          </section>
          <section class="card stack"><h2 class="h2">What it says</h2>
            ${bar ? '' : textIn('eyebrow', 'Small line above', item.eyebrow, { max: 40 })}
            ${textIn('title', bar ? 'Bold words' : 'Headline', item.title, { max: 90 })}
            ${textIn('text', 'Message', item.text, { max: 300, area: bar ? 2 : 3 })}
            ${bar ? '' : textIn('code', 'Discount code to copy', item.code, { max: 30 })}
            ${item.type === 'countdown' || item.countdown ? dateTimeIn('countdown', 'Count down to', item.countdown, 'Use a real deadline. A fake one costs you trust.') : ''}
            ${textIn('button.label', 'Button words', item.button.label, { max: 40, placeholder: 'Order now' })}
            ${textIn('button.url', 'Button link', item.button.url, { max: 500, placeholder: '#items', help: 'A page (/shop), a part of this page (#items), https://, tel: or mailto:' })}
            ${bar ? '' : html`<div class="field"><span class="label">Picture</span><div class="row-wrap">
              ${item.image ? html`<img class="thumb" src="${imageUrl(kit.cloudinary.cloudName, item.image, { w: 96, h: 96 })}" alt="">` : ''}
              <button type="button" class="btn btn-sm" data-act="photo">${icon('image', 16)} ${item.image ? 'Change' : 'Add a picture'}</button>
              ${item.image ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="photo-remove">Remove</button>` : ''}
              <span class="tiny muted" data-photo-state role="status"></span></div></div>`}
          </section>
          ${bar ? '' : html`<section class="card stack"><h2 class="h2">Collect contacts</h2>
            <p class="small muted">Leave all off for a popup with only a button. Sign-ups land in your Inbox.</p>
            ${chips('fields', FIELDS, item.fields)}
            ${item.fields.length ? html`${textIn('consent', 'Line under the button', item.consent, { max: 160, placeholder: 'We only use this to contact you. Ask us to stop any time.' })}${textIn('success', 'After they send', item.success, { max: 160, placeholder: 'Thanks. We will be in touch.' })}` : ''}
          </section>`}
          <section class="card stack"><h2 class="h2">When it shows</h2>
            ${selectIn('trigger.on', 'Show it', t, TRIGGERS.filter((x) => x.value !== 'load' || bar))}
            ${t === 'delay' ? textIn('trigger.value', 'Seconds to wait', item.trigger.value, { type: 'number', num: true, help: 'At least 3. 30 or more is kinder.' }) : ''}
            ${t === 'scroll' ? textIn('trigger.value', 'How far down (percent)', item.trigger.value, { type: 'number', num: true, help: 'Between 10 and 90.' }) : ''}
            ${t === 'click' ? textIn('selector', 'Button name', item.selector, { max: 60, placeholder: 'size-guide', help: `Your site maker adds data-popup="${item.selector || 'size-guide'}" to the button that opens it.` }) : ''}
            ${t === 'click' ? '' : selectIn('frequency', 'How often the same person sees it', item.frequency || 'days', FREQUENCY.filter((f) => f.value !== 'always' || bar))}
            ${(item.frequency || 'days') === 'days' && t !== 'click' ? textIn('days', 'Days between', item.days || 7, { type: 'number', num: true }) : ''}
          </section>
          ${moreBox('Look and audience', html`
            ${selectIn('layout', 'Shape', item.layout, LAYOUTS)}
            ${selectIn('look', 'Colours', item.look || 'site', LOOKS)}
            ${item.look === 'custom' ? html`<div class="grid2">${[['colors.bg', 'Background', 0], ['colors.ink', 'Text', 1], ['colors.accent', 'Button', 2], ['colors.accentInk', 'Button text', 3]].map(([k, label, i]) => textIn(k, label, /^#[0-9a-f]{6}$/i.test(item.colors[k.split('.')[1]] || '') ? item.colors[k.split('.')[1]] : /^#[0-9a-f]{6}$/i.test(tones(item)[i]) ? tones(item)[i] : '#888888', { type: 'color' }))}</div>` : ''}
            ${selectIn('device', 'Devices', item.device || 'all', [['all', 'Phones and computers'], ['phone', 'Phones only'], ['computer', 'Computers only']])}
            ${selectIn('audience', 'Who sees it', item.audience || 'all', [['all', 'Everyone'], ['new', 'First-time visitors'], ['returning', 'Returning visitors']])}
            <div class="field"><span class="label">Only on these pages</span>${chips('pages', pageOptions, item.pages)}<p class="help">None picked means every page.</p></div>
            <div class="grid2 grid-1m">${dateTimeIn('from', 'Start on', item.from)}${dateTimeIn('to', 'Stop on', item.to)}</div>`, { id: 'look' })}
          <div class="row-wrap">
            <button type="button" class="btn btn-sm" data-act="own-type">${icon('copyPlus', 16)} Save as my own popup type</button>
            <button type="button" class="btn btn-sm btn-ghost btn-danger" data-act="remove">${icon('trash', 16)} Delete popup</button>
          </div>
        </div>
        <div class="stack split-side">
          <section class="card stack" aria-label="Preview">
            <div data-preview></div>
            <div data-problems></div>
            <button type="button" class="btn" data-act="try">${icon('eye', 18)} Try it on the website</button>
          </section>
        </div>
      </div>`);
    restore();
    repaint();
  };
  const repaint = () => {
    setHtml(page.querySelector('[data-preview]'), preview());
    setHtml(page.querySelector('[data-problems]'), problems());
    ctx.top({ title: item.name || 'Popup', back: '#/popups', actions: SAVED_SLOT });
  };
  draw();

  const reshaping = new Set(['trigger.on', 'layout', 'look', 'frequency']);
  const offModel = bindModel(page, () => item, (key) => {
    if (key === 'layout') {
      if (!isBar(item.layout) && item.trigger.on === 'load') item.trigger.on = 'delay';
      if (!isBar(item.layout) && item.frequency === 'always') item.frequency = 'session';
    }
    saver.touch();
    if (reshaping.has(key)) draw();
    else {
      setHtml(page.querySelector('[data-preview]'), preview());
      setHtml(page.querySelector('[data-problems]'), problems());
    }
  });
  const offChips = on(page, 'click', '[data-chip]', (b) => {
    const list = item[b.dataset.chip];
    const at = list.indexOf(b.dataset.v);
    if (at < 0) list.push(b.dataset.v);
    else list.splice(at, 1);
    if (b.dataset.chip === 'fields' && list.length && !list.includes('email') && !list.includes('phone')) list.push('email');
    saver.touch();
    draw();
  });

  ctx.act({
    photo: async () => {
      const [file] = await pickFile({ accept: 'image/*' });
      if (!file) return;
      const state = page.querySelector('[data-photo-state]');
      const { done, failed } = await uploadPhotos(store, [file], { prep: { maxSide: 1200, targetBytes: 200 * 1024 }, library: false, onState: (_, t) => { if (state) state.textContent = t; } });
      if (failed.length) return toast(failed[0].message, { tone: 'bad' });
      item.image = { ...done[0], alt: item.title || item.name };
      saver.touch();
      draw();
    },
    'photo-remove': () => { item.image = null; saver.touch(); draw(); },
    try: async () => { await saver.flush(); ctx.nav(`#/preview?popup=${item.id}`); },
    'own-type': async () => {
      if (types.length >= POPUP_LIMITS.types) return toast(`You can keep ${POPUP_LIMITS.types} of your own types. Remove one first.`, { tone: 'bad' });
      const name = await askText({ title: 'Save as a popup type', label: 'Name', value: item.name, help: 'It appears under New popup, with this design and these words.' });
      if (!name) return;
      const { id: _id, name: _name, on: _on, from: _from, to: _to, countdown: _count, ...base } = keepable(item);
      types.push({ id: newId(), name: clip(name, 40), base });
      await write();
      toast('Saved. Find it under New popup.');
    },
    remove: async () => {
      if (!(await confirmBox({ title: `Delete ${item.name}?`, body: 'It leaves the website at the next publish.', ok: 'Delete', danger: true }))) return;
      const at = items.indexOf(item);
      if (at < 0) return;
      items.splice(at, 1);
      await write();
      ctx.guard(async () => true);
      ctx.nav('#/popups');
    },
  });
  return () => { offModel(); offChips(); };
}
