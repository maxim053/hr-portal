import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsString,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { PaginationDto, optional, trim } from './pagination.dto';
import { ReportingPeriodType } from '../entities/reporting-period.entity';

export class CreateReportingPeriodDto {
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

  @IsEnum(ReportingPeriodType)
  type!: ReportingPeriodType;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  start_date!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  end_date!: string;
}

export class UpdateReportingPeriodDto extends PartialType(CreateReportingPeriodDto, {
  skipNullProperties: false,
}) {}

export class ListReportingPeriodDto extends PaginationDto {
  @ValidateIf(optional)
  @IsEnum(ReportingPeriodType)
  type?: ReportingPeriodType;
}
