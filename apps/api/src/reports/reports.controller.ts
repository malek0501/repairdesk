import { Controller, Get, Query } from '@nestjs/common';
import { performanceQuerySchema, type PerformanceQuery } from '@repairdesk/shared';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { ReportsService } from './reports.service';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Owner and manager only ('reports:read'). */
  @RequirePermissions('reports:read')
  @Get('technicians')
  technicians(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(performanceQuerySchema)) q: PerformanceQuery) {
    return this.reports.technicians(user, q);
  }

  /** Margins (price minus parts cost): owner and manager only, never technicians. */
  @RequirePermissions('reports:read')
  @Get('margins')
  margins(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(performanceQuerySchema)) q: PerformanceQuery) {
    return this.reports.margins(user, q);
  }
}
