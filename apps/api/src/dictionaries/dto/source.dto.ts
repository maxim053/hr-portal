import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { PaginationDto, optional, trim } from './pagination.dto';

export class CreateSourceDto {
  @IsString()
  @Length(2, 64)
  @Matches(/^[a-z0-9][a-z0-9_-]*$/)
  code!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 255)
  name!: string;

  @ValidateIf(optional)
  @IsBoolean()
  is_active?: boolean;

  @ValidateIf(optional)
  @IsInt()
  @Min(-2147483648)
  @Max(2147483647)
  sort_order?: number;
}

export class UpdateSourceDto extends PartialType(CreateSourceDto, { skipNullProperties: false }) {}

export class ListSourceDto extends PaginationDto {}
