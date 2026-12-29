import { html, setHtml, $, $$ } from './dom.js';
import { icon } from './icons.js';
import { dialog } from './ui.js';
import { PAGES, GROUPS } from './registry.js';

let open = false;

export async function openPalette({ access, actions = [] }) {
  if (open || document.querySelector('dialog[open]')) return;
  open = true;
  const groupName = Object.fromEntries(GROUPS.map(([g, label]) => [g, label]));
  const items = [
    ...PAGES.filter((p) => !p.hidden && access.status(p) !== 'hidden').map((p) => ({
      label: p.title,
      icon: p.icon,
      hint: access.status(p) === 'locked' ? 'Locked' : groupName[p.group] || '',
      text: `${p.title} ${p.words || ''}`.toLowerCase(),
      run: () => { location.hash = `#/${p.id}`; },
    })),
    ...actions.map((a) => ({ ...a, hint: 'Action', text: `${a.label} ${a.words || ''}`.toLowerCase() })),
  ];
  let found = items;
  let at = 0;

  const run = await dialog(html`
    <h2 class="sr-only">Find a page or action</h2>
    <input type="search" class="input" data-q placeholder="Find a page, like colours or popup" autocomplete="off" aria-label="Find a page or action" role="combobox" aria-expanded="true" aria-controls="palette-list">
    <div class="palette-list" id="palette-list" role="listbox"></div>
    <p class="tiny muted">Arrow keys to move, Enter to open, Esc to close.</p>`, {
    label: 'Find a page or action',
    onMount(d, done) {
      d.classList.add('palette');
      const q = $('[data-q]', d);
      const list = $('.palette-list', d);
      const draw = () => {
        setHtml(list, found.length ? html`${found.map((it, i) => html`
          <button type="button" class="li" role="option" id="pal-${i}" data-i="${i}" aria-selected="${i === at ? 'true' : 'false'}" tabindex="-1">
            ${icon(it.icon, 18)}<span class="li-main"><span class="li-title">${it.label}</span></span><span class="tiny muted">${it.hint}</span></button>`)}`
          : html`<p class="small muted pad">Nothing matches. Try another word.</p>`);
        q.setAttribute('aria-activedescendant', found.length ? `pal-${at}` : '');
        $$('[data-i]', list)[at]?.scrollIntoView({ block: 'nearest' });
      };
      q.addEventListener('input', () => {
        const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
        found = items.filter((it) => words.every((w) => it.text.includes(w)));
        at = 0;
        draw();
      });
      q.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (found.length) at = (at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
          draw();
        }
        if (e.key === 'Enter') { e.preventDefault(); if (found[at]) done(String(found.indexOf(found[at]))); }
      });
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-i]');
        if (b) done(b.dataset.i);
      });
      draw();
      q.focus();
    },
  });
  open = false;
  if (typeof run === 'string' && run !== '') found[Number(run)]?.run();
}
