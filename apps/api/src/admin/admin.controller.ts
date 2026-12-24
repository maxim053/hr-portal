import { Controller, Get } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';

@Controller('admin')
export class AdminController {
  @Get('ping')
  @Roles('admin')
  ping() {
    return { status: 'ok' };
  }
}
