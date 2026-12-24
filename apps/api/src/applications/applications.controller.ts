import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import { ApplicationsService } from './applications.service';
import {
  ApplicationEventDto,
  ApplicationQuery,
  CreateApplicationDto,
  HireDto,
  IsResultDto,
  OfferDto,
  RejectDto,
  RevertDto,
  TransitionDto,
} from './applications.dto';
@Controller('applications')
@Roles('admin', 'hr', 'manager')
export class ApplicationsController {
  constructor(private readonly service: ApplicationsService) {}
  @Get() list(@Query() q: ApplicationQuery, @Req() r: AuthenticatedRequest) {
    return this.service.list(q, r.user);
  }
  @Get(':id') get(@Param('id', new ParseUUIDPipe()) id: string, @Req() r: AuthenticatedRequest) {
    return this.service.get(id, r.user);
  }
  @Get(':id/timeline') timeline(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.timeline(id, r.user);
  }
  @Post() @Roles('admin', 'hr') create(
    @Body() dto: CreateApplicationDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.create(dto, r.user);
  }
  @Post(':id/transition') @HttpCode(200) @Roles('admin', 'hr') transition(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: TransitionDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.transition(id, dto, r.user);
  }
  @Post(':id/revert') @HttpCode(200) @Roles('admin', 'hr') revert(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RevertDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.transition(id, dto, r.user, true);
  }
  @Post(':id/reject') @HttpCode(200) @Roles('admin', 'hr') reject(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RejectDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.reject(id, dto, r.user);
  }
  @Post(':id/event') @HttpCode(200) @Roles('admin', 'hr') recordEvent(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ApplicationEventDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.recordEvent(id, dto, r.user);
  }
  @Post(':id/offer') @HttpCode(200) @Roles('admin', 'hr') offer(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: OfferDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.offer(id, dto, r.user);
  }
  @Post(':id/hire') @HttpCode(200) @Roles('admin', 'hr') hire(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: HireDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.hire(id, dto, r.user);
  }
  @Post(':id/is-result') @HttpCode(200) @Roles('admin', 'hr') isResult(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: IsResultDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.isResult(id, dto, r.user);
  }
}
