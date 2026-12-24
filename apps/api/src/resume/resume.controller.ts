import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import { ResumeOptions, ResumeService } from './resume.service';
import { uploadOptions } from './upload';
@Controller('candidates')
@Roles('admin', 'hr')
export class ResumeController {
  constructor(private readonly service: ResumeService) {}
  @Post('from-resume')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  create(
    @UploadedFile() file: Express.Multer.File,
    @Body() options: ResumeOptions,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.process(file, options, r.user.role);
  }
  @Post(':id/resume')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  upload(
    @Param('id', new ParseUUIDPipe()) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() options: ResumeOptions,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.process(file, options, r.user.role, id);
  }
}
