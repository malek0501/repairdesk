import { Global, Module } from '@nestjs/common';
import { ChannelRegistry } from './channels';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationsWorker } from './notifications.worker';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationsWorker, ChannelRegistry],
  exports: [NotificationsService, NotificationsWorker],
})
export class NotificationsModule {}
