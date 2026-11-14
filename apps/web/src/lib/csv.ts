/** CSV import of the parts catalog: one part per line, ; or , separated, first line = headings. Pure (tested with node). */

export interface ImportRow { name: string; compatible: string; quality: string; costPrice: string; sellPrice: string; supplier: string; supplierPhone: string; minStock: string; stock: string }

const COLUMNS: Array<keyof ImportRow> = ['name', 'compatible', 'quality', 'costPrice', 'sellPrice', 'supplier', 'supplierPhone', 'minStock', 'stock'];

/** Splits a CSV line on ; or , while keeping "quoted, values" together. */
function splitLine(line: string, sep: string) {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
    } else if (ch === sep && !quoted) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function parseCsv(text: string): { rows: ImportRow[]; skipped: number[] } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { rows: [], skipped: [] };
  const sep = (lines[0].match(/;/g)?.length ?? 0) >= (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: ImportRow[] = [];
  const skipped: number[] = [];
  lines.slice(1).forEach((line, i) => {
    const cells = splitLine(line, sep);
    const r = Object.fromEntries(COLUMNS.map((c, j) => [c, cells[j] ?? ''])) as unknown as ImportRow;
    const num = (v: string) => v === '' || /^\d+([.,]\d+)?$/.test(v.replace(/\s/g, ''));
    r.quality = /^(orig|اص|أص)/i.test(r.quality) ? 'original' : 'compatible';
    if (!r.name || ![r.costPrice, r.sellPrice, r.minStock, r.stock].every(num) || !/^\d*$/.test(r.minStock) || !/^\d*$/.test(r.stock)) skipped.push(i + 2);
    else rows.push(r);
  });
  return { rows: rows.slice(0, 500), skipped };
}

