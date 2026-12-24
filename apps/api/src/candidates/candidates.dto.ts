import { Transform, Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { optional, trim } from '../dictionaries/dto/pagination.dto';
import { WorkFormat } from './candidate.entity';
import { normalizeCandidateEmail, normalizeCandidatePhone } from './candidate-normalization';

export class CreateCandidateDto {
  @Transform(trim)
  @IsString()
  @Length(1, 255)
  full_name!: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? normalizeCandidateEmail(value) : value))
  @IsEmail()
  @MaxLength(320)
  email?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? normalizeCandidatePhone(value) : value))
  @IsString()
  @MaxLength(64)
  @Matches(/^(?=(?:\D*\d){5})[+\d]+$/, { message: 'phone должен содержать минимум 5 цифр.' })
  phone?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  city?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  source_detail?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  consent_source?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
  resume_url?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
  portfolio_url?: string | null;

  @IsOptional()
  @IsString()
  resume_text?: string | null;

  @IsOptional()
  @IsString()
  experience_summary?: string | null;

  @ValidateIf(optional)
  @IsArray()
  @IsString({ each: true })
  skills?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  salary_expectation?: number | null;

  @IsOptional()
  @IsEnum(WorkFormat)
  work_format?: WorkFormat | null;

  @IsOptional()
  @IsUUID()
  source_id?: string | null;

  @ValidateIf(optional)
  @IsArray()
  @IsUUID('all', { each: true })
  tag_ids?: string[];

  @ValidateIf(optional)
  @IsBoolean()
  consent_pd?: boolean;

  @IsOptional()
  @IsDateString({ strict: true })
  consent_pd_at?: string | null;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  pd_retention_until?: string | null;
}

export class UpdateCandidateDto extends PartialType(CreateCandidateDto, {
  skipNullProperties: false,
}) {}

export class ListCandidatesDto {
  @ValidateIf(optional)
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  search?: string;

  @ValidateIf(optional)
  @IsUUID()
  source_id?: string;

  @ValidateIf(optional)
  @IsUUID()
  tag_id?: string;

  @ValidateIf(optional)
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  city?: string;

  @ValidateIf(optional)
  @IsEnum(WorkFormat)
  work_format?: WorkFormat;

  @ValidateIf(optional)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  salary_min?: number;

  @ValidateIf(optional)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  salary_max?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
