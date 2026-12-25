import { PartialType, OmitType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { trim, optional } from '../dictionaries/dto/pagination.dto';

export const statuses = ['open', 'active_search', 'monitoring', 'paused', 'closed'] as const;
export const priorities = ['low', 'normal', 'high'] as const;
export const analyticStages = [
  'RESPONSES',
  'INTERVIEWS',
  'INTERNSHIPS',
  'OFFERS',
  'HIRED',
] as const;
export type Status = (typeof statuses)[number];

export class DepartmentDto {
  @Transform(trim) @IsString() @Length(1, 255) name!: string;
  @ValidateIf(optional) @IsBoolean() is_active?: boolean;
}
export class UpdateDepartmentDto extends PartialType(DepartmentDto, {
  skipNullProperties: false,
}) {}
export class VacancyDto {
  @Transform(trim) @IsString() @Length(1, 255) title!: string;
  @IsUUID() department_id!: string;
  @IsUUID() hr_owner_id!: string;
  @IsUUID() hiring_manager_id!: string;
  @IsInt() @Min(1) @Max(2147483647) positions_count!: number;
  @ValidateIf(optional) @IsIn(priorities) priority?: (typeof priorities)[number];
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) salary_min?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) salary_max?: number | null;
  @ValidateIf(optional) @Matches(/^[A-Z]{3}$/) currency?: string;
  @IsOptional() @IsString() requirements?: string | null;
  @IsOptional() @IsString() description?: string | null;
  @IsOptional() @IsString() evaluation_criteria?: string | null;
  @IsOptional() @Transform(trim) @IsString() opening_reason?: string | null;
  @IsOptional() @IsISO8601({ strict: true }) planned_close_at?: string | null;
  @IsIn(['inbound', 'cold']) template_code!: 'inbound' | 'cold';
}
export class UpdateVacancyDto extends PartialType(
  OmitType(VacancyDto, ['template_code'] as const),
  { skipNullProperties: false },
) {}
export class VacancyQuery {
  @ValidateIf(optional) @IsUUID() hr_owner_id?: string;
  @ValidateIf(optional) @IsUUID() hiring_manager_id?: string;
  @ValidateIf(optional) @Transform(trim) @IsString() @Length(0, 255) search?: string;
  @ValidateIf(optional) @IsIn(statuses) status?: Status;
  @ValidateIf(optional) @IsUUID() department_id?: string;
  @ValidateIf(optional) @IsIn(priorities) priority?: (typeof priorities)[number];
  @Type(() => Number) @IsInt() @Min(1) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
export class StatusDto {
  @IsIn(statuses) status!: Status;
  @ValidateIf(optional) @Transform(trim) @IsString() @Length(1, 10000) reason?: string;
}
export class StageDto {
  @Matches(/^[a-z0-9][a-z0-9_-]*$/) @Length(2, 64) code!: string;
  @Transform(trim) @IsString() @Length(1, 255) name!: string;
  @IsInt() @Min(0) @Max(2147483647) order!: number;
  @ValidateIf(optional) @IsBoolean() is_optional?: boolean;
  @IsIn(analyticStages) maps_to_analytic_stage!: (typeof analyticStages)[number];
  @ValidateIf(optional) @IsBoolean() is_active?: boolean;
}
export class UpdateStageDto extends PartialType(OmitType(StageDto, ['code'] as const), {
  skipNullProperties: false,
}) {}
