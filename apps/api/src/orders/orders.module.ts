import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Module, NotFoundException, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  orderListQuerySchema,
  orderSettingsSchema,
  orderStatusChangeSchema,
  placeOrderSchema,
  productOnlineSchema,
  type OrderListQuery,
  type OrderSettings,
  type OrderStatusChange,
  type PlaceOrderInput,
  type ProductOnlineInput,
} from '@repairdesk/shared';
import type { Request, Response } from 'express';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Public, RequirePermissions } from '../auth/decorators';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodValidationPipe } from '../common/zod.pipe';
import { MAX_UPLOAD_BYTES } from '../storage/storage.controller';
import { StorageModule } from '../storage/storage.module';
import { OrdersService } from './orders.service';

async function readImage(req: Request): Promise<Buffer> {
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new BadRequestException('Only JPEG, PNG or WebP images are allowed');
  if (Number(req.headers['content-length']) > MAX_UPLOAD_BYTES) throw new BadRequestException('File too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_UPLOAD_BYTES) throw new BadRequestException('File too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Staff: the shop's orders. Reading is open to the team; accepting, shipping… needs payments:write (owner, manager, cashier). */
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @RequirePermissions('tickets:read')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(orderListQuerySchema)) q: OrderListQuery) {
    return this.orders.list(user, q);
  }

  // Fixed paths before ':id'.
  @RequirePermissions('tickets:read')
  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.orders.summary(user);
  }

  @RequirePermissions('tickets:read')
  @Get('settings')
  settings(@CurrentUser() user: AuthUser) {
    return this.orders.getSettings(user);
  }

  @RequirePermissions('users:manage')
  @Put('settings')
  setSettings(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(orderSettingsSchema)) body: OrderSettings) {
    return this.orders.setSettings(user, body);
  }

  @RequirePermissions('tickets:read')
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string) {
    return this.orders.get(user, id);
  }

  @RequirePermissions('payments:write')
  @HttpCode(200)
  @Post(':id/status')
  status(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(orderStatusChangeSchema)) body: OrderStatusChange) {
    return this.orders.changeStatus(user, id, body);
  }
}

/** Staff: putting parts in the online catalog, with ONE photo each. */
@Controller('parts')
export class CatalogController {
  constructor(private readonly orders: OrdersService) {}

  @RequirePermissions('stock:manage')
  @Patch(':id/online')
  online(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(productOnlineSchema)) body: ProductOnlineInput) {
    return this.orders.setOnline(user, id, body);
  }

  @RequirePermissions('stock:manage')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Put(':id/photo')
  async photo(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Req() req: Request) {
    return this.orders.uploadProductPhoto(user, id, await readImage(req));
  }

  @RequirePermissions('stock:manage')
  @Delete(':id/photo')
  deletePhoto(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string) {
    return this.orders.deleteProductPhoto(user, id);
  }
}

/** Buyers: place an order from the shop's page (strictly rate limited) and follow it from its link. */
@Controller('public')
export class PublicOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('shops/:slug/orders')
  place(@Param('slug') slug: string, @Body(new ZodValidationPipe(placeOrderSchema)) body: PlaceOrderInput) {
    if (!/^[a-z0-9-]{3,40}$/i.test(slug)) throw new NotFoundException();
    return this.orders.place(slug, body);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('orders/:token')
  status(@Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new NotFoundException();
    return this.orders.publicStatus(token);
  }

  @Public()
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Get('shops/:slug/products/:id/photo')
  async photo(@Param('slug') slug: string, @Param('id', new ParseUuidPipe()) id: string, @Res() res: Response) {
    if (!/^[a-z0-9-]{3,40}$/i.test(slug)) throw new NotFoundException();
    const data = await this.orders.publicProductPhoto(slug, id);
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.send(data);
  }
}

@Module({ imports: [StorageModule], controllers: [OrdersController, CatalogController, PublicOrdersController], providers: [OrdersService] })
export class OrdersModule {}
