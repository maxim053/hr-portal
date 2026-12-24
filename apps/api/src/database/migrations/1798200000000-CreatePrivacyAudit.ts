import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePrivacyAudit1798200000000 implements MigrationInterface {
  name = 'CreatePrivacyAudit1798200000000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE audit_log (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id),
        entity_type varchar(64) NOT NULL, entity_id uuid, action varchar(64) NOT NULL,
        "before" jsonb, "after" jsonb, ip varchar(64),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX audit_log_entity_idx ON audit_log(entity_type,entity_id);
      CREATE INDEX audit_log_created_idx ON audit_log(created_at);
      CREATE INDEX audit_log_user_idx ON audit_log(user_id);
      ALTER TABLE candidates ALTER COLUMN pd_retention_until SET DEFAULT
        ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date +
          COALESCE(NULLIF(current_setting('app.pd_retention_days',true),''),'365')::integer);
      CREATE INDEX candidates_retention_idx ON candidates(pd_retention_until) WHERE NOT is_anonymized;

      CREATE FUNCTION audit_changes() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE old_data jsonb; new_data jsonb; fields jsonb; kind text; verb text;
        target uuid; actor uuid;
      BEGIN
        new_data := to_jsonb(NEW);
        old_data := CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
        SELECT COALESCE(jsonb_agg(key ORDER BY key),'[]'::jsonb) INTO fields
          FROM jsonb_each(new_data) WHERE old_data->key IS DISTINCT FROM value;
        actor := NULLIF(current_setting('app.user_id',true),'')::uuid;
        target := NEW.id;
        IF TG_TABLE_NAME='candidates' THEN
          IF TG_OP='UPDATE' AND NOT OLD.is_anonymized AND NEW.is_anonymized THEN
            RETURN NEW; -- PrivacyService logs counts after all related texts are scrubbed.
          END IF;
          kind := 'candidate'; verb := CASE WHEN TG_OP='INSERT' THEN 'candidate_created' ELSE 'candidate_updated' END;
        ELSIF TG_TABLE_NAME='users' THEN
          kind := 'user'; verb := CASE WHEN TG_OP='INSERT' THEN 'user_created' ELSE 'user_updated' END;
        ELSIF TG_TABLE_NAME='vacancies' THEN
          IF TG_OP='UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
          kind := 'vacancy'; verb := CASE WHEN TG_OP='INSERT' AND NOT NEW.is_reopen THEN 'vacancy_created' ELSE 'vacancy_status_changed' END; fields := '["status"]'::jsonb;
        ELSE
          kind := 'application'; target := NEW.application_id;
          verb := 'application_' || NEW.event_type::text;
          actor := COALESCE(actor,NEW.user_id);
        END IF;
        IF fields='[]'::jsonb THEN RETURN NEW; END IF;
        INSERT INTO audit_log(user_id,entity_type,entity_id,action,"before","after",ip)
          VALUES(actor,kind,target,verb,
            CASE WHEN TG_OP='UPDATE' THEN jsonb_build_object('fields',fields) ELSE NULL END,
            jsonb_build_object('fields',fields),NULLIF(current_setting('app.ip',true),''));
        RETURN NEW;
      END $$;
      CREATE TRIGGER candidates_audit AFTER INSERT OR UPDATE ON candidates FOR EACH ROW EXECUTE FUNCTION audit_changes();
      CREATE TRIGGER users_audit AFTER INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION audit_changes();
      CREATE TRIGGER vacancies_audit AFTER INSERT OR UPDATE OF status ON vacancies FOR EACH ROW EXECUTE FUNCTION audit_changes();
      CREATE FUNCTION audit_candidate_tags() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO audit_log(user_id,entity_type,entity_id,action,"after",ip)
          VALUES(NULLIF(current_setting('app.user_id',true),'')::uuid,'candidate',
            CASE WHEN TG_OP='DELETE' THEN OLD.candidate_id ELSE NEW.candidate_id END,
            'candidate_updated','{"fields":["tag_ids"]}'::jsonb,NULLIF(current_setting('app.ip',true),''));
        RETURN NULL;
      END $$;
      CREATE TRIGGER candidate_tags_audit AFTER INSERT OR DELETE ON candidate_tags FOR EACH ROW EXECUTE FUNCTION audit_candidate_tags();
      CREATE TRIGGER stage_events_audit AFTER INSERT ON stage_events FOR EACH ROW EXECUTE FUNCTION audit_changes();
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TRIGGER candidate_tags_audit ON candidate_tags;
      DROP FUNCTION audit_candidate_tags();
      DROP TRIGGER stage_events_audit ON stage_events;
      DROP TRIGGER vacancies_audit ON vacancies;
      DROP TRIGGER users_audit ON users;
      DROP TRIGGER candidates_audit ON candidates;
      DROP FUNCTION audit_changes();
      DROP INDEX candidates_retention_idx;
      ALTER TABLE candidates ALTER COLUMN pd_retention_until DROP DEFAULT;
      DROP TABLE audit_log;
    `);
  }
}
