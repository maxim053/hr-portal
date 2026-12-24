import { Transform, Type } from 'class-transformer';
import {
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
import { optional, trim } from '../dictionaries/dto/pagination.dto';
export const applicationStatuses = ['active', 'hired', 'rejected', 'withdrawn'] as const;
export const probationResults = ['pending', 'passed', 'failed', 'early_termination'] as const;
export class CreateApplicationDto {
  @IsUUID() candidate_id!: string;
  @IsUUID() vacancy_id!: string;
  @IsOptional() @IsUUID() source_id?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 255) source_detail?: string | null;
  @IsIn(['inbound', 'cold']) search_type!: 'inbound' | 'cold';
}
export class ApplicationQuery {
  @ValidateIf(optional) @IsUUID() candidate_id?: string;
  @ValidateIf(optional) @IsUUID() vacancy_id?: string;
  @ValidateIf(optional) @IsUUID() stage_id?: string;
  @ValidateIf(optional) @IsIn(applicationStatuses) status?: string;
  @ValidateIf(optional) @IsIn(['inbound', 'cold']) search_type?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(2147483647) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
export class TransitionDto {
  @IsUUID() to_stage_id!: string;
  @ValidateIf(optional) @Transform(trim) @IsString() @Length(1, 10000) comment?: string;
}
export class RevertDto {
  @IsUUID() to_stage_id!: string;
  @Transform(trim) @IsString() @Length(1, 10000) comment!: string;
}
export class RejectDto {
  @IsIn(['company', 'candidate']) rejection_side!: 'company' | 'candidate';
  @IsUUID() rejection_reason_id!: string;
  @ValidateIf(optional) @Transform(trim) @IsString() @Length(1, 10000) comment?: string;
}
export class ApplicationEventDto {
  @IsIn(['no_show', 'reschedule', 'no_answer']) type!: 'no_show' | 'reschedule' | 'no_answer';
  @ValidateIf(optional) @Transform(trim) @IsString() @Length(1, 10000) comment?: string;
}
export class OfferDto {
  @ValidateIf(optional) @IsISO8601({ strict: true }) offer_sent_at?: string;
  @ValidateIf(optional) @IsIn(['pending', 'accepted', 'declined']) offer_decision?:
    'pending' | 'accepted' | 'declined';
  @ValidateIf(optional)
  @Transform(trim)
  @IsString()
  @Length(1, 10000)
  offer_declined_reason?: string;
}
export class HireDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) exit_date!: string;
  @ValidateIf(optional) @IsIn(probationResults) is_result?: (typeof probationResults)[number];
}
export class IsResultDto {
  @IsIn(probationResults) is_result!: (typeof probationResults)[number];
  @ValidateIf(optional)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  is_completed_at?: string;
}
