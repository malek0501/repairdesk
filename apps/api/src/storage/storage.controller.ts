import { BadRequestException, Controller, Get, NotFoundException, Param, Put, Req, Res, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import sharp from 'sharp';
import { Public } from '../auth/decorators';
import { DatabaseService } from '../database/database.service';
import { StorageService } from './storage.service';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function readBody(req: Request, max: number): Promise<Buffer> {
  const declared = Number(req.headers['content-length']);
  if (declared > max) throw new BadRequestException('File too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new BadRequestException('File too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Signed-URL endpoints (authorization is the signature, not a JWT, so they mirror what S3 presigned URLs do).
 * Uploads are decoded and RE-ENCODED server-side: this strips EXIF/GPS metadata, caps dimensions and
 * guarantees the stored bytes are a real JPEG regardless of what the client sent.
 */
@Public()
@Controller('storage')
export class StorageController {
  constructor(private readonly storage: StorageService, private readonly db: DatabaseService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Put('put/:exp/:sig/:key')
  async upload(@Param('exp') exp: string, @Param('sig') sig: string, @Param('key') keyB64: string, @Req() req: Request) {
    const key = this.storage.verify('put', exp, sig, keyB64);
    if (!key) throw new UnauthorizedException('Invalid or expired upload link');
    const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_TYPES.has(type)) throw new BadRequestException('Only JPEG, PNG or WebP images are allowed');

    const raw = await readBody(req, MAX_UPLOAD_BYTES);
    let clean: Buffer;
    try {
      clean = await sharp(raw, { limitInputPixels: 50_000_000 })
        .rotate() // apply EXIF orientation, then drop all metadata
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
    } catch {
      throw new BadRequestException('File is not a valid image');
    }

    // Key layout is <shopId>/<ticketId>/<photoId>.jpg; the shop id selects the tenant context.
    const [shopId, , file] = key.split('/');
    const photoId = file.replace('.jpg', '');
    const claimed = await this.db.withTenant(shopId, async (c) => {
      // Only a pending photo can be uploaded to: links are single-use and cannot overwrite.
      const r = await c.query(
        "UPDATE ticket_photos SET status = 'uploaded', size_bytes = $2 WHERE id = $1 AND storage_key = $3 AND status = 'pending'",
        [photoId, clean.length, key],
      );
      return r.rowCount === 1;
    });
    if (!claimed) throw new UnauthorizedException('Upload link already used');
    try {
      await this.storage.put(key, clean);
    } catch (err) {
      // Release the claim so the client can retry with the same link.
      await this.db.withTenant(shopId, (c) =>
        c.query("UPDATE ticket_photos SET status = 'pending', size_bytes = NULL WHERE id = $1", [photoId]),
      );
      throw err;
    }
    return { ok: true, size: clean.length };
  }

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('get/:exp/:sig/:key')
  async download(@Param('exp') exp: string, @Param('sig') sig: string, @Param('key') keyB64: string, @Res() res: Response) {
    const key = this.storage.verify('get', exp, sig, keyB64);
    if (!key) throw new UnauthorizedException('Invalid or expired link');
    let data: Buffer;
    try {
      data = await this.storage.get(key);
    } catch {
      throw new NotFoundException();
    }
    // Signed links are capability URLs meant to be embedded by the web app (possibly on another origin), so helmet's
    // default same-origin resource policy must be relaxed for this one response.
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    res.send(data);
  }
}
