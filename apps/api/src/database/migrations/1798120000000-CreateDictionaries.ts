import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDictionaries1798120000000 implements MigrationInterface {
  name = 'CreateDictionaries1798120000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE EXTENSION IF NOT EXISTS btree_gist;
      CREATE TYPE reject_reason_side AS ENUM ('company', 'candidate', 'any');
      CREATE TYPE reporting_period_type AS ENUM ('custom_4week', 'month', 'quarter', 'year');
      CREATE TABLE sources (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(64) NOT NULL CONSTRAINT sources_code_unique UNIQUE,
        name varchar(255) NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        sort_order integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE reject_reasons (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(64) NOT NULL CONSTRAINT reject_reasons_code_unique UNIQUE,
        name varchar(255) NOT NULL,
        side reject_reason_side NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        parent_id uuid NULL CONSTRAINT reject_reasons_parent_fk REFERENCES reject_reasons(id),
        sort_order integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT reject_reasons_not_self CHECK (parent_id IS NULL OR parent_id <> id)
      );
      CREATE INDEX reject_reasons_side_idx ON reject_reasons(side);
      CREATE TABLE tags (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(255) NOT NULL CONSTRAINT tags_name_unique UNIQUE,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE reporting_periods (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(64) NOT NULL CONSTRAINT reporting_periods_code_unique UNIQUE,
        name varchar(255) NOT NULL,
        type reporting_period_type NOT NULL,
        start_date date NOT NULL,
        end_date date NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT reporting_periods_dates_check CHECK (start_date < end_date),
        CONSTRAINT reporting_periods_no_overlap EXCLUDE USING gist (
          type WITH =, daterange(start_date, end_date, '[)') WITH &&
        )
      );
      CREATE INDEX reporting_periods_type_start_idx ON reporting_periods(type, start_date);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE reporting_periods;
      DROP TABLE tags;
      DROP TABLE reject_reasons;
      DROP TABLE sources;
      DROP TYPE reporting_period_type;
      DROP TYPE reject_reason_side;
    `);
    // btree_gist may be shared by other schema objects; do not remove it.
  }
}
