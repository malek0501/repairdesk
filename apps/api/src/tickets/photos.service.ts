import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { CreatePhotoInput } from '@repairdesk/shared';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { DatabaseService } from '../database/database.service';
import { StorageService } from '../storage/storage.service';

const API_PREFIX = '/api/v1';
const MAX_PHOTOS_PER_TICKET = 20;
const UPLOAD_TTL = 300; // seconds
const VIEW_TTL = 600;

@Injectable()
export class PhotosService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /** Step 1: reserve a photo slot and hand back a short-lived signed upload URL. */
  async requestUpload(user: AuthUser, ticketId: string, input: CreatePhotoInput) {
    const photoId = uuidv7();
    await this.db.withTenant(user.shopId, async (c) => {
      const t = await c.query('SELECT status FROM tickets WHERE id = $1 FOR UPDATE', [ticketId]);
      if (!t.rows[0]) throw new NotFoundException('Ticket not found');
      if (['picked_up', 'cancelled'].includes(t.rows[0].status)) throw new BadRequestException('Ticket is closed');
      const n = await c.query('SELECT count(*)::int AS n FROM ticket_photos WHERE ticket_id = $1', [ticketId]);
      if (n.rows[0].n >= MAX_PHOTOS_PER_TICKET) throw new BadRequestException(`A ticket can have at most ${MAX_PHOTOS_PER_TICKET} photos`);
      await c.query(
        `INSERT INTO ticket_photos (id, shop_id, ticket_id, kind, storage_key, created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
        [photoId, user.shopId, ticketId, input.kind, this.key(user.shopId, ticketId, photoId), user.userId],
      );
      await this.audit.record(c, { shopId: user.shopId, actorId: user.userId, action: 'ticket.photo_requested', entity: 'ticket', entityId: ticketId, meta: { photoId } });
    });
    return {
      id: photoId,
      kind: input.kind,
      uploadUrl: API_PREFIX + this.storage.signedPath('put', this.key(user.shopId, ticketId, photoId), UPLOAD_TTL),
      method: 'PUT',
      allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxBytes: 10 * 1024 * 1024,
      expiresIn: UPLOAD_TTL,
    };
  }

  /** Uploaded photos with fresh signed view URLs. */
  async list(user: AuthUser, ticketId: string) {
    return this.db.withTenant(user.shopId, async (c) => {
      const t = await c.query('SELECT 1 FROM tickets WHERE id = $1', [ticketId]);
      if (!t.rowCount) throw new NotFoundException('Ticket not found');
      const { rows } = await c.query(
        "SELECT id, kind, size_bytes, storage_key, created_at FROM ticket_photos WHERE ticket_id = $1 AND status = 'uploaded' ORDER BY id",
        [ticketId],
      );
      return rows.map(({ storage_key, ...p }) => ({
        ...p,
        url: API_PREFIX + this.storage.signedPath('get', storage_key, VIEW_TTL),
        expiresIn: VIEW_TTL,
      }));
    });
  }

  private key(shopId: string, ticketId: string, photoId: string) {
    return `${shopId}/${ticketId}/${photoId}.jpg`;
  }
}
