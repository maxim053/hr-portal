import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import { CommentsQuery, CreateCommentDto } from './comments.dto';
import { CommentsService } from './comments.service';
@Controller('comments')
@Roles('admin', 'hr', 'manager')
export class CommentsController {
  constructor(private readonly service: CommentsService) {}
  @Get() list(@Query() q: CommentsQuery, @Req() r: AuthenticatedRequest) {
    return this.service.list(q, r.user);
  }
  @Post() create(@Body() dto: CreateCommentDto, @Req() r: AuthenticatedRequest) {
    return this.service.create(dto, r.user);
  }
}
