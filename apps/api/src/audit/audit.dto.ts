import { Type } from 'class-transformer';
import { IsInt, IsISO8601, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { optional } from '../dictionaries/dto/pagination.dto';
export class AuditQuery {
  @ValidateIf(optional) @IsString() @Length(1, 64) entity_type?: string;
  @ValidateIf(optional) @IsUUID() entity_id?: string;
  @ValidateIf(optional) @IsUUID() user_id?: string;
  @ValidateIf(optional) @IsISO8601({ strict: true }) from?: string;
  @ValidateIf(optional) @IsISO8601({ strict: true }) to?: string;
  @Type(() => Number) @IsInt() @Min(1) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
