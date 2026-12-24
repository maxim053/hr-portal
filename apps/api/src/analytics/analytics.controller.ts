import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import { AnalyticsQuery } from './analytics.dto';
import { AnalyticsService } from './analytics.service';
@Controller('analytics')
@Roles('admin', 'hr', 'manager')
export class AnalyticsController {
  constructor(private readonly service: AnalyticsService) {}
  @Get('overview') overview(@Query() q: AnalyticsQuery, @Req() r: AuthenticatedRequest) {
    return this.service.overview(q, r.user);
  }
  @Get('funnel') async funnel(@Query() q: AnalyticsQuery, @Req() r: AuthenticatedRequest) {
    const d = await this.service.overview(q, r.user);
    return {
      period: d.period,
      filters: d.filters,
      views_total: d.views_total,
      funnel: d.funnel,
      metric_context: d.metric_context,
      warnings: d.warnings,
    };
  }
  @Get('rejections') async rejections(@Query() q: AnalyticsQuery, @Req() r: AuthenticatedRequest) {
    const d = await this.service.overview(q, r.user);
    return { period: d.period, filters: d.filters, ...d.rejections };
  }
  @Get('sources') async sources(@Query() q: AnalyticsQuery, @Req() r: AuthenticatedRequest) {
    const d = await this.service.overview(q, r.user);
    return {
      period: d.period,
      filters: d.filters,
      sources: d.sources,
      metric_context: d.metric_context,
      warnings: d.warnings,
    };
  }
  @Get('export') async csv(
    @Query() q: AnalyticsQuery,
    @Req() r: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const csv = await this.service.csv(q, r.user);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="analytics-${q.period_id}.csv"`,
    );
    return csv;
  }
}
