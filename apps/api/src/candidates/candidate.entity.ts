import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Source } from '../dictionaries/entities/source.entity';
import { Tag } from '../dictionaries/entities/tag.entity';

export enum WorkFormat {
  Office = 'office',
  Remote = 'remote',
  Hybrid = 'hybrid',
}

@Entity('candidates')
@Check('candidates_salary_check', 'salary_expectation >= 0')
@Index('candidates_phone_idx', ['phone'])
@Index('candidates_source_idx', ['source_id'])
@Index('candidates_created_idx', ['created_at'])
@Index('candidates_email_lower_idx', { synchronize: false })
export class Candidate {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'candidates_pkey' })
  id!: string;

  @Column({ type: 'varchar', length: 255 })
  full_name!: string;

  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  city!: string | null;

  @Column({ type: 'text', nullable: true })
  resume_url!: string | null;

  @Column({ type: 'text', nullable: true })
  resume_text!: string | null;

  @Column({ type: 'text', nullable: true })
  portfolio_url!: string | null;

  @Column({ type: 'text', nullable: true })
  experience_summary!: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  skills!: string[];

  @Column({ type: 'integer', nullable: true })
  salary_expectation!: number | null;

  @Column({ type: 'enum', enum: WorkFormat, enumName: 'candidate_work_format', nullable: true })
  work_format!: WorkFormat | null;

  @Column({ type: 'uuid', nullable: true })
  source_id!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  source_detail!: string | null;

  @Column({ type: 'boolean', default: false })
  consent_pd!: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  consent_pd_at!: Date | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  consent_source!: string | null;

  @Column({ type: 'date', nullable: true })
  pd_retention_until!: string | null;

  @Column({ type: 'boolean', default: false })
  is_anonymized!: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  anonymized_at!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at!: Date;

  @ManyToOne(() => Source, { nullable: true, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'source_id', foreignKeyConstraintName: 'candidates_source_fk' })
  source?: Source | null;

  @ManyToMany(() => Tag, { cascade: false })
  @JoinTable({
    name: 'candidate_tags',
    joinColumn: { name: 'candidate_id' },
    inverseJoinColumn: { name: 'tag_id' },
  })
  tags?: Tag[];
}
