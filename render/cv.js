import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import PDFDocument from 'pdfkit';
import { BRAND } from './layout.js';

const font = (name) => fileURLToPath(new URL(`fonts/${name}.ttf`, import.meta.url));
const FOREST = '#11422c';
const CLAY = '#a8471b';
const GOLD = '#f5b933';
const INK = '#281e17';
const SOFT = '#5c4c41';

const SECTIONS = [
  ['Summary', 'Professional Summary'],
  ['Experience', 'Experience'],
  ['Projects', 'Projects'],
  ['Skills', 'Skills'],
  ['Development', 'Professional Development'],
  ['Education', 'Education'],
];

export const CV_FILES = [
  { key: 'cv', file: BRAND.cvFile, short: false, plain: false },
  { key: 'cvPlain', file: 'samuel-isola-cv-plain.pdf', short: false, plain: true },
  { key: 'resume', file: 'samuel-isola-resume.pdf', short: true, plain: false },
  { key: 'resumePlain', file: 'samuel-isola-resume-plain.pdf', short: true, plain: true },
];

const str = (v) => (typeof v === 'string' ? v.replace(/₦/g, 'NGN ').replace(/\r/g, '').trim() : '');
const lines = (v) => str(v).split('\n').map((s) => s.trim()).filter(Boolean);

export function cleanRows(list) {
  return (Array.isArray(list) ? list : []).filter((r) => r && typeof r === 'object').map((r) => ({
    section: str(r.section),
    title: str(r.title),
    detail: str(r.detail),
    dates: str(r.dates),
    body: str(r.body),
    link: /^https?:\/\/\S+$/.test(str(r.link)) ? str(r.link) : '',
    short: r.short === true,
  })).filter((r) => r.title);
}

function hrefFor(item) {
  if (/^[^\s@]+@[^\s@]+$/.test(item)) return `mailto:${item}`;
  if (/^\+?[\d ()-]{7,}$/.test(item)) return `tel:${item.replace(/[^\d+]/g, '')}`;
  if (/^https?:\/\//.test(item)) return item;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(item)) return `https://${item}`;
  return '';
}

const showLink = (url) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

function collect(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

function draw(rows, { plain, scale, title }) {
  const margin = plain ? 50 : 46;
  const head = rows.find((r) => r.section === 'Heading') || { title: BRAND.person || title, detail: '', body: '' };
  const doc = new PDFDocument({ size: 'A4', margins: { top: margin - 6, bottom: margin - 10, left: margin, right: margin }, displayTitle: true, lang: 'en', info: { Title: `${head.title} ${title}`, Author: head.title } });
  const done = collect(doc);
  let pages = 1;
  doc.on('pageAdded', () => { pages++; });

  if (!plain) {
    doc.registerFont('regular', font('inter-regular'));
    doc.registerFont('bold', font('inter-semibold'));
    doc.registerFont('display', font('fraunces-semibold'));
    doc.registerFont('italic', font('fraunces-italic'));
  } else {
    doc.registerFont('regular', 'Helvetica');
    doc.registerFont('bold', 'Helvetica-Bold');
    doc.registerFont('display', 'Helvetica-Bold');
    doc.registerFont('italic', 'Helvetica');
  }

  const size = (n) => n * scale;
  const width = doc.page.width - margin * 2;
  const left = margin;
  const colour = (c) => (plain ? '#000000' : c);
  const room = (h) => { if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage(); };
  const write = (text, face, pts, shade, opts = {}) => {
    doc.font(face).fontSize(size(pts)).fillColor(colour(shade)).text(text, left + (opts.indent || 0), doc.y, { width: width - (opts.indent || 0), lineGap: size(1.4), ...opts, indent: 0 });
  };

  write(head.title, 'display', plain ? 17 : 27, FOREST);
  if (head.detail) write(head.detail, 'italic', plain ? 11 : 13, CLAY);
  doc.y += size(3);
  const contacts = lines(head.body);
  if (plain) {
    write(contacts.join(' | '), 'regular', 10, INK);
  } else {
    doc.font('regular').fontSize(size(9));
    const gap = size(14);
    const step = doc.currentLineHeight() + size(3);
    let x = left;
    let y = doc.y;
    for (const item of contacts) {
      const w = doc.widthOfString(item);
      if (x > left && x + w > left + width) { x = left; y += step; }
      doc.fillColor(SOFT).text(item, x, y, { lineBreak: false });
      const url = hrefFor(item);
      if (url) doc.link(x, y, w, doc.currentLineHeight(), url);
      x += w + gap;
    }
    doc.x = left;
    doc.y = y + step + size(3);
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.8).strokeColor(FOREST).stroke();
  }

  for (const [key, label] of SECTIONS) {
    const items = rows.filter((r) => r.section === key);
    if (!items.length) continue;
    doc.y += size(plain ? 9 : 10);
    room(size(52));
    if (plain) {
      write(label.toUpperCase(), 'bold', 11, INK);
    } else {
      doc.rect(left, doc.y + size(4), 16, 2).fill(GOLD);
      write(label.toUpperCase(), 'bold', 8.8, FOREST, { indent: 23, characterSpacing: 1.3 });
    }
    doc.y += size(3);

    for (const item of items) {
      if (key === 'Summary') {
        for (const para of lines(item.body)) write(para, 'regular', 10, INK);
        continue;
      }
      if (key === 'Skills') {
        room(size(30));
        doc.font('bold').fontSize(size(9.6)).fillColor(colour(INK)).text(`${item.title}: `, left, doc.y, { width, continued: true, lineGap: size(1.4) });
        doc.font('regular').text(lines(item.body).join(' '), { lineGap: size(1.4) });
        doc.y += size(1.5);
        continue;
      }
      const body = lines(item.body);
      doc.font('regular').fontSize(size(9.6));
      const needed = size(16) + (item.detail ? size(14) : 0) + body.reduce((n, l) => n + doc.heightOfString(l, { width: width - 12, lineGap: size(1.4) }), 0) + (item.link ? size(13) : 0);
      room(needed);
      if (plain) {
        write(item.title, 'bold', 10.5, INK);
        if (item.detail) write(item.detail, 'regular', 10, INK);
        if (item.dates) write(item.dates, 'regular', 10, INK);
      } else {
        const y = doc.y;
        doc.font('regular').fontSize(size(9));
        const dw = item.dates ? doc.widthOfString(item.dates) : 0;
        if (dw) doc.fillColor(SOFT).text(item.dates, left + width - dw, y + size(1), { lineBreak: false });
        doc.y = y;
        write(item.title, 'bold', 10.4, INK, dw ? { width: width - dw - 12 } : {});
        if (item.detail) write(item.detail, 'italic', 10, SOFT);
      }
      for (const line of body) {
        const bullet = /^[-•]\s+/.test(line);
        const text = line.replace(/^[-•]\s+/, '');
        if (!bullet) { write(text, 'regular', 9.6, INK); continue; }
        doc.font('regular').fontSize(size(9.6));
        room(doc.heightOfString(text, { width: width - 12 }));
        const y = doc.y;
        doc.fillColor(colour(CLAY)).text('•', left + 2, y, { lineBreak: false });
        doc.y = y;
        write(text, 'regular', 9.6, INK, { indent: 12 });
      }
      if (item.link) write(showLink(item.link), 'regular', 8.6, CLAY, { link: item.link });
      doc.y += size(4.5);
    }
  }

  const closing = rows.find((r) => r.section === 'Closing line');
  if (closing && !plain) {
    doc.y += size(10);
    room(size(20));
    write(`“${closing.title}”`, 'italic', 10.5, SOFT, { align: 'center' });
  }

  doc.end();
  return done.then((buffer) => ({ buffer, pages }));
}

export async function renderCv(rows, { short, plain }) {
  const all = cleanRows(rows);
  const picked = short ? all.filter((r) => r.short || r.section === 'Heading') : all;
  const title = short ? 'Resume' : 'CV';
  let out;
  for (const scale of short ? [1, 0.96, 0.92] : [1]) {
    out = await draw(picked, { plain, scale, title });
    if (out.pages === 1) break;
  }
  return out;
}

export async function writeCvFiles(rows, dir) {
  const fallback = JSON.parse(await readFile(new URL('cv-default.json', import.meta.url), 'utf8'));
  const source = cleanRows(rows).some((r) => r.section === 'Heading') ? rows : fallback;
  await mkdir(dir, { recursive: true });
  const report = [];
  for (const f of CV_FILES) {
    const { buffer, pages } = await renderCv(source, f);
    await writeFile(new URL(encodeURIComponent(f.file), dir), buffer);
    if (f.key === 'cv') await writeFile(new URL(encodeURIComponent(f.file.toLowerCase()), dir), buffer);
    report.push(`${f.key} ${pages}p`);
  }
  return { report, fromAdmin: source === rows };
}
