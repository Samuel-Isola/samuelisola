import { html, setHtml } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { autosave, bindModel, SAVED_SLOT, textIn, selectIn, toggleIn, monthDayIn } from '../core/model.js';
import { dayKey } from '../core/format.js';
import { SEASONS, EFFECTS, cleanSeason, publicSeasons, seasonActive } from '../../shared/design.js';

const MODES = [['off', 'Off'], ['dates', 'On between two dates, every year'], ['now', 'On from now until I switch it off']];
const short = (md) => (md ? new Date(`2000-${md}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

export default async function seasons(page, ctx) {
  const { store } = ctx;
  const saved = await store.doc('seasons', { fresh: true });
  if (!ctx.alive) return;
  const list = {};
  for (const key of Object.keys(SEASONS)) list[key] = cleanSeason(key, saved.list?.[key] || {});
  ctx.top({ title: 'Seasonal looks', actions: SAVED_SLOT });
  const saver = autosave(ctx, () => store.saveDoc('seasons', { list: Object.fromEntries(Object.entries(list).map(([k, s]) => [k, cleanSeason(k, s)])) }));

  const status = (s) => {
    if (s.mode === 'now') return html`<span class="pill s-live">On</span>`;
    if (s.mode === 'dates') return s.from && s.to ? html`<span class="pill s-ready">${short(s.from)} to ${short(s.to)}</span>` : html`<span class="pill s-sold">Needs dates</span>`;
    return html`<span class="pill plain">Off</span>`;
  };
  const today = () => {
    const active = seasonActive(publicSeasons({ list }), dayKey(Date.now()).slice(5));
    return active
      ? html`<div class="notice notice-ok">${icon('sparkle', 18)}<span><strong>${SEASONS[active.key].label}</strong> shows on the website today, once you have published.</span></div>`
      : html`<div class="notice notice-info">${icon('calendar', 18)}<span>No seasonal look today. Your website shows as usual.</span></div>`;
  };

  const card = (key) => {
    const b = SEASONS[key];
    const s = list[key];
    return html`<details class="card more season" data-more="${key}">
      <summary><span class="season-dot" data-css="--sw:${b.ribbon};--sw2:${b.accent}" aria-hidden="true"></span><span class="h3 grow">${b.label}</span><span data-status="${key}">${status(s)}</span></summary>
      <div class="stack">
        ${selectIn(`${key}.mode`, 'Show it', s.mode, MODES)}
        <div class="grid2" data-dates="${key}" ${s.mode === 'dates' ? '' : 'hidden'}>${monthDayIn(`${key}.from`, 'From', s.from)}${monthDayIn(`${key}.to`, 'Until', s.to)}</div>
        ${b.from ? '' : html`<p class="tiny muted">This date moves every year, so set it each time.</p>`}
        ${textIn(`${key}.message`, 'Message on the strip', s.message, { max: 90, help: 'Leave empty for no strip.' })}
        ${selectIn(`${key}.effect`, 'Animation', s.effect, EFFECTS)}
        ${toggleIn(`${key}.colors`, "Use the season's button colour", s.colors, 'Turn off to keep your own colours and only add the strip.')}
        <div><a class="btn btn-sm" href="#/preview?season=${key}">${icon('eye', 16)} See it</a></div>
      </div>
    </details>`;
  };

  setHtml(page, html`
    <p class="small muted">Dress the website for a season. Set the dates once and publish: it switches itself on and off. Your normal design is never changed.</p>
    <div data-today></div>
    <div class="stack-sm" data-list>${Object.keys(SEASONS).map(card)}</div>`);
  const refresh = () => {
    setHtml(page.querySelector('[data-today]'), today());
    for (const key of Object.keys(SEASONS)) {
      setHtml(page.querySelector(`[data-status="${key}"]`), status(list[key]));
      page.querySelector(`[data-dates="${key}"]`).hidden = list[key].mode !== 'dates';
    }
  };
  refresh();
  const off = bindModel(page, () => list, () => { saver.touch(); refresh(); });
  return off;
}
