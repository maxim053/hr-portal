import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  CreateReportingPeriodDto,
  UpdateReportingPeriodDto,
  ListReportingPeriodDto,
} from './dto/reporting-period.dto';
import { ReportingPeriodsService } from './reporting-periods.service';

@Controller('reporting-periods')
export class ReportingPeriodsController {
  constructor(private readonly service: ReportingPeriodsService) {}

  @Get()
  list(@Query() query: ListReportingPeriodDto) {
    return this.service.list(query);
  }

  @Post()
  @Roles('admin', 'hr')
  create(@Body() body: CreateReportingPeriodDto) {
    return this.service.create(body);
  }

  @Patch(':id')
  @Roles('admin', 'hr')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateReportingPeriodDto) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  @Roles('admin', 'hr')
  deactivate(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.update(id, { is_active: false });
  }
}
