import { Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { mkdir, readFile, rm, writeFile } from 'fs/promises';
import { dirname, resolve } from 'path';
import { AppConfig } from '../config/app-config';

export type StorageOp = 'put' | 'get';

/** Keys are always server-generated: <shopId>/<ticketId>/<photoId>.jpg */
const KEY_RE = /^[0-9a-f]{8}-[0-9a-f-]{27}\/[0-9a-f]{8}-[0-9a-f-]{27}\/[0-9a-f]{8}-[0-9a-f-]{27}\.jpg$/i;

/**
 * Object storage behind a small interface (sign / put / get). This is the local-disk driver used for
 * development and tests; URLs are HMAC-signed, single-purpose and short-lived. To go to S3/R2, implement
 * the same four methods with presigned URLs and swap the provider; callers do not change.
 */
@Injectable()
export class StorageService {
  private readonly root: string;
  private readonly secret: string;

  constructor(config: AppConfig) {
    this.root = resolve(config.env.STORAGE_LOCAL_DIR);
    this.secret = config.env.JWT_ACCESS_SECRET;
  }

  /** Returns a path (relative to the API prefix) the client can PUT to / GET from until it expires. */
  signedPath(op: StorageOp, key: string, ttlSeconds: number): string {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = this.sign(op, key, exp);
    return `/storage/${op}/${exp}/${sig}/${Buffer.from(key).toString('base64url')}`;
  }

  /** Returns the storage key if the signature is valid, unexpired and for this operation; otherwise null. */
  verify(op: StorageOp, exp: string, sig: string, keyB64: string): string | null {
    const expN = Number(exp);
    if (!Number.isInteger(expN) || expN < Date.now() / 1000) return null;
    const key = Buffer.from(keyB64, 'base64url').toString();
    if (!KEY_RE.test(key)) return null;
    const expected = Buffer.from(this.sign(op, key, expN));
    const given = Buffer.from(sig);
    return given.length === expected.length && timingSafeEqual(given, expected) ? key : null;
  }

  async put(key: string, data: Buffer) {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }

  get(key: string): Promise<Buffer> {
    return readFile(this.path(key));
  }

  /** Deletes a stored file (no error when it is already gone). */
  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }

  /**
   * Key of a shop-page photo. Fixed per place, so a new upload overwrites the old one: a shop can never pile up files.
   * Uses fixed UUIDs to fit the key pattern (<shop>/<namespace>/<file>.jpg) shared with repair photos.
   */
  static siteKey(shopId: string, slot: 'hero' | 'shop') {
    return `${shopId}/00000000-0000-4000-8000-00000000517e/00000000-0000-4000-8000-00000000000${slot === 'hero' ? '1' : '2'}.jpg`;
  }

  private path(key: string) {
    if (!KEY_RE.test(key)) throw new Error('Invalid storage key');
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root)) throw new Error('Invalid storage key');
    return p;
  }

  private sign(op: StorageOp, key: string, exp: number) {
    // "storage-v1" domain-separates this HMAC from any other use of the secret.
    return createHmac('sha256', this.secret).update(`storage-v1.${op}.${exp}.${key}`).digest('base64url');
  }
}
