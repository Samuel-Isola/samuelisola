import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { PLATFORMS, trackingDef, cleanCode, publicTags, tagsPrelude, activeLabels } from '../shared/tracking.js';
import { injectTags } from '../shared/head.js';
import { adminManifest, appIcons, brandAdminHtml, shortName } from '../shared/pwa.js';
import { buildRules } from '../scripts/rules.js';
import { validateSections } from '../shared/checks.js';

const field = (key, part = 'id') => trackingDef.sections[key].fields[part];

test('tracking: a pasted snippet is cut down to the ID, for every platform', () => {
  const cases = [
    ['ga4', 'id', `<script async src="https://www.googletagmanager.com/gtag/js?id=G-AB12CD34EF"></script><script>gtag('config', 'G-AB12CD34EF');</script>`, 'G-AB12CD34EF'],
    ['gtm', 'id', `})(window,document,'script','dataLayer','GTM-AB12CDE');`, 'GTM-AB12CDE'],
    ['clarity', 'id', `})(window, document, "clarity", "script", "k2abc3d4ef");`, 'k2abc3d4ef'],
    ['hubspot', 'id', `<script type="text/javascript" id="hs-script-loader" async defer src="//js.hs-scripts.com/12345678.js"></script>`, '12345678'],
    ['meta', 'id', `fbq('init', '123456789012345'); fbq('track', 'PageView');`, '123456789012345'],
    ['tiktok', 'id', `ttq.load('C4ABCDEFGH1234567890'); ttq.page();`, 'C4ABCDEFGH1234567890'],
    ['gads', 'id', `gtag('config', 'AW-123456789');`, 'AW-123456789'],
    ['gads', 'lead', `gtag('event', 'conversion', {'send_to': 'AW-123456789/AbC-D_efG-h12'});`, 'AbC-D_efG-h12'],
    ['linkedin', 'id', `_linkedin_partner_id = "1234567"; window._linkedin_data_partner_ids`, '1234567'],
    ['linkedin', 'lead', `window.lintrk('track', { conversion_id: 12345678 });`, '12345678'],
    ['x', 'id', `twq('config','o1abc');`, 'o1abc'],
    ['x', 'lead', `twq('event', 'tw-o1abc-o1xyz', {});`, 'tw-o1abc-o1xyz'],
    ['snap', 'id', `snaptr('init', '1A2B3C4D-5E6F-7A8B-9C0D-1E2F3A4B5C6D', {`, '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d'],
    ['pinterest', 'id', `pintrk('load', '2612345678901'); pintrk('page');`, '2612345678901'],
  ];
  for (const [key, part, raw, want] of cases) assert.equal(cleanCode(field(key, part), raw), want, `${key}.${part}`);
});

test('tracking: a plain ID is tidied (case, spaces) and nonsense is kept so the form can say what is wrong', () => {
  assert.equal(cleanCode(field('ga4'), '  g-ab12cd34ef '), 'G-AB12CD34EF');
  assert.equal(cleanCode(field('gtm'), 'gtm-ab12cde'), 'GTM-AB12CDE');
  assert.equal(cleanCode(field('meta'), ' 1234 5678 9012 345 '), '123456789012345');
  assert.equal(cleanCode(field('ga4'), ''), '');
  const problems = validateSections({ sections: { ga4: { label: 'GA4', fields: { id: field('ga4') } } } }, { ga4: { id: 'hello' } });
  assert.equal(problems.length, 1);
  assert.match(problems[0].message, /Measurement ID/);
});

test('tracking: only valid IDs reach the site, and nothing is added when nothing is connected', () => {
  assert.equal(publicTags({}), null);
  assert.equal(publicTags({ ga4: { id: 'nope' }, options: { consent: true } }), null);
  const t = publicTags({
    ga4: { id: 'G-AB12CD34EF' }, meta: { id: '123456789012345' }, hubspot: { id: '12345678', eu: true },
    gads: { id: 'AW-123456789', lead: 'bad lead!' }, linkedin: { id: '1234567', lead: '12345678' },
    options: { tapsAsLeads: false, consent: true, privacyUrl: 'javascript:alert(1)' },
  }, { insights: false });
  assert.equal(t.ga4, 'G-AB12CD34EF');
  assert.equal(t.meta, '123456789012345');
  assert.deepEqual(t.hubspot, { id: '12345678', eu: true });
  assert.deepEqual(t.gads, { id: 'AW-123456789' });
  assert.deepEqual(t.linkedin, { id: '1234567', lead: '12345678' });
  assert.equal(t.tapsAsLeads, false);
  assert.equal(t.insights, false);
  assert.equal(t.consent.privacyUrl, undefined, 'only web links and site paths are allowed in the banner');
  assert.equal(publicTags({ ga4: { id: 'G-AB12CD34EF' }, options: { consent: true, privacyUrl: '/privacy' } }).consent.privacyUrl, '/privacy');
  assert.equal(publicTags({ ga4: { id: 'G-AB12CD34EF' }, options: { consent: true, privacyUrl: ' https://x.com/p ' } }).consent.privacyUrl, 'https://x.com/p');
  assert.equal(publicTags({ ga4: { id: 'G-AB12CD34EF' } }).consent, undefined);
  assert.deepEqual(activeLabels({ ga4: { id: 'G-AB12CD34EF' }, meta: { id: 'x' } }), ['Google Analytics 4']);
});

test('tracking: the config file cannot be broken out of with text from the settings', () => {
  const js = tagsPrelude({ consent: { text: '</script><script>alert(1)</script> ' } });
  assert.ok(!js.includes('<'));
  assert.doesNotThrow(() => vm.runInNewContext(js, { window: {} }));
});

test('tracking: the scripts go in once, at the top of the head, and are never doubled', () => {
  const page = '<!doctype html><html><head><meta charset="utf-8"><script src="/site-snippets/kit-track.js" defer></script></head><body></body></html>';
  const once = injectTags(page);
  assert.ok(once.indexOf('kit-tags-config.js') < once.indexOf('kit-tags.js') && once.indexOf('kit-tags.js') < once.indexOf('kit-track.js'));
  assert.equal(injectTags(once), once);
  assert.equal(once.match(/kit-tags-config\.js/g).length, 1);
  const manual = page.replace('</head>', '<script src="/site-snippets/kit-tags.js" defer></script></head>');
  const fixed = injectTags(manual);
  assert.equal(fixed.match(/site-snippets\/kit-tags\.js/g).length, 1);
  assert.ok(fixed.includes('kit-tags-config.js'));
  assert.equal(injectTags('<p>no head</p>'), '<p>no head</p>');
  assert.match(injectTags('<HEAD lang="x"><title>t</title></HEAD>'), /<HEAD lang="x">\n<script src="\/kit-tags-config\.js"/);
});

test('rules: tracking settings are owner-only and every ID must match its pattern', () => {
  const rules = buildRules();
  assert.match(rules, /match \/config\/tracking \{\s+allow read: if isOwner\(\);\s+allow create, update: if isOwner\(\) && !paused\(\) && has\('tracking'\)/);
  for (const [key, p] of Object.entries(PLATFORMS)) assert.ok(rules.includes(`d.${key}.id.matches(`), `${key} id is checked`);
  assert.match(rules, /d\.gads\.lead\.matches\(/);
  assert.equal(rules.includes('\\b'), false, 'no regex feature the rules language lacks');
});

const fakeEnv = (config, { stored } = {}) => {
  const scripts = [];
  const added = [];
  const store = new Map(stored ? [['kit:consent', stored]] : []);
  const make = (tag) => ({
    tag, style: {}, children: [], attrs: {}, listeners: {}, removed: false,
    setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); }, remove() { this.removed = true; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
  });
  const sandbox = {
    KIT_TAGS: config,
    document: {
      body: { appendChild: (el) => added.push(el) },
      head: { appendChild: (s) => scripts.push(s.src) },
      getElementById: (id) => added.find((e) => e.id === id && !e.removed) || null,
      createElement: make, addEventListener() {},
    },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    location: { reload() { sandbox.reloaded = true; } },
    encodeURIComponent, Date, Array, Number, console,
  };
  sandbox.window = sandbox;
  return { sandbox, scripts, added, store };
};
const code = await readFile(new URL('../site-snippets/kit-tags.js', import.meta.url), 'utf8');
const run = (config, opts) => { const e = fakeEnv(config, opts); vm.runInNewContext(code, e.sandbox); return e; };
const buttons = (e) => e.added[0].children[1].children;

test('tags: with no config the page is untouched', () => {
  const e = run(undefined);
  assert.equal(e.sandbox.kitTags, undefined);
  assert.equal(e.scripts.length, 0);
});

test('tags: without a cookie banner everything starts straight away and leads reach each platform', () => {
  const e = run({ ga4: 'G-AB12CD34EF', gads: { id: 'AW-123456789', lead: 'AbC-D_efG-h12' }, meta: '123456789012345', tiktok: 'C4ABCDEFGH1234567890', linkedin: { id: '1234567', lead: '12345678' }, x: { id: 'o1abc', lead: 'tw-o1abc-o1xyz' }, snap: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', pinterest: '2612345678901', clarity: 'k2abc3d4ef', gtm: 'GTM-AB12CDE', hubspot: { id: '12345678', eu: true }, tapsAsLeads: true });
  const w = e.sandbox;
  assert.ok(e.scripts.some((s) => s.includes('googletagmanager.com/gtag/js?id=G-AB12CD34EF')));
  assert.ok(e.scripts.some((s) => s.includes('gtm.js?id=GTM-AB12CDE')));
  assert.ok(e.scripts.some((s) => s.includes('js-eu1.hs-scripts.com/12345678.js')));
  for (const host of ['connect.facebook.net', 'analytics.tiktok.com', 'snap.licdn.com', 'static.ads-twitter.com', 'sc-static.net', 's.pinimg.com', 'clarity.ms']) assert.ok(e.scripts.some((s) => s.includes(host)), host);

  const sent = [];
  w.gtag = (...a) => sent.push(['gtag', ...a]);
  w.fbq = (...a) => sent.push(['fbq', ...a]);
  w.ttq = { track: (...a) => sent.push(['ttq', ...a]) };
  w.lintrk = (...a) => sent.push(['lintrk', ...a]);
  w.twq = (...a) => sent.push(['twq', ...a]);
  w.snaptr = (...a) => sent.push(['snaptr', ...a]);
  w.pintrk = (...a) => sent.push(['pintrk', ...a]);
  w.clarity = (...a) => sent.push(['clarity', ...a]);
  w.kitTags.send('lead', { type: 'order' });
  const names = sent.map((s) => s.join('|'));
  assert.ok(names.some((n) => n.startsWith('gtag|event|generate_lead')));
  assert.ok(names.includes('gtag|event|conversion|[object Object]') || sent.some((s) => s[0] === 'gtag' && s[2] === 'conversion' && s[3].send_to === 'AW-123456789/AbC-D_efG-h12'));
  assert.ok(sent.some((s) => s[0] === 'fbq' && s[2] === 'Lead'));
  assert.ok(sent.some((s) => s[0] === 'ttq' && s[1] === 'SubmitForm'));
  assert.ok(sent.some((s) => s[0] === 'lintrk' && s[2].conversion_id === 12345678));
  assert.ok(sent.some((s) => s[0] === 'twq' && s[2] === 'tw-o1abc-o1xyz'));
  assert.ok(sent.some((s) => s[0] === 'snaptr' && s[2] === 'SIGN_UP'));
  assert.ok(sent.some((s) => s[0] === 'pintrk' && s[2] === 'lead'));
  assert.ok(w.dataLayer.some((d) => d.event === 'kit_lead'));
});

test('tags: a tap on WhatsApp counts as a lead only when the owner wants it to', () => {
  const sent = [];
  for (const taps of [true, false]) {
    sent.length = 0;
    const e = run({ gads: { id: 'AW-123456789', lead: 'AbC-D_efG-h12' }, meta: '123456789012345', tapsAsLeads: taps });
    e.sandbox.gtag = (...a) => sent.push(['gtag', ...a]);
    e.sandbox.fbq = (...a) => sent.push(['fbq', ...a]);
    e.sandbox.kitTags.send('contact', { method: 'whatsapp' });
    assert.equal(sent.some((s) => s[0] === 'gtag' && s[2] === 'conversion'), taps);
    assert.ok(sent.some((s) => s[0] === 'fbq' && s[2] === 'Contact'), 'Meta always gets a Contact event');
  }
});

test('tags: with the banner on, nothing runs until the visitor accepts, and a refusal keeps it that way', () => {
  const config = { ga4: 'G-AB12CD34EF', meta: '123456789012345', consent: { text: 'Cookies?', accept: 'Accept', decline: 'No thanks', privacyUrl: '/privacy' } };
  const e = run(config);
  assert.equal(e.scripts.length, 0, 'no tracker is loaded before a choice');
  assert.equal(e.added.length, 1);
  assert.equal(e.added[0].children[0].children.at(-1).href, '/privacy');
  e.sandbox.kitTags.send('lead');
  assert.equal(e.sandbox.dataLayer, undefined, 'events before consent are dropped');
  const [accept] = buttons(e);
  accept.listeners.click();
  assert.equal(e.store.get('kit:consent'), 'yes');
  assert.ok(e.added[0].removed);
  assert.ok(e.scripts.some((s) => s.includes('googletagmanager.com')));

  const declined = run(config);
  buttons(declined)[1].listeners.click();
  assert.equal(declined.store.get('kit:consent'), 'no');
  assert.equal(declined.scripts.length, 0);
  assert.equal(declined.sandbox.reloaded, undefined);

  assert.ok(run(config, { stored: 'yes' }).scripts.length > 0);
  const refused = run(config, { stored: 'no' });
  assert.equal(refused.scripts.length, 0);
  assert.equal(refused.added.length, 0, 'a refusal is remembered and the banner stays away');
  refused.sandbox.kitTags.consent();
  assert.equal(refused.added.length, 1, 'the privacy link can bring the banner back');
});

test('tags: the banner text is shown as text, never as markup', () => {
  const e = run({ ga4: 'G-AB12CD34EF', consent: { text: '<img src=x onerror=alert(1)>', accept: 'Accept', decline: 'No' } });
  assert.equal(e.added[0].children[0].textContent.startsWith('<img'), true);
  assert.equal(e.added[0].children[0].innerHTML, undefined);
});

test('app: the admin installs under the client\'s own name and icon', () => {
  assert.equal(shortName('Perfect Fit'), 'Perfect Fit');
  assert.equal(shortName('Divine Grace and Mercy International Schools'), 'Divine');
  assert.equal(shortName('Extraordinarilylongwordedbrand'), 'Admin');
  const m = adminManifest({ name: 'Perfect Fit', language: 'en-NG', icons: appIcons({ id: 'site/fav' }, 'democloud') });
  assert.equal(m.name, 'Perfect Fit admin');
  assert.equal(m.display, 'standalone');
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  assert.match(m.icons[0].src, /^https:\/\/res\.cloudinary\.com\/democloud\//);
  assert.equal(appIcons(null).any192, 'icons/icon-192.png');
  assert.equal(appIcons({ src: 'favicon.png' }).any192, '/favicon.png');
  assert.equal(appIcons({ id: 'x' }, '').any192, 'icons/icon-192.png', 'no Cloudinary name means the kit icon is kept');
  const html = '<meta name="apple-mobile-web-app-title" content="Admin"><link rel="icon" type="image/png" sizes="192x192" href="./icons/icon-192.png"><link rel="apple-touch-icon" href="./icons/apple-touch-icon.png">';
  const branded = brandAdminHtml(html, { name: 'Fit "Pro"', icons: appIcons({ id: 'site/fav' }, 'democloud') });
  assert.match(branded, /content="Fit &quot;Pro&quot;"/);
  assert.match(branded, /rel="apple-touch-icon" href="https:\/\/res\.cloudinary\.com\/democloud/);
  assert.match(branded, /rel="icon" type="image\/png" sizes="192x192" href="https:\/\/res\.cloudinary\.com/);
});

test('rules: a plan document saved before a feature existed still gets that feature from its tier', () => {
  const rules = buildRules();
  assert.match(rules, /function tierRank\(\)/);
  assert.match(rules, /plan\(\)\.get\('features', \{\}\)\.get\(f, tierRank\(\) >= \{[^}]*'tracking': 0[^}]*'crm': 1[^}]*\}\.get\(f, 2\)\) == true/);
});
