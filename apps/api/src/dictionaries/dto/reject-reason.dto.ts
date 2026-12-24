import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { PaginationDto, optional, trim } from './pagination.dto';
import { RejectReasonSide } from '../entities/reject-reason.entity';

export class CreateRejectReasonDto {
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

  @IsEnum(RejectReasonSide)
  side!: RejectReasonSide;

  @IsOptional()
  @IsUUID()
  parent_id?: string | null;
}

export class UpdateRejectReasonDto extends PartialType(CreateRejectReasonDto, {
  skipNullProperties: false,
}) {}

export class ListRejectReasonDto extends PaginationDto {
  @ValidateIf(optional)
  @IsEnum(RejectReasonSide)
  side?: RejectReasonSide;

  @Transform(({ value }) => (value === 'null' ? null : value))
  @IsOptional()
  @IsUUID()
  parent_id?: string | null;
}
