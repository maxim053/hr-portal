import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsString, IsUUID, Length, ValidateIf } from 'class-validator';
import { optional, trim } from '../dictionaries/dto/pagination.dto';
export class CommentsQuery {
  @IsIn(['candidate', 'application', 'vacancy']) entity_type!:
    'candidate' | 'application' | 'vacancy';
  @IsUUID() entity_id!: string;
}
export class CreateCommentDto extends CommentsQuery {
  @Transform(trim) @IsString() @Length(1, 10000) text!: string;
  @ValidateIf(optional) @IsBoolean() is_internal?: boolean;
}
