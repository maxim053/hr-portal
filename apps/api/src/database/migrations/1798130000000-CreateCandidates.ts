import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCandidates1798130000000 implements MigrationInterface {
  name = 'CreateCandidates1798130000000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE candidate_work_format AS ENUM ('office', 'remote', 'hybrid');
      CREATE TABLE candidates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        full_name varchar(255) NOT NULL,
        email varchar(320) NULL,
        phone varchar(64) NULL,
        city varchar(255) NULL,
        resume_url text NULL,
        resume_text text NULL,
        portfolio_url text NULL,
        experience_summary text NULL,
        skills jsonb NOT NULL DEFAULT '[]'::jsonb,
        salary_expectation integer NULL CONSTRAINT candidates_salary_check CHECK (salary_expectation >= 0),
        work_format candidate_work_format NULL,
        source_id uuid NULL CONSTRAINT candidates_source_fk REFERENCES sources(id),
        source_detail varchar(255) NULL,
        consent_pd boolean NOT NULL DEFAULT false,
        consent_pd_at timestamptz NULL,
        consent_source varchar(255) NULL,
        pd_retention_until date NULL,
        is_anonymized boolean NOT NULL DEFAULT false,
        anonymized_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE candidate_tags (
        candidate_id uuid NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        tag_id uuid NOT NULL REFERENCES tags(id),
        PRIMARY KEY (candidate_id, tag_id)
      );
      CREATE INDEX candidates_phone_idx ON candidates(phone);
      CREATE INDEX candidates_source_idx ON candidates(source_id);
      CREATE INDEX candidates_created_idx ON candidates(created_at);
      CREATE INDEX candidates_email_lower_idx ON candidates(lower(email));
    `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE candidate_tags; DROP TABLE candidates; DROP TYPE candidate_work_format;',
    );
  }
}
