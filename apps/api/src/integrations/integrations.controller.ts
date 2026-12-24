import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { IsISO8601, ValidateIf } from 'class-validator';
import { optional } from '../dictionaries/dto/pagination.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import { IntegrationsService } from './integrations.service';
class SyncDto {
  @ValidateIf(optional) @IsISO8601({ strict: true }) since?: string;
}
@Controller('integrations')
@Roles('admin', 'hr')
export class IntegrationsController {
  constructor(private readonly service: IntegrationsService) {}
  @Get() list() {
    return this.service.list();
  }
  @Get(':channel/status') status(@Param('channel') channel: string) {
    return this.service.status(channel);
  }
  @Post(':channel/sync') @HttpCode(200) sync(
    @Param('channel') channel: string,
    @Body() dto: SyncDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.sync(channel, r.user, dto?.since);
  }
}
