import { createHmac, randomBytes } from 'crypto';

// RFC 6238 time-based one-time passwords (what Google Authenticator, Aegis, 1Password... implement).
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

export function newTotpSecret(): string {
  const bytes = randomBytes(20);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{5}/g)!.map((g) => B32[parseInt(g, 2)]).join('');
}

function decode(secret: string): Buffer {
  let bits = '';
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('bad base32');
    bits += i.toString(2).padStart(5, '0');
  }
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export const totpStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

export function totpAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/** Returns the matching time step (current, previous or next: clock drift), or null. */
export function verifyTotp(secret: string, code: string, now = Date.now()): number | null {
  const cur = totpStep(now);
  for (const step of [cur, cur - 1, cur + 1]) if (totpAt(secret, step) === code) return step;
  return null;
}

export const otpauthUri = (secret: string, account: string) =>
  `otpauth://totp/RepairDesk:${encodeURIComponent(account)}?secret=${secret}&issuer=RepairDesk`;
