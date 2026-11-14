import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import sharp from 'sharp';
import { Throttle } from '@nestjs/throttler';
import {
  moderateReviewSchema,
  publicReviewSchema,
  shopProfileSchema,
  SITE_IMAGE_SLOTS,
  type PublicReviewInput,
  type ShopProfile,
  type SiteImageSlot,
} from '@repairdesk/shared';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Public, RequirePermissions } from '../auth/decorators';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodValidationPipe } from '../common/zod.pipe';
import { DatabaseService } from '../database/database.service';
import { MAX_UPLOAD_BYTES } from '../storage/storage.controller';
import { StorageModule } from '../storage/storage.module';
import { StorageService } from '../storage/storage.service';

const parseSlot = (slot: string): SiteImageSlot => {
  if (!(SITE_IMAGE_SLOTS as readonly string[]).includes(slot)) throw new NotFoundException();
  return slot as SiteImageSlot;
};

/** Reads a raw request body, refusing anything larger than max bytes. */
async function readBody(req: Request, max: number): Promise<Buffer> {
  if (Number(req.headers['content-length']) > max) throw new BadRequestException('File too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new BadRequestException('File too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The shop's public page (/s/<slug>) and the customer reviews it shows once approved. */
@Injectable()
export class ShopService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async getProfile(user: AuthUser) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query('SELECT slug, settings FROM shops WHERE id = $1', [user.shopId]);
      const p = rows[0]?.settings?.profile ?? {};
      return {
        address: '', hours: '', about: '', whatsapp: null, mapsUrl: null, prices: [], reviews: true,
        template: 'atelier', accent: 'amber', heroImage: 'lamp', shopImage: 'board', uploads: {},
        ...p,
        slug: rows[0]?.slug ?? null,
      };
    });
  }

  async setProfile(user: AuthUser, input: ShopProfile) {
    await this.db.withTenant(user.shopId, async (c) => {
      const { slug, ...fields } = input;
      // The uploaded photos are managed by their own endpoints: saving the page keeps them.
      const current = (await c.query('SELECT settings FROM shops WHERE id = $1 FOR UPDATE', [user.shopId])).rows[0]?.settings?.profile ?? {};
      const profile = { ...fields, uploads: current.uploads ?? {} };
      // Other shops are invisible here (Row Level Security), so a taken address is only known from the unique index.
      await c
        .query(
          "UPDATE shops SET slug = $2, settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{profile}', $3::jsonb, true) WHERE id = $1",
          [user.shopId, slug, JSON.stringify(profile)],
        )
        .catch((err: { code?: string; constraint?: string }) => {
          if (err.code === '23505' && err.constraint === 'shops_slug_key') throw new ConflictException('This page address is already used by another shop');
          throw err;
        });
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'settings.profile_changed', entity: 'shop', entityId: user.shopId, meta: { slug } });
    });
    return this.getProfile(user);
  }

  /**
   * The shop's own photo for one image place. Re-encoded here (EXIF/GPS removed, at most 1600 px, JPEG) and written at a
   * FIXED key per place: uploading again replaces the previous photo, so a shop never stores more than one per place.
   * The place then shows this photo.
   */
  async uploadImage(user: AuthUser, slot: SiteImageSlot, raw: Buffer) {
    let clean: Buffer;
    try {
      clean = await sharp(raw, { limitInputPixels: 50_000_000 })
        .rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
    } catch {
      throw new BadRequestException('File is not a valid image');
    }
    await this.storage.put(StorageService.siteKey(user.shopId, slot), clean);
    await this.db.withTenant(user.shopId, async (c) => {
      const choice = slot === 'hero' ? 'heroImage' : 'shopImage';
      await c.query(
        `UPDATE shops SET settings = jsonb_set(jsonb_set(coalesce(settings, '{}'::jsonb), '{profile,uploads,${slot}}', to_jsonb($2::bigint), true),
                                             '{profile,${choice}}', '"upload"', true)
         WHERE id = $1`,
        [user.shopId, Date.now()],
      );
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'settings.site_image_uploaded', entity: 'shop', entityId: user.shopId, meta: { slot, bytes: clean.length } });
    });
    return this.getProfile(user);
  }

  /** Deletes the shop's photo for a place; the place goes back to one of our photos. */
  async deleteImage(user: AuthUser, slot: SiteImageSlot) {
    await this.storage.remove(StorageService.siteKey(user.shopId, slot));
    await this.db.withTenant(user.shopId, async (c) => {
      const choice = slot === 'hero' ? 'heroImage' : 'shopImage';
      const fallback = slot === 'hero' ? 'lamp' : 'board';
      await c.query(
        `UPDATE shops SET settings = CASE WHEN settings->'profile'->>'${choice}' = 'upload'
                                          THEN jsonb_set(settings #- '{profile,uploads,${slot}}', '{profile,${choice}}', to_jsonb($2::text), true)
                                          ELSE settings #- '{profile,uploads,${slot}}' END
         WHERE id = $1`,
        [user.shopId, fallback],
      );
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'settings.site_image_deleted', entity: 'shop', entityId: user.shopId, meta: { slot } });
    });
    return this.getProfile(user);
  }

  /** A shop's uploaded photo for its public page (only while the page is on). */
  async publicImage(slug: string, slot: SiteImageSlot): Promise<Buffer> {
    const { rows } = await this.db.pool.query('SELECT public_shop_image($1, $2) AS id', [slug, slot]);
    if (!rows[0]?.id) throw new NotFoundException();
    try {
      return await this.storage.get(StorageService.siteKey(rows[0].id, slot));
    } catch {
      throw new NotFoundException();
    }
  }

  async reviews(user: AuthUser) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query(
        `SELECT r.id, r.rating, r.comment, r.status, r.created_at, t.number AS ticket_number, t.id AS ticket_id
         FROM shop_reviews r JOIN tickets t ON t.id = r.ticket_id ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 100`,
      );
      return rows;
    });
  }

  async moderate(user: AuthUser, id: string, status: 'approved' | 'rejected') {
    await this.db.withTenant(user.shopId, async (c) => {
      const res = await c.query('UPDATE shop_reviews SET status = $2, moderated_at = now(), moderated_by = $3 WHERE id = $1', [id, status, user.userId]);
      if (!res.rowCount) throw new NotFoundException('Review not found');
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: `review.${status}`, entity: 'review', entityId: id });
    });
    return { ok: true };
  }

  async publicProfile(slug: string) {
    const { rows } = await this.db.pool.query('SELECT public_shop_profile($1) AS p', [slug]);
    if (!rows[0]?.p) throw new NotFoundException();
    return rows[0].p;
  }

  async publicReview(token: string, input: PublicReviewInput) {
    const { rows } = await this.db.pool.query('SELECT public_submit_review($1, $2, $3) AS r', [token, input.rating, input.comment]);
    const r = rows[0].r as string;
    if (r === 'not_found') throw new NotFoundException();
    if (r === 'not_finished') throw new ConflictException('The repair is not finished yet');
    if (r === 'already') throw new ConflictException('A review was already given for this repair');
    return { ok: true };
  }
}

@Controller('shop')
export class ShopController {
  constructor(private readonly shop: ShopService) {}

  @RequirePermissions('tickets:read')
  @Get('profile')
  profile(@CurrentUser() user: AuthUser) {
    return this.shop.getProfile(user);
  }

  @RequirePermissions('users:manage')
  @Put('profile')
  setProfile(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(shopProfileSchema)) body: ShopProfile) {
    return this.shop.setProfile(user, body);
  }

  /** Owner: the ONE photo of an image place (body = the image bytes, JPEG/PNG/WebP, 10 MB max). Uploading again replaces it. */
  @RequirePermissions('users:manage')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Put('images/:slot')
  async uploadImage(@CurrentUser() user: AuthUser, @Param('slot') slot: string, @Req() req: Request) {
    const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new BadRequestException('Only JPEG, PNG or WebP images are allowed');
    return this.shop.uploadImage(user, parseSlot(slot), await readBody(req, MAX_UPLOAD_BYTES));
  }

  @RequirePermissions('users:manage')
  @Delete('images/:slot')
  deleteImage(@CurrentUser() user: AuthUser, @Param('slot') slot: string) {
    return this.shop.deleteImage(user, parseSlot(slot));
  }

  @RequirePermissions('reports:read')
  @Get('reviews')
  reviews(@CurrentUser() user: AuthUser) {
    return this.shop.reviews(user);
  }

  @RequirePermissions('reports:read')
  @Patch('reviews/:id')
  moderate(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(moderateReviewSchema)) body: { status: 'approved' | 'rejected' }) {
    return this.shop.moderate(user, id, body.status);
  }
}

@Controller('public')
export class PublicShopController {
  constructor(private readonly shop: ShopService) {}

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('shops/:slug')
  profile(@Param('slug') slug: string) {
    if (!/^[a-z0-9-]{3,40}$/i.test(slug)) throw new NotFoundException();
    return this.shop.publicProfile(slug);
  }

  /** A shop's own photo on its public page. The web app adds ?v=<upload time>, so it can be cached for long. */
  @Public()
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Get('shops/:slug/images/:slot')
  async image(@Param('slug') slug: string, @Param('slot') slot: string, @Res() res: Response) {
    if (!/^[a-z0-9-]{3,40}$/i.test(slug)) throw new NotFoundException();
    const data = await this.shop.publicImage(slug, parseSlot(slot));
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.send(data);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(201)
  @Post('tickets/:token/review')
  review(@Param('token') token: string, @Body(new ZodValidationPipe(publicReviewSchema)) body: PublicReviewInput) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new NotFoundException();
    return this.shop.publicReview(token, body);
  }
}

@Module({ imports: [StorageModule], controllers: [ShopController, PublicShopController], providers: [ShopService] })
export class ShopModule {}
