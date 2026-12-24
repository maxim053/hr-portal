import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVacancies1798140000000 implements MigrationInterface {
  name = 'CreateVacancies1798140000000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TYPE funnel_type AS ENUM ('inbound','cold');
      CREATE TYPE analytic_stage AS ENUM ('RESPONSES','INTERVIEWS','INTERNSHIPS','OFFERS','HIRED');
      CREATE TYPE vacancy_priority AS ENUM ('low','normal','high');
      CREATE TYPE vacancy_status AS ENUM ('open','active_search','monitoring','paused','closed');
      CREATE TYPE expense_category AS ENUM ('publication','resume_access','agency','referral','test_payment','other');
      CREATE TABLE departments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(255) NOT NULL UNIQUE,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE users ADD COLUMN department_id uuid NULL REFERENCES departments(id);
      CREATE TABLE stage_templates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(64) NOT NULL UNIQUE CHECK(code IN ('inbound','cold')),
        name varchar(255) NOT NULL, funnel_type funnel_type NOT NULL, is_default boolean NOT NULL DEFAULT false,
        stages jsonb NOT NULL CHECK(jsonb_typeof(stages)='array'),
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE vacancies (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title varchar(255) NOT NULL,
        department_id uuid NOT NULL REFERENCES departments(id), hr_owner_id uuid NOT NULL REFERENCES users(id),
        hiring_manager_id uuid NOT NULL REFERENCES users(id), positions_count integer NOT NULL CHECK(positions_count>=1),
        priority vacancy_priority NOT NULL DEFAULT 'normal', status vacancy_status NOT NULL DEFAULT 'open',
        status_changed_at timestamptz NOT NULL DEFAULT now(), opened_at timestamptz NOT NULL DEFAULT now(),
        planned_close_at timestamptz NULL, actual_close_at timestamptz NULL,
        salary_min integer NULL CHECK(salary_min>=0), salary_max integer NULL CHECK(salary_max>=0),
        currency varchar(3) NOT NULL DEFAULT 'RUB', requirements text NULL, description text NULL,
        evaluation_criteria text NULL, opening_reason text NULL, closing_reason text NULL,
        is_reopen boolean NOT NULL DEFAULT false, reopened_from_vacancy_id uuid NULL REFERENCES vacancies(id),
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK(salary_min IS NULL OR salary_max IS NULL OR salary_min<=salary_max)
      );
      CREATE INDEX vacancies_department_idx ON vacancies(department_id);
      CREATE INDEX vacancies_status_idx ON vacancies(status);
      CREATE TABLE vacancy_stages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vacancy_id uuid NOT NULL REFERENCES vacancies(id) ON DELETE CASCADE,
        code varchar(64) NOT NULL, name varchar(255) NOT NULL, "order" integer NOT NULL CHECK("order">=0),
        is_optional boolean NOT NULL DEFAULT false, maps_to_analytic_stage analytic_stage NOT NULL,
        is_active boolean NOT NULL DEFAULT true, UNIQUE(vacancy_id,code), UNIQUE(vacancy_id,"order")
      );
      CREATE TABLE vacancy_status_history (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vacancy_id uuid NOT NULL REFERENCES vacancies(id) ON DELETE CASCADE,
        from_status vacancy_status NULL, to_status vacancy_status NOT NULL, reason text NULL,
        changed_by uuid NOT NULL REFERENCES users(id), changed_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX vacancy_history_vacancy_idx ON vacancy_status_history(vacancy_id);
      CREATE TABLE hiring_plan (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vacancy_id uuid NOT NULL REFERENCES vacancies(id) ON DELETE CASCADE,
        period_id uuid NOT NULL REFERENCES reporting_periods(id), planned_positions integer NOT NULL CHECK(planned_positions>=0),
        updated_by uuid NOT NULL REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(vacancy_id,period_id)
      );
      CREATE TABLE expenses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vacancy_id uuid NULL REFERENCES vacancies(id),
        source_id uuid NULL REFERENCES sources(id), period_id uuid NOT NULL REFERENCES reporting_periods(id),
        category expense_category NOT NULL, amount numeric(12,2) NOT NULL CHECK(amount>=0),
        currency varchar(3) NOT NULL DEFAULT 'RUB', comment text NULL,
        created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE vacancy_view_stats (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vacancy_id uuid NOT NULL REFERENCES vacancies(id) ON DELETE CASCADE,
        period_id uuid NOT NULL REFERENCES reporting_periods(id), source_id uuid NULL REFERENCES sources(id),
        views integer NOT NULL CHECK(views>=0), imported_from varchar(32) NULL,
        imported_at timestamptz NOT NULL DEFAULT now(), UNIQUE NULLS NOT DISTINCT(vacancy_id,period_id,source_id)
      );
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE vacancy_view_stats, expenses, hiring_plan, vacancy_status_history, vacancy_stages;
      DROP TABLE vacancies, stage_templates;
      ALTER TABLE users DROP COLUMN department_id;
      DROP TABLE departments;
      DROP TYPE expense_category, vacancy_status, vacancy_priority, analytic_stage, funnel_type;`);
  }
}
