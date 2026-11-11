import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import {
  NOTIFICATION_EVENTS,
  notificationListQuerySchema,
  notificationSettingsSchema,
  updateTemplateSchema,
  type NotificationEvent,
  type NotificationListQuery,
  type NotificationSettings,
} from '@repairdesk/shared';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodValidationPipe } from '../common/zod.pipe';
import { NotificationsService } from './notifications.service';

function parseEvent(raw: string): NotificationEvent {
  if (!(NOTIFICATION_EVENTS as readonly string[]).includes(raw)) throw new BadRequestException('Unknown notification event');
  return raw as NotificationEvent;
}

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @RequirePermissions('tickets:read')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(notificationListQuerySchema)) q: NotificationListQuery) {
    return this.notifications.list(user, q);
  }

  /** Messages ready to send from the shop's own WhatsApp (wa.me links). */
  @RequirePermissions('tickets:read')
  @Get('whatsapp/:ticketId')
  whatsapp(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string) {
    return this.notifications.whatsappLinks(user, ticketId);
  }

  @RequirePermissions('tickets:write')
  @HttpCode(200)
  @Post('whatsapp/:ticketId/opened')
  whatsappOpened(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string, @Body() body: { event?: string }) {
    return this.notifications.whatsappOpened(user, ticketId, parseEvent(String(body?.event ?? '')));
  }

  @RequirePermissions('notifications:manage')
  @Get('settings')
  getSettings(@CurrentUser() user: AuthUser) {
    return this.notifications.getSettings(user);
  }

  @RequirePermissions('notifications:manage')
  @Put('settings')
  updateSettings(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(notificationSettingsSchema)) body: NotificationSettings) {
    return this.notifications.updateSettings(user, body);
  }

  @RequirePermissions('notifications:manage')
  @Get('templates')
  templates(@CurrentUser() user: AuthUser) {
    return this.notifications.listTemplates(user);
  }

  @RequirePermissions('notifications:manage')
  @Put('templates/:event')
  setTemplate(
    @CurrentUser() user: AuthUser,
    @Param('event') event: string,
    @Body(new ZodValidationPipe(updateTemplateSchema)) body: { body: string },
  ) {
    return this.notifications.setTemplate(user, parseEvent(event), body.body);
  }

  @RequirePermissions('notifications:manage')
  @HttpCode(204)
  @Delete('templates/:event')
  async resetTemplate(@CurrentUser() user: AuthUser, @Param('event') event: string) {
    await this.notifications.resetTemplate(user, parseEvent(event));
  }
}
