import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import { CandidatesService } from './candidates.service';
import { CreateCandidateDto, ListCandidatesDto, UpdateCandidateDto } from './candidates.dto';

@Controller('candidates')
@Roles('admin', 'hr', 'manager')
export class CandidatesController {
  constructor(private readonly service: CandidatesService) {}

  @Get()
  list(@Query() query: ListCandidatesDto, @Req() request: AuthenticatedRequest) {
    return this.service.list(query, request.user.role);
  }

  @Get(':id/duplicates')
  duplicates(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.duplicates(id);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: AuthenticatedRequest) {
    return this.service.get(id, request.user.role);
  }

  @Post()
  @Roles('admin', 'hr')
  create(@Body() body: CreateCandidateDto, @Req() request: AuthenticatedRequest) {
    return this.service.create(body, request.user.role);
  }

  @Patch(':id')
  @Roles('admin', 'hr')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateCandidateDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.service.update(id, body, request.user.role);
  }
}
