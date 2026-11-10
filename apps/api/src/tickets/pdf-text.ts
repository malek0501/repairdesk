import bidiFactory from 'bidi-js';

/**
 * Right-to-left aware text drawing for pdfkit (Arabic mixed with French/English/digits on the same line).
 *
 * pdfkit + fontkit already join Arabic letters and lay out a SINGLE-direction run correctly. What it does not do
 * is the Unicode bidirectional algorithm: where each Arabic/Latin/number run goes in a mixed line, and where to
 * break lines. This module does that part: it splits a logical line into directional runs (via bidi-js), puts the
 * runs in visual order, measures them, and draws each run on its own with the right font.
 */

const bidi = bidiFactory();

// Invisible direction marks (LRM, RLM, ALM, embeddings, isolates). They take part in ordering the text, but are never
// drawn: the font has no glyph for them, so they would show up as empty boxes.
const INVISIBLE = /[‎‏؜‪-‮⁦-⁩]/g;

/** Keeps a number or code readable left-to-right inside right-to-left text (e.g. the "+" of a phone number stays on the left). */
export const isolateLtr = (text: string) => `⁦${text}⁩`;

export type Direction = 'ltr' | 'rtl';
export interface Span {
  text: string;
  bold?: boolean;
}
export interface Run {
  text: string;
  rtl: boolean;
  bold: boolean;
}

export interface Fonts {
  regular: string;
  bold: string;
}

/**
 * Splits styled text (logical order) into directional runs and returns them in VISUAL left-to-right order
 * (Unicode UAX #9, rule L2, applied at run level).
 */
export function visualRuns(spans: Span[], base: Direction): Run[] {
  const text = spans.map((s) => s.text).join('');
  if (!text) return [];
  // style of every character, so runs can also be split where the font changes
  const boldAt: boolean[] = [];
  for (const s of spans) for (let i = 0; i < s.text.length; i++) boldAt.push(Boolean(s.bold));

  const { levels } = bidi.getEmbeddingLevels(text, base);
  const runs: Array<{ text: string; level: number; bold: boolean }> = [];
  let start = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || levels[i] !== levels[start] || boldAt[i] !== boldAt[start]) {
      runs.push({ text: text.slice(start, i), level: levels[start], bold: boldAt[start] });
      start = i;
    }
  }

  // L2: from the highest level down to the lowest odd level, reverse every maximal sequence of runs at that level or higher
  const maxLevel = Math.max(...runs.map((r) => r.level));
  const odd = runs.map((r) => r.level).filter((l) => l % 2 === 1);
  const minOdd = odd.length ? Math.min(...odd) : maxLevel + 1;
  for (let level = maxLevel; level >= minOdd; level--) {
    for (let i = 0; i < runs.length; i++) {
      if (runs[i].level < level) continue;
      let j = i;
      while (j + 1 < runs.length && runs[j + 1].level >= level) j++;
      const slice = runs.slice(i, j + 1).reverse();
      runs.splice(i, slice.length, ...slice);
      i = j;
    }
  }
  return runs.map((r) => ({ text: r.text.replace(INVISIBLE, ''), rtl: r.level % 2 === 1, bold: r.bold })).filter((r) => r.text !== '');
}

type Doc = PDFKit.PDFDocument;

function width(doc: Doc, fonts: Fonts, size: number, text: string, bold = false) {
  return doc.font(bold ? fonts.bold : fonts.regular).fontSize(size).widthOfString(text.replace(INVISIBLE, ''));
}

/** Greedy word wrap using the real font metrics. Words longer than the line are broken by character. */
export function wrap(doc: Doc, fonts: Fonts, size: number, text: string, maxWidth: number, bold = false): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (width(doc, fonts, size, candidate, bold) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      let rest = word;
      while (width(doc, fonts, size, rest, bold) > maxWidth && rest.length > 1) {
        let n = rest.length - 1;
        while (n > 1 && width(doc, fonts, size, rest.slice(0, n), bold) > maxWidth) n--;
        lines.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines.length ? lines : [''];
}

/** Shortens text with an ellipsis so it fits on one line. */
export function ellipsize(doc: Doc, fonts: Fonts, size: number, text: string, maxWidth: number, bold = false): string {
  if (width(doc, fonts, size, text, bold) <= maxWidth) return text;
  let n = text.length;
  while (n > 1 && width(doc, fonts, size, text.slice(0, n) + '…', bold) > maxWidth) n--;
  return text.slice(0, n).trimEnd() + '…';
}

export interface LineOptions {
  x: number;
  y: number;
  width: number;
  size: number;
  fonts: Fonts;
  base: Direction;
  /** 'start' = left edge for LTR paragraphs, right edge for RTL ones. */
  align?: 'start' | 'center' | 'end';
  color?: string;
}

/**
 * Draws ONE line of styled text (already short enough to fit `width`). Returns the line height used.
 * Each WORD is drawn on its own (the shaping engine joins the letters of a word and lays out its direction),
 * while the space between words and the order of the runs are handled here, so spaces can never collapse.
 */
export function drawLine(doc: Doc, spans: Span[], o: LineOptions): number {
  const spaceWidth = (bold: boolean) => width(doc, o.fonts, o.size, 'a a', bold) - width(doc, o.fonts, o.size, 'aa', bold);
  const items: Array<{ text: string; bold: boolean; w: number; space: boolean }> = [];
  for (const run of visualRuns(spans, o.base)) {
    const tokens = run.text.split(/( +)/).filter((t) => t !== '');
    if (run.rtl) tokens.reverse(); // words of a right-to-left run appear in reverse order, left to right
    for (const text of tokens) {
      const space = /^ +$/.test(text);
      items.push({ text, bold: run.bold, space, w: space ? text.length * spaceWidth(run.bold) : width(doc, o.fonts, o.size, text, run.bold) });
    }
  }
  const total = items.reduce((a, b) => a + b.w, 0);
  const align = o.align ?? 'start';
  let x: number;
  if (align === 'center') x = o.x + (o.width - total) / 2;
  else if ((align === 'start') === (o.base === 'ltr')) x = o.x; // start of an LTR paragraph, or end of an RTL one
  else x = o.x + o.width - total;
  doc.fillColor(o.color ?? '#000000');
  for (const it of items) {
    if (!it.space) doc.font(it.bold ? o.fonts.bold : o.fonts.regular).fontSize(o.size).text(it.text, x, o.y, { lineBreak: false });
    x += it.w;
  }
  return o.size * 1.35;
}

/** Wraps and draws a paragraph of one style. Returns the y position below it. */
export function drawParagraph(doc: Doc, text: string, o: LineOptions & { bold?: boolean; lineGap?: number }): number {
  let y = o.y;
  for (const line of wrap(doc, o.fonts, o.size, text, o.width, o.bold)) {
    y += drawLine(doc, [{ text: line, bold: o.bold }], { ...o, y }) + (o.lineGap ?? 0);
  }
  return y;
}
