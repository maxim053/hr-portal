import { Controller, Post, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import { uploadOptions } from '../resume/upload';
import { ImportsService } from './imports.service';
@Controller('import')
@Roles('admin', 'hr')
export class ImportsController {
  constructor(private readonly service: ImportsService) {}
  @Post('candidates')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  candidates(@UploadedFile() file: Express.Multer.File, @Req() r: AuthenticatedRequest) {
    return this.service.run('candidates', file, r.user);
  }
  @Post('view-stats')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  view_stats(@UploadedFile() file: Express.Multer.File, @Req() r: AuthenticatedRequest) {
    return this.service.run('view-stats', file, r.user);
  }
  @Post('expenses')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  expenses(@UploadedFile() file: Express.Multer.File, @Req() r: AuthenticatedRequest) {
    return this.service.run('expenses', file, r.user);
  }
  @Post('hiring-plan')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  hiring_plan(@UploadedFile() file: Express.Multer.File, @Req() r: AuthenticatedRequest) {
    return this.service.run('hiring-plan', file, r.user);
  }
}
