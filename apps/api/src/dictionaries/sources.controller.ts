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
import { CreateSourceDto, UpdateSourceDto, ListSourceDto } from './dto/source.dto';
import { SourcesService } from './sources.service';

@Controller('sources')
export class SourcesController {
  constructor(private readonly service: SourcesService) {}

  @Get()
  list(@Query() query: ListSourceDto) {
    return this.service.list(query);
  }

  @Post()
  @Roles('admin', 'hr')
  create(@Body() body: CreateSourceDto) {
    return this.service.create(body);
  }

  @Patch(':id')
  @Roles('admin', 'hr')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateSourceDto) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  @Roles('admin', 'hr')
  deactivate(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.update(id, { is_active: false });
  }
}
