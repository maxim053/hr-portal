import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import {
  DepartmentDto,
  StageDto,
  StatusDto,
  UpdateDepartmentDto,
  UpdateStageDto,
  UpdateVacancyDto,
  VacancyDto,
  VacancyQuery,
} from './vacancies.dto';
import { VacanciesService } from './vacancies.service';

@Controller('vacancies')
@Roles('admin', 'hr', 'manager')
export class VacanciesController {
  constructor(private readonly service: VacanciesService) {}
  @Get() list(@Query() q: VacancyQuery, @Req() r: AuthenticatedRequest) {
    return this.service.list(q, r.user);
  }
  @Get(':id') get(@Param('id', new ParseUUIDPipe()) id: string, @Req() r: AuthenticatedRequest) {
    return this.service.get(id, r.user);
  }
  @Post() @Roles('admin', 'hr') create(@Body() dto: VacancyDto, @Req() r: AuthenticatedRequest) {
    return this.service.create(dto, r.user);
  }
  @Patch(':id') @Roles('admin', 'hr') update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateVacancyDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.update(id, dto, r.user);
  }
  @Post(':id/status') @HttpCode(200) @Roles('admin', 'hr') status(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: StatusDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.status(id, dto, r.user);
  }
  @Post(':id/copy') @Roles('admin', 'hr') copy(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.copy(id, r.user);
  }
  @Get(':id/stages') stages(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.stages(id, r.user);
  }
  @Post(':id/stages') @Roles('admin', 'hr') createStage(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: StageDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.createStage(id, dto, r.user);
  }
  @Patch(':id/stages/:stageId') @Roles('admin', 'hr') updateStage(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('stageId', new ParseUUIDPipe()) stageId: string,
    @Body() dto: UpdateStageDto,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.updateStage(id, stageId, dto, r.user);
  }
  @Delete(':id/stages/:stageId') @Roles('admin', 'hr') deleteStage(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('stageId', new ParseUUIDPipe()) stageId: string,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.deleteStage(id, stageId, r.user);
  }
}
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly service: VacanciesService) {}
  @Get() list() {
    return this.service.departments();
  }
  @Get(':id') get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.department(id);
  }
  @Post() @Roles('admin', 'hr') create(@Body() dto: DepartmentDto) {
    return this.service.createDepartment(dto);
  }
  @Patch(':id') @Roles('admin', 'hr') update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    return this.service.updateDepartment(id, dto);
  }
  @Delete(':id') @Roles('admin', 'hr') remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.updateDepartment(id, { is_active: false });
  }
}
