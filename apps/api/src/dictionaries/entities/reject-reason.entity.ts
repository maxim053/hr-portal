import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Unique,
  Check,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';

export enum RejectReasonSide {
  Company = 'company',
  Candidate = 'candidate',
  Any = 'any',
}

@Entity('reject_reasons')
@Unique('reject_reasons_code_unique', ['code'])
@Index('reject_reasons_side_idx', ['side'])
@Check('reject_reasons_not_self', 'parent_id IS NULL OR parent_id <> id')
export class RejectReason {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'reject_reasons_pkey' })
  id!: string;

  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 255 })
  name!: string;

  @Column({ type: 'boolean', default: true })
  is_active!: boolean;

  @Column({ type: 'integer', default: 0 })
  sort_order!: number;

  @Column({ type: 'enum', enum: RejectReasonSide, enumName: 'reject_reason_side' })
  side!: RejectReasonSide;

  @Column({ type: 'uuid', nullable: true })
  parent_id!: string | null;

  @ManyToOne(() => RejectReason, { nullable: true, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'parent_id', foreignKeyConstraintName: 'reject_reasons_parent_fk' })
  parent?: RejectReason | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at!: Date;
}
