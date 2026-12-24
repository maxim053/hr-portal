import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuditQuery } from './audit.dto';
import { AuditService } from './audit.service';
@Controller('audit')
@Roles('admin')
export class AuditController {
  constructor(private readonly audit: AuditService) {}
  @Get() list(@Query() q: AuditQuery) {
    return this.audit.list(q);
  }
}
