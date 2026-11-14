import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Query } from '@nestjs/common';
import {
  addColorSchema,
  addTicketPartSchema,
  createPartSchema,
  importPartsSchema,
  partListQuerySchema,
  stockMoveSchema,
  updatePartSchema,
  type AddColorInput,
  type AddTicketPartInput,
  type CreatePartInput,
  type ImportPartsInput,
  type PartListQuery,
  type StockMoveInput,
  type UpdatePartInput,
} from '@repairdesk/shared';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodValidationPipe } from '../common/zod.pipe';
import { StockService } from './stock.service';

@Controller('parts')
export class PartsController {
  constructor(private readonly stock: StockService) {}

  /** Everyone who works on repairs can look parts up (purchase prices hidden unless stock:manage). */
  @RequirePermissions('tickets:read')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(partListQuerySchema)) q: PartListQuery) {
    return this.stock.list(user, q);
  }

  // Fixed paths before ':id'.
  @RequirePermissions('stock:manage')
  @Get('shopping-list')
  shoppingList(@CurrentUser() user: AuthUser) {
    return this.stock.shoppingList(user);
  }

  @RequirePermissions('stock:manage')
  @Post('import')
  import(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(importPartsSchema)) body: ImportPartsInput) {
    return this.stock.import(user, body);
  }

  @RequirePermissions('stock:manage')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createPartSchema)) body: CreatePartInput) {
    return this.stock.create(user, body);
  }

  @RequirePermissions('tickets:read')
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string) {
    return this.stock.get(user, id);
  }

  @RequirePermissions('stock:manage')
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(updatePartSchema)) body: UpdatePartInput) {
    return this.stock.update(user, id, body);
  }

  /** A colour of an article, with its own stock. */
  @RequirePermissions('stock:manage')
  @Post(':id/colors')
  addColor(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(addColorSchema)) body: AddColorInput) {
    return this.stock.addColor(user, id, body);
  }

  @RequirePermissions('stock:manage')
  @Post(':id/moves')
  move(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(stockMoveSchema)) body: StockMoveInput) {
    return this.stock.addMove(user, id, body);
  }

  @RequirePermissions('stock:manage')
  @Get(':id/moves')
  moves(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string) {
    return this.stock.moves(user, id);
  }
}

@Controller('tickets/:ticketId/parts')
export class TicketPartsController {
  constructor(private readonly stock: StockService) {}

  @RequirePermissions('tickets:read')
  @Get()
  list(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string) {
    return this.stock.ticketParts(user, ticketId);
  }

  @RequirePermissions('tickets:write')
  @Post()
  add(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string, @Body(new ZodValidationPipe(addTicketPartSchema)) body: AddTicketPartInput) {
    return this.stock.addToTicket(user, ticketId, body);
  }

  @RequirePermissions('tickets:write')
  @HttpCode(200)
  @Post(':id/use')
  use(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string, @Param('id', new ParseUuidPipe()) id: string) {
    return this.stock.useWaiting(user, ticketId, id);
  }

  @RequirePermissions('tickets:write')
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string, @Param('id', new ParseUuidPipe()) id: string) {
    return this.stock.removeFromTicket(user, ticketId, id);
  }
}

@Module({ controllers: [PartsController, TicketPartsController], providers: [StockService] })
export class StockModule {}
