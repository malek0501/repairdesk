import { Controller, Get, Global, Module, Param, Res } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Response } from 'express';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { AllowWhenReadOnly, SubscriptionGuard } from './billing.guard';
import { BillingService } from './billing.service';
import { renderInvoice } from './invoice-pdf';

/** The owner can ALWAYS reach this page, even when the shop is read-only: it is where they pay. */
@AllowWhenReadOnly()
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @RequirePermissions('billing:read')
  @Get()
  overview(@CurrentUser() user: AuthUser) {
    return this.billing.overview(user.shopId);
  }

  @RequirePermissions('billing:read')
  @Get('invoices/:id/pdf')
  async invoicePdf(@CurrentUser() user: AuthUser, @Param('id', new ParseUuidPipe()) id: string, @Res() res: Response) {
    const doc = await this.billing.invoiceDoc(user.shopId, id);
    const pdf = await renderInvoice(doc, {
      name: process.env.BILLING_ISSUER_NAME || 'RepairDesk',
      lines: (process.env.BILLING_ISSUER_LINES || '').split('|').map((s) => s.trim()).filter(Boolean),
    });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${doc.number}.pdf"`, 'Cache-Control': 'private, no-store' });
    res.send(pdf);
  }
}

@Global()
@Module({
  controllers: [BillingController],
  providers: [BillingService, { provide: APP_GUARD, useClass: SubscriptionGuard }],
  exports: [BillingService],
})
export class BillingModule {}
