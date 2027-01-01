import { test } from 'node:test';
import assert from 'node:assert/strict';
import { env, docs, reset, post } from './_mock.js';
import track, { resetTrackCache } from '../server/handlers/track.js';
import { PERSONA_LIMITS, cleanPersona, cleanPersonas, personaProblems, personaKey, freeKey, mergeSwaps, applyText } from '../shared/personas.js';
import { prepareContent } from '../shared/publish-check.js';
import { rewriteText, addPersonas } from '../scripts/_site-extras.js';
import { scanHtml } from '../shared/finder.js';
import { buildRules } from '../scripts/rules.js';
import { loadPlan, loadSettings } from '../server/core.js';
import { defaultPlan } from '../shared/plans.js';
import { pages } from '../shared/schema.js';
import kit from '../shared/site.config.js';

const [pageKey, pageDef] = Object.entries(pages)[0];
const [sectionKey, section] = Object.entries(pageDef.sections)[0];
const [fieldKey, field] = Object.entries(section.fields).find(([, f]) => f.type === 'text');
const words = { page: pageKey, section: sectionKey, field: fieldKey, value: 'For students' };
const students = { id: 'students', name: 'Secret audience', on: true, key: 'students', text: [words], swaps: [] };
const segment = (html, text) => scanHtml(html).find((s) => s.text === text);
const swap = (html, text, value) => {
  const s = segment(html, text);
  return { id: `s${value.length}`, page: 'index.html', kind: s.kind, tag: s.tag, attr: s.attr || '', text: s.text, nth: s.nth, value };
};

test('personas: odd saved data is tidied, never thrown', () => {
  for (const junk of [null, 5, 'x', [], {}, { items: 'x' }, { items: [null, 1, 'a', {}, { text: 'x', swaps: 7, key: {} }] }]) {
    assert.doesNotThrow(() => cleanPersonas(junk));
    assert.doesNotThrow(() => personaProblems(junk));
  }
  const p = cleanPersona({ key: 'ALL', text: [{ page: '__proto__', section: 'a', field: 'b', value: 'x' }, words, words, { ...words, field: 'other', value: '' }] });
  assert.equal(p.key, '');
  assert.equal(p.text.length, 1);
  assert.equal(cleanPersonas({ items: Array.from({ length: 20 }, (_, i) => ({ id: `p${i}` })) }).items.length, PERSONA_LIMITS.items);
});

test('personas: link codes are tidy, unique and never the reset word', () => {
  assert.equal(personaKey('  Bulk Buyers & Staff!  '), 'bulk-buyers-staff');
  assert.equal(personaKey('Élèves'), 'eleves');
  assert.equal(freeKey('Students', [{ key: 'students' }, { key: 'students-2' }]), 'students-3');
  assert.equal(freeKey('All', []), 'all-2');
  assert.equal(freeKey('???', []), 'visitors');
  assert.deepEqual(cleanPersonas({ items: [students, { ...students, id: 'two' }] }).items.map((p) => p.key), ['students', '']);
  assert.match(personaProblems({ items: [{ ...students, text: [] }] })[0], /change at least one thing/);
  assert.deepEqual(personaProblems({ items: [{ ...students, on: false, text: [], key: '' }] }), []);
});

test('publish: only switched-on personas go out, without their names, and only real fields', () => {
  const make = (plan, items) => prepareContent({ plan: defaultPlan(plan), personas: { items }, kit });
  const out = make('pro', [{ ...students, text: [words, { ...words, field: 'nothing', value: 'x' }] }, { ...students, id: 'off', key: 'off', on: false }]);
  assert.equal(out.content.personas.length, 1);
  assert.deepEqual(out.content.personas[0].text, { [pageKey]: { [sectionKey]: { [fieldKey]: 'For students' } } });
  assert.doesNotMatch(JSON.stringify(out.content.personas), /Secret audience|nothing/);
  assert.equal(make('growth', [students]).content.personas.length, 0);
  if (field.max) assert.ok(make('pro', [{ ...students, text: [{ ...words, value: 'x'.repeat(field.max + 1) }] }]).errors.some((e) => e.settings === 'personas'));
});

test('website: fixed wording is matched even after Smart finder changed it for everyone', () => {
  const html = '<html><head><title>t</title></head><body><h2>Ask us</h2><p>Come in today</p></body></html>';
  const personas = [{ id: 'students', key: 'students', text: {}, swaps: [swap(html, 'Ask us', 'Student orders'), swap(html, 'Come in today', 'Come after class'), { ...swap(html, 'Ask us', 'x'), id: 'gone', text: 'Not on the page' }], pages: {} }];
  const extras = { finder: [{ ...swap(html, 'Ask us', 'Ask the shop'), id: 'all' }], personas, scanned: {}, missing: [] };
  const out = rewriteText(extras, 'index.html', html);
  assert.match(out, /Ask the shop/);
  assert.doesNotMatch(out, /Student orders/);
  assert.deepEqual(personas[0].pages['index.html'].map((s) => [s.text, s.value]), [['Ask the shop', 'Student orders'], ['Come in today', 'Come after class']]);
  assert.equal(extras.missing.length, 1);
  const tagged = addPersonas(extras, out, 'index.html');
  assert.match(tagged, /data-page="index\.html"/);
  assert.ok(tagged.indexOf('kit-personas.js') < tagged.indexOf('<title>'));
  assert.equal(addPersonas(extras, tagged, 'index.html'), tagged);
  assert.equal(addPersonas({ personas: [] }, out, 'index.html'), out);
});

test('preview: persona wording sits on top of the changes everyone gets', () => {
  const html = '<body><h2>Ask us</h2></body>';
  const everyone = [{ ...swap(html, 'Ask us', 'Ask the shop'), id: 'all' }];
  const merged = mergeSwaps(everyone, [swap(html, 'Ask us', 'Student orders')]);
  assert.deepEqual(merged.map((c) => [c.id, c.value]), [['all', 'Student orders']]);
  assert.equal(everyone[0].value, 'Ask the shop');
  const before = { home: { hero: { a: '1', b: '2' } } };
  assert.deepEqual(applyText(before, [{ page: 'home', section: 'hero', field: 'a', value: 'x' }]), { home: { hero: { a: 'x', b: '2' } } });
  assert.equal(before.home.hero.a, '1');
});

test('server: persona visits are counted only for switched-on personas on a plan that has them', async () => {
  const counted = () => [...docs.entries()].find(([k]) => k.startsWith('insights/'))?.[1]?.ps;
  const hit = (i, a) => track(post({ e: 'ps', i, a }), env);
  const seed = async (plan) => {
    resetTrackCache();
    reset({ 'config/plan': defaultPlan(plan), 'config/settings': {}, 'config/personas': { items: [students, { ...students, id: 'off', key: 'off', on: false }] } });
    await loadPlan(env, { fresh: true });
    await loadSettings(env, { fresh: true });
  };
  await seed('pro');
  await hit('students', 'see');
  await hit('students', 'win');
  await hit('students', 'other');
  await hit('off', 'see');
  await hit('made-up', 'see');
  assert.deepEqual(counted(), { students: { see: 1, win: 1 } });
  await seed('growth');
  await hit('students', 'see');
  assert.equal(counted(), undefined);
});

test('rules: only the owner writes personas, and only on a plan with them', () => {
  const rules = buildRules(kit);
  const block = rules.slice(rules.indexOf('match /config/personas'), rules.indexOf('match /config/personas') + 320);
  assert.match(block, /isOwner\(\)[^;]*has\('personas'\)/);
});
