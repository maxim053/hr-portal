import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { SourcesController } from './sources.controller';
import { SourcesService } from './sources.service';
import { RejectReasonsController } from './reject-reasons.controller';
import { RejectReasonsService } from './reject-reasons.service';
import { TagsController } from './tags.controller';
import { TagsService } from './tags.service';
import { ReportingPeriodsController } from './reporting-periods.controller';
import { ReportingPeriodsService } from './reporting-periods.service';

@Module({
  imports: [DatabaseModule],
  controllers: [
    SourcesController,
    RejectReasonsController,
    TagsController,
    ReportingPeriodsController,
  ],
  providers: [SourcesService, RejectReasonsService, TagsService, ReportingPeriodsService],
})
export class DictionariesModule {}
