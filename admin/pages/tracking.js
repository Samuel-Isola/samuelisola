import { html } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { sectionForm } from '../core/section-form.js';
import { PLATFORMS } from '../../shared/tracking.js';

const good = (spec, v) => typeof v === 'string' && v !== '' && new RegExp(spec.pattern).test(v);

export default function trackingPage(page, ctx) {
  const { store } = ctx;
  const on = (v) => Object.entries(PLATFORMS).filter(([k, p]) => good(p.id, v[`${k}.id`]));
  const CONSENT_ONLY = ['consentText', 'accept', 'decline', 'privacyUrl'].map((f) => `options.${f}`);

  const live = {
    status: (v) => {
      const list = on(v);
      if (!list.length) return html`<p class="small muted row">${icon('info', 16)}<span>Nothing is connected yet. Open a tool below and paste its ID.</span></p>`;
      const ads = list.some(([, p]) => p.group === 'ads');
      return html`<div class="stack-sm">
        <p class="small row">${icon('checkCircle', 16)}<span>${list.length} connected: ${list.map(([, p]) => p.label.split(' (')[0]).join(', ')}.</span></p>
        ${v['gtm.id'] && v['ga4.id'] && good(PLATFORMS.gtm.id, v['gtm.id']) && good(PLATFORMS.ga4.id, v['ga4.id']) ? html`<p class="small row warn-text">${icon('alert', 16)}<span>Google Tag Manager and Google Analytics are both on. If Analytics already runs inside Tag Manager, clear the Analytics ID so visits are not counted twice.</span></p>` : ''}
        ${ads && !v['options.consent'] ? html`<p class="small row warn-text">${icon('alert', 16)}<span>You have ad tools on and no cookie banner. If people from the UK or the EU visit, switch on “Ask visitors before tracking” at the bottom.</span></p>` : ''}
      </div>`;
    },
  };
  for (const [key, p] of Object.entries(PLATFORMS)) {
    live[`fold-${key}`] = (v) => (good(p.id, v[`${key}.id`]) ? 'Connected' : 'Not connected');
  }

  const form = sectionForm(page, ctx, {
    def: store.trackingDef,
    doc: store.tracking,
    title: 'Tracking and ads',
    intro: 'Connect the tools that count visits and ad results. Pick a tool, paste its ID (or its whole code snippet, we pick the ID out), and it is added to every page. Trackers stay off in a browser that is signed in here, so your own visits are not counted; test in a private window. Changes go live the next time you publish.',
    save: (p) => store.saveConfig('tracking', p),
    hidden: (p, v) => CONSENT_ONLY.includes(p) && !v['options.consent'],
    top: html`<section class="card stack-sm narrow" aria-live="polite"><div data-live="status"></div></section>`,
    live,
  });
  return form.cleanup;
}
