import { readFile } from 'node:fs/promises';
import { pagePath, urlOf } from '../shared/experiments.js';
import { beforeHeadEnd } from '../shared/head.js';
import { escHtml } from '../shared/safe.js';

export async function loadTests(contentDir, pages, templates = new Set()) {
  const data = await readFile(new URL('experiments.json', contentDir), 'utf8').then(JSON.parse, () => null);
  const here = new Set(pages);
  const copies = new Map();
  for (const c of Array.isArray(data?.copies) ? data.copies : []) {
    if (pagePath(c?.a) && pagePath(c?.b) && !templates.has(c.a) && !templates.has(c.b)) copies.set(c.b, c.a);
  }
  let run = data?.run && typeof data.run === 'object' ? data.run : null;
  if (run?.type === 'split') {
    const missing = [run.a, run.b].filter((p) => !here.has(p) || templates.has(p));
    if (missing.length) {
      console.warn(`Test "${run.id}" is not running on the website: ${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} missing from the site folder or built once per entry.`);
      run = null;
    }
  }
  return { run, copies };
}

export function addTest({ run, copies }, html, { rel, key, base }) {
  let out = html;
  const original = copies.get(rel);
  if (original) {
    const path = urlOf(original);
    let href = path;
    try { href = new URL(path.slice(1), String(base).replace(/([^/])$/, '$1/')).href; } catch {}
    out = out.replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '');
    out = beforeHeadEnd(out, [`<link rel="canonical" href="${escHtml(href)}">`]);
  }
  if (!run) return out;
  const side = run.type === 'ab' ? (key === run.page ? 'ab' : '') : rel === run.a ? 'a' : rel === run.b ? 'b' : '';
  if (!side || !/<head\b[^>]*>/i.test(out)) return out;
  const tag = `<script src="/site-snippets/kit-ab.js" data-side="${side}" data-test="${escHtml(JSON.stringify(run))}"></script>`;
  return out.replace(/<head\b[^>]*>(\s*<meta\s+charset=[^>]*>)?/i, (m) => `${m}\n${tag}`);
}
