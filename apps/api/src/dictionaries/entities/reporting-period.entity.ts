import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Unique,
  Check,
  Index,
  Exclusion,
} from 'typeorm';

export enum ReportingPeriodType {
  Custom4Week = 'custom_4week',
  Month = 'month',
  Quarter = 'quarter',
  Year = 'year',
}

@Entity('reporting_periods')
@Unique('reporting_periods_code_unique', ['code'])
@Index('reporting_periods_type_start_idx', ['type', 'start_date'])
@Check('reporting_periods_dates_check', 'start_date < end_date')
@Exclusion(
  'reporting_periods_no_overlap',
  `USING gist (type WITH =, daterange(start_date, end_date, '[)') WITH &&)`,
)
export class ReportingPeriod {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'reporting_periods_pkey' })
  id!: string;

  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 255 })
  name!: string;

  @Column({ type: 'boolean', default: true })
  is_active!: boolean;

  @Column({ type: 'enum', enum: ReportingPeriodType, enumName: 'reporting_period_type' })
  type!: ReportingPeriodType;

  @Column({ type: 'date' })
  start_date!: string;

  @Column({ type: 'date' })
  end_date!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at!: Date;
}
