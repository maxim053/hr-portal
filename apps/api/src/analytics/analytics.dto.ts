import { Allow, IsIn, IsUUID, ValidateIf } from 'class-validator';
import { optional } from '../dictionaries/dto/pagination.dto';
export class AnalyticsQuery {
  @IsUUID() period_id!: string;
  @ValidateIf(optional) @IsUUID() vacancy_id?: string;
  // Manager department is supplied by the authenticated user; service validates admin/hr input.
  @Allow() department_id?: string;
  @ValidateIf(optional) @IsUUID() source_id?: string;
  @ValidateIf(optional) @IsIn(['inbound', 'cold']) search_type?: 'inbound' | 'cold';
}
