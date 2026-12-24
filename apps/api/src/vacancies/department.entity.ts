import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
@Entity('departments')
export class Department {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'departments_pkey' }) id!: string;
  @Column({ type: 'varchar', length: 255, unique: true }) name!: string;
  @Column({ type: 'boolean', default: true }) is_active!: boolean;
  @CreateDateColumn({ type: 'timestamptz' }) created_at!: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updated_at!: Date;
}
