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
import {
  CreateRejectReasonDto,
  UpdateRejectReasonDto,
  ListRejectReasonDto,
} from './dto/reject-reason.dto';
import { RejectReasonsService } from './reject-reasons.service';

@Controller('reject-reasons')
export class RejectReasonsController {
  constructor(private readonly service: RejectReasonsService) {}

  @Get()
  list(@Query() query: ListRejectReasonDto) {
    return this.service.list(query);
  }

  @Post()
  @Roles('admin', 'hr')
  create(@Body() body: CreateRejectReasonDto) {
    return this.service.create(body);
  }

  @Patch(':id')
  @Roles('admin', 'hr')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateRejectReasonDto) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  @Roles('admin', 'hr')
  deactivate(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.update(id, { is_active: false });
  }
}
