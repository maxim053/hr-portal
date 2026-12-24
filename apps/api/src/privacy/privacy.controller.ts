import { Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrivacyService } from './privacy.service';
import { RetentionService } from './retention.service';
@Controller('candidates')
@Roles('admin', 'hr')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}
  @Post(':id/anonymize')
  @HttpCode(200)
  anonymize(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.privacy.anonymize(id);
  }
  @Get(':id/export-pd')
  @Header('Cache-Control', 'no-store')
  exportPd(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.privacy.exportPd(id);
  }
}
@Controller('admin/retention')
@Roles('admin')
export class RetentionController {
  constructor(private readonly retention: RetentionService) {}
  @Post('run') @HttpCode(200) run() {
    return this.retention.run();
  }
}
