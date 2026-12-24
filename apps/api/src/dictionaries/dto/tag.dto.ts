import { Transform } from 'class-transformer';
import { IsBoolean, IsString, Length, ValidateIf } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { PaginationDto, optional, trim } from './pagination.dto';

export class CreateTagDto {
  @Transform(trim)
  @IsString()
  @Length(1, 255)
  name!: string;

  @ValidateIf(optional)
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateTagDto extends PartialType(CreateTagDto, { skipNullProperties: false }) {}

export class ListTagDto extends PaginationDto {}
