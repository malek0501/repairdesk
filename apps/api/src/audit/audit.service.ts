import { Global, Injectable, Module } from '@nestjs/common';
import { PoolClient } from 'pg';
import { v7 as uuidv7 } from 'uuid';

@Injectable()
export class AuditService {
  /** Writes inside the caller's tenant transaction, so audit and change commit atomically. */
  async record(
    client: PoolClient,
    e: { shopId: string; actorId?: string; action: string; entity: string; entityId?: string; meta?: object },
  ) {
    await client.query(
      `INSERT INTO audit_log (id, shop_id, actor_id, action, entity, entity_id, meta)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [uuidv7(), e.shopId, e.actorId ?? null, e.action, e.entity, e.entityId ?? null, JSON.stringify(e.meta ?? {})],
    );
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
