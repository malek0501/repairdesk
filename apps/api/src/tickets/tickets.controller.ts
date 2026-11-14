import { Body, Controller, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import {
  assignmentSettingsSchema,
  changeStatusSchema,
  createPhotoSchema,
  createTicketSchema,
  proposeQuoteSchema,
  publicQuoteDecisionSchema,
  updateRepairSettingsSchema,
  modulesSchema,
  priceHintQuerySchema,
  staffQuoteDecisionSchema,
  ticketListQuerySchema,
  updateTicketSchema,
  type AssignmentSettings,
  type ChangeStatusInput,
  type CreatePhotoInput,
  type CreateTicketInput,
  type ProposeQuoteInput,
  type PublicQuoteDecisionInput,
  type UpdateRepairSettings,
  type ModuleSettings,
  type PriceHintQuery,
  type StaffQuoteDecisionInput,
  type TicketListQuery,
  type UpdateTicketInput,
} from '@repairdesk/shared';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Public, RequirePermissions } from '../auth/decorators';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodValidationPipe } from '../common/zod.pipe';
import { DatabaseService } from '../database/database.service';
import { PhotosService } from './photos.service';
import { QuotesService } from './quotes.service';
import { ReceiptService } from './receipt.service';
import { TicketsService } from './tickets.service';

@Controller('tickets')
export class TicketsController {
  constructor(
    private readonly tickets: TicketsService,
    private readonly photos: PhotosService,
    private readonly receipts: ReceiptService,
    private readonly quotes: QuotesService,
  ) {}

  @RequirePermissions('tickets:write')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createTicketSchema)) body: CreateTicketInput) {
    return this.tickets.create(user, body);
  }

  @RequirePermissions('tickets:read')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(ticketListQuerySchema)) q: TicketListQuery) {
    return this.tickets.list(user, q);
  }

  // Declared before ':id' so these fixed paths are not parsed as an id.
  @RequirePermissions('tickets:write')
  @Get('assignees')
  assignees(@CurrentUser() user: AuthUser) {
    return this.tickets.assignees(user);
  }

  @RequirePermissions('tickets:read')
  @Get('assignment-settings')
  assignmentSettings(@CurrentUser() user: AuthUser) {
    return this.tickets.getAssignmentSettings(user);
  }

  @RequirePermissions('users:manage')
  @Put('assignment-settings')
  setAssignmentSettings(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(assignmentSettingsSchema)) body: AssignmentSettings) {
    return this.tickets.setAssignmentSettings(user, body);
  }

  @RequirePermissions('tickets:read')
  @Get('repair-settings')
  repairSettings(@CurrentUser() user: AuthUser) {
    return this.tickets.getRepairSettings(user);
  }

  @RequirePermissions('users:manage')
  @Put('repair-settings')
  setRepairSettings(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(updateRepairSettingsSchema)) body: UpdateRepairSettings) {
    return this.tickets.setRepairSettings(user, body);
  }

  @RequirePermissions('tickets:read')
  @Get('modules')
  modules(@CurrentUser() user: AuthUser) {
    return this.tickets.getModules(user);
  }

  @RequirePermissions('users:manage')
  @Put('modules')
  setModules(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(modulesSchema)) body: Partial<ModuleSettings>) {
    return this.tickets.setModules(user, body);
  }

  /** Usual price and duration of similar past repairs in this shop (same model, same kind of issue). */
  @RequirePermissions('tickets:read')
  @Get('price-hint')
  priceHint(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(priceHintQuerySchema)) q: PriceHintQuery) {
    return this.tickets.priceHint(user, q);
  }

  // Declared before ':id' so "board" is not parsed as an id.
  @RequirePermissions('tickets:read')
  @Get('board')
  board(@CurrentUser() user: AuthUser) {
    return this.tickets.board(user);
  }

  @RequirePermissions('tickets:read')
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string) {
    return this.tickets.get(user, id);
  }

  @RequirePermissions('tickets:write')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUuidPipe()) id: string,
    @Body(new ZodValidationPipe(updateTicketSchema)) body: UpdateTicketInput,
  ) {
    return this.tickets.update(user, id, body);
  }

  @RequirePermissions('tickets:write')
  @HttpCode(200)
  @Post(':id/status')
  changeStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUuidPipe()) id: string,
    @Body(new ZodValidationPipe(changeStatusSchema)) body: ChangeStatusInput,
  ) {
    return this.tickets.changeStatus(user, id, body);
  }

  @RequirePermissions('tickets:write')
  @Get(':id/passcode')
  passcode(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string) {
    return this.tickets.revealPasscode(user, id);
  }

  @RequirePermissions('tickets:write')
  @Post(':id/photos')
  requestPhotoUpload(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUuidPipe()) id: string,
    @Body(new ZodValidationPipe(createPhotoSchema)) body: CreatePhotoInput,
  ) {
    return this.photos.requestUpload(user, id, body);
  }

  @RequirePermissions('tickets:read')
  @Get(':id/photos')
  listPhotos(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string) {
    return this.photos.list(user, id);
  }

  @RequirePermissions('tickets:write')
  @Post(':id/quote')
  proposeQuote(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(proposeQuoteSchema)) body: ProposeQuoteInput) {
    return this.quotes.propose(user, id, body);
  }

  @RequirePermissions('tickets:write')
  @HttpCode(200)
  @Post(':id/quote/decision')
  decideQuote(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Body(new ZodValidationPipe(staffQuoteDecisionSchema)) body: StaffQuoteDecisionInput) {
    return this.quotes.decideForCustomer(user, id, body);
  }

  @RequirePermissions('tickets:read')
  @Get(':id/receipt.pdf')
  async receipt(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Res() res: Response) {
    this.sendPdf(res, await this.receipts.receipt(user, id), 'receipt');
  }

  @RequirePermissions('tickets:read')
  @Get(':id/label.pdf')
  async label(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Res() res: Response) {
    this.sendPdf(res, await this.receipts.label(user, id), 'label');
  }

  private sendPdf(res: Response, pdf: Buffer, name: string) {
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}.pdf"`, 'Cache-Control': 'private, no-store' });
    res.send(pdf);
  }
}

/** Unauthenticated customer-facing status page data (receipt QR code target). */
@Controller('public/tickets')
export class PublicTicketsController {
  constructor(private readonly tickets: TicketsService, private readonly quotes: QuotesService, private readonly db: DatabaseService) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(':token')
  async status(@Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new NotFoundException();
    const status = await this.tickets.publicStatus(token, this.db.pool);
    return { ...status, quote: await this.quotes.publicQuote(token, this.db.pool) };
  }

  /** The customer accepts or declines the price. Strictly rate limited: the 4-digit code must not be guessable by brute force. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post(':token/quote')
  decide(@Param('token') token: string, @Body(new ZodValidationPipe(publicQuoteDecisionSchema)) body: PublicQuoteDecisionInput) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new NotFoundException();
    return this.quotes.publicDecide(token, body.code, body.accept, this.db.pool);
  }
}
