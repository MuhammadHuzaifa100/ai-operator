// Render the sample documents in scripts/sample-content.ts into real PDFs in /samples.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { MAIN_SAMPLES, type PdfSample } from './sample-content';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 56;
const MAX_W = PAGE_W - MARGIN * 2;

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

export async function renderSamplePdf(sample: PdfSample): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.1, 0.12);
  const muted = rgb(0.42, 0.42, 0.48);

  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
  };
  const draw = (text: string, font: PDFFont, size: number, color = ink, indent = 0) => {
    if (y < MARGIN + 30) newPage();
    page.drawText(text, { x: MARGIN + indent, y, size, font, color });
    y -= size * 1.42;
  };

  // Header (first page only)
  draw(sample.title, bold, 19);
  if (sample.subtitle) draw(sample.subtitle, regular, 9.5, muted);
  y -= 6;

  for (let pi = 0; pi < sample.pages.length; pi++) {
    if (pi > 0) newPage();
    for (const raw of sample.pages[pi].lines) {
      const line = raw.length > 120 ? raw.slice(0, 120) : raw; // keep lines from wrapping in odd places
      if (line.trim() === '') {
        y -= 8;
        continue;
      }
      if (line.startsWith('## ')) {
        y -= 6;
        draw(line.slice(3).trim(), bold, 11.5);
        y -= 2;
        continue;
      }
      const isBullet = line.startsWith('- ');
      const body = isBullet ? line.slice(2).trim() : line;
      const indent = isBullet ? 10 : 0;
      const prefix = isBullet ? '- ' : '';
      const wrapped = wrapText(body, regular, 10.5, MAX_W - 10);
      wrapped.forEach((wl, i) => draw((i === 0 ? prefix : '  ') + wl, regular, 10.5, ink, indent));
    }
  }
  return doc.save();
}

export async function makeAllSamples(): Promise<string[]> {
  const outDir = path.join(process.cwd(), 'samples');
  fs.mkdirSync(outDir, { recursive: true });
  const written: string[] = [];
  for (const sample of MAIN_SAMPLES) {
    const bytes = await renderSamplePdf(sample);
    const full = path.join(outDir, sample.file);
    fs.writeFileSync(full, bytes);
    written.push(full);
  }
  return written;
}

if (import.meta.main) {
  const files = await makeAllSamples();
  console.log('Wrote sample PDFs:');
  for (const f of files) console.log(' -', path.relative(process.cwd(), f));
}
