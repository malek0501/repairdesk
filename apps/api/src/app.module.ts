import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from './audit/audit.service';
import { AdminModule } from './admin/admin.module';
import { AiModule } from './ai/ai.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { ConfigModule } from './config/config.module';
import { CustomersModule } from './customers/customers.module';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';
import { MailModule } from './mail/mail.service';
import { NotificationsModule } from './notifications/notifications.module';
import { ReportsModule } from './reports/reports.module';
import { OrdersModule } from './orders/orders.module';
import { ShopModule } from './shop/shop.module';
import { StockModule } from './stock/stock.module';
import { StorageModule } from './storage/storage.module';
import { TicketsModule } from './tickets/tickets.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AuditModule,
    MailModule,
    // In-memory store is per-instance. Swap for a Redis store before running multiple instances.
    ThrottlerModule.forRoot({
      // Per real visitor (the client IP is forwarded). Browser tests all come from one address: they raise it with API_RATE_LIMIT_PER_MIN.
      throttlers: [{ ttl: 60_000, limit: Number(process.env.API_RATE_LIMIT_PER_MIN) || 120 }],
      skipIf: () => process.env.NODE_ENV === 'test',
    }),
    AuthModule,
    // After AuthModule: its global guard needs the signed-in user, which AuthModule's guard sets.
    BillingModule,
    AdminModule,
    UsersModule,
    CustomersModule,
    StorageModule,
    NotificationsModule,
    TicketsModule,
    ReportsModule,
    StockModule,
    ShopModule,
    AiModule,
    OrdersModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
