import { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateApplications1798150000000 implements MigrationInterface {
  name = 'CreateApplications1798150000000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TYPE application_search_type AS ENUM ('inbound','cold');
      CREATE TYPE application_status AS ENUM ('active','hired','rejected','withdrawn');
      CREATE TYPE application_rejection_side AS ENUM ('company','candidate');
      CREATE TYPE application_offer_decision AS ENUM ('pending','accepted','declined');
      CREATE TYPE application_is_result AS ENUM ('pending','passed','failed','early_termination');
      CREATE TYPE stage_event_type AS ENUM ('enter','transition','skip','revert','reject','no_show','reschedule','no_answer','comment','offer','hire','is_result');
      CREATE TYPE comment_entity_type AS ENUM ('candidate','application','vacancy');
      CREATE TABLE applications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        candidate_id uuid NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        vacancy_id uuid NOT NULL REFERENCES vacancies(id) ON DELETE CASCADE,
        source_id uuid REFERENCES sources(id), source_detail varchar(255),
        search_type application_search_type NOT NULL,
        current_stage_id uuid REFERENCES vacancy_stages(id),
        status application_status NOT NULL DEFAULT 'active',
        applied_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz,
        rejection_side application_rejection_side, rejection_reason_id uuid REFERENCES reject_reasons(id),
        rejection_comment text,
        no_show_count integer NOT NULL DEFAULT 0 CHECK(no_show_count>=0),
        reschedule_count integer NOT NULL DEFAULT 0 CHECK(reschedule_count>=0),
        no_answer_count integer NOT NULL DEFAULT 0 CHECK(no_answer_count>=0),
        offer_sent_at timestamptz, offer_decision application_offer_decision, offer_declined_reason text,
        exit_date date, is_result application_is_result, is_completed_at date,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT applications_active_stage_check CHECK(status <> 'active' OR current_stage_id IS NOT NULL)
      );
      CREATE INDEX applications_candidate_idx ON applications(candidate_id);
      CREATE INDEX applications_vacancy_idx ON applications(vacancy_id);
      CREATE INDEX applications_stage_idx ON applications(current_stage_id);
      CREATE INDEX applications_status_idx ON applications(status);
      CREATE INDEX applications_vacancy_status_idx ON applications(vacancy_id,status);
      CREATE TABLE stage_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        event_type stage_event_type NOT NULL,
        from_stage_id uuid REFERENCES vacancy_stages(id), to_stage_id uuid REFERENCES vacancy_stages(id),
        occurred_at timestamptz NOT NULL DEFAULT now(),
        duration_on_prev_stage_seconds integer CHECK(duration_on_prev_stage_seconds>=0),
        reason_id uuid REFERENCES reject_reasons(id), comment text, user_id uuid REFERENCES users(id),
        meta jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(meta)='object')
      );
      CREATE INDEX stage_events_application_idx ON stage_events(application_id);
      CREATE INDEX stage_events_occurred_idx ON stage_events(occurred_at);
      CREATE INDEX stage_events_application_occurred_idx ON stage_events(application_id,occurred_at);
      CREATE INDEX stage_events_from_idx ON stage_events(from_stage_id);
      CREATE INDEX stage_events_to_idx ON stage_events(to_stage_id);
      CREATE TABLE comments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_type comment_entity_type NOT NULL,
        entity_id uuid NOT NULL, author_id uuid NOT NULL REFERENCES users(id),
        text text NOT NULL CHECK(length(btrim(text))>0), is_internal boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX comments_entity_idx ON comments(entity_type,entity_id);
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE comments, stage_events, applications;
      DROP TYPE comment_entity_type, stage_event_type, application_is_result,
      application_offer_decision, application_rejection_side, application_status, application_search_type;`);
  }
}
