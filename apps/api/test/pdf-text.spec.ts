import { join } from 'path';
import PDFDocument from 'pdfkit';
import { isolateLtr, visualRuns, wrap } from '../src/tickets/pdf-text';

const texts = (runs: ReturnType<typeof visualRuns>) => runs.map((r) => r.text);

describe('right-to-left text layout for PDFs', () => {
  it('puts the Latin run on the LEFT of the Arabic label in a right-to-left line', () => {
    const runs = visualRuns([{ text: 'الجهاز: iPhone 13' }], 'rtl');
    expect(texts(runs).map((t) => t.trim())).toEqual(['iPhone 13', 'الجهاز:']);
    expect(runs.map((r) => r.rtl)).toEqual([false, true]);
  });

  it('puts the Arabic name AFTER the French label in a left-to-right line', () => {
    const runs = visualRuns([{ text: 'Client: ', bold: true }, { text: 'كريم بن علي' }], 'ltr');
    expect(texts(runs)).toEqual(['Client: ', 'كريم بن علي']);
    expect(runs.map((r) => r.bold)).toEqual([true, false]);
  });

  it('keeps a phone number readable left-to-right (the "+" stays on its left) inside Arabic text', () => {
    const runs = visualRuns([{ text: 'الهاتف:', bold: true }, { text: ` ${isolateLtr('+21620123456')}` }], 'rtl');
    expect(runs[0].text).toBe('+21620123456'); // visually leftmost, "+" first
    expect(runs[0].rtl).toBe(false);
  });

  it('without isolation the "+" would end up on the wrong side (why isolateLtr exists)', () => {
    const runs = visualRuns([{ text: 'الهاتف: +21620123456' }], 'rtl');
    expect(texts(runs).join('|')).not.toContain('+21620123456');
  });

  it('never draws invisible direction marks (the font has no glyph for them: they would print as empty boxes)', () => {
    const runs = visualRuns([{ text: '‏120,000 د.ت.‏' }], 'rtl');
    for (const r of runs) expect(r.text).not.toMatch(/[‎‏؜‪-‮⁦-⁩]/);
  });

  it('handles empty and neutral-only text without crashing', () => {
    expect(visualRuns([], 'rtl')).toEqual([]);
    expect(visualRuns([{ text: '' }], 'ltr')).toEqual([]);
    expect(() => visualRuns([{ text: ' - ' }], 'rtl')).not.toThrow();
  });

  describe('wrapping', () => {
    const fonts = { regular: 'ui', bold: 'ui-bold' };
    const doc = new PDFDocument({ size: [200, 200] });
    const dir = join(__dirname, '..', 'assets', 'fonts');
    doc.registerFont('ui', join(dir, 'Tajawal-Regular.ttf'));
    doc.registerFont('ui-bold', join(dir, 'Tajawal-Bold.ttf'));
    const widthOf = (t: string) => doc.font('ui').fontSize(9).widthOfString(t);

    it('breaks long Arabic text into lines that all fit the width, without losing words', () => {
      const text = 'الشاشة مكسورة بعد سقوط الهاتف ويوجد أيضا مشكلة في الشحن والبطارية تنفد بسرعة كبيرة جدا';
      const lines = wrap(doc, fonts, 9, text, 120);
      expect(lines.length).toBeGreaterThan(2);
      for (const l of lines) expect(widthOf(l)).toBeLessThanOrEqual(120.5);
      expect(lines.join(' ').split(/\s+/)).toEqual(text.split(/\s+/));
    });

    it('breaks a single word that is longer than the line instead of overflowing', () => {
      const lines = wrap(doc, fonts, 9, 'A'.repeat(200), 100);
      expect(lines.length).toBeGreaterThan(1);
      for (const l of lines) expect(widthOf(l)).toBeLessThanOrEqual(100.5);
    });

    it('keeps explicit line breaks', () => {
      expect(wrap(doc, fonts, 9, 'one\ntwo', 150)).toEqual(['one', 'two']);
    });
  });
});
