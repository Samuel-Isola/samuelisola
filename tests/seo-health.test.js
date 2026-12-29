import test from 'node:test';
import assert from 'node:assert/strict';
import { seoHealth } from '../shared/seo-health.js';

const pageDefs = { home: { label: 'Home' }, faq: { label: 'FAQs' } };

test('search health flags the big gaps first', () => {
  const r = seoHealth({ settings: { name: 'Shop', url: '' }, pageDefs });
  assert.equal(r.checks[0].level, 'bad');
  assert.ok(r.checks.some((c) => c.text.includes('no site description')));
  assert.ok(r.passed < r.total);
});

test('search health passes a complete set up and catches a hidden home page', () => {
  const full = {
    seo: {
      site: { title: 'Corporate wear in Ilorin | Perfect Fit', description: 'Shirts, gowns and uniforms made to measure in Ilorin, with delivery across Kwara State and fittings by appointment.' },
      images: { share: { id: 'a' }, favicon: { id: 'b' } },
      p_faq: { title: 'Common questions | Perfect Fit' },
    },
    settings: { name: 'Perfect Fit', url: 'https://perfectfit.example.com' },
    site: { contact: { phone: '2348000000000' }, business: { address: 'Tanke, Ilorin' } },
    pageDefs,
    media: [{ alt: 'Blue shirt' }],
  };
  const good = seoHealth(full);
  assert.equal(good.passed, good.total);
  const hidden = seoHealth({ ...full, meta: { pages: { home: { noindex: true } } } });
  assert.equal(hidden.checks[0].level, 'bad');
  assert.match(hidden.checks[0].text, /Hidden from search engines: Home/);
});
