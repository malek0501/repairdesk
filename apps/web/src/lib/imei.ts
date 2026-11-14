/** First 14-16 digit run in a scanned code (boxes print "IMEI 35…" or the bare number). Pure (tested with node). */
export function imeiFrom(raw: string): string | null {
  return raw.replace(/\s/g, '').match(/\d{14,16}/)?.[0] ?? null;
}
