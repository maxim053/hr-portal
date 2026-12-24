import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';

const candidateFields = [
  'id',
  'full_name',
  'email',
  'phone',
  'city',
  'resume_url',
  'resume_text',
  'portfolio_url',
  'experience_summary',
  'skills',
  'salary_expectation',
  'work_format',
  'source_id',
  'source_detail',
  'consent_pd',
  'consent_pd_at',
  'consent_source',
  'pd_retention_until',
  'is_anonymized',
  'anonymized_at',
  'created_at',
  'updated_at',
];
const applicationFields = [
  'id',
  'candidate_id',
  'vacancy_id',
  'source_id',
  'source_detail',
  'search_type',
  'current_stage_id',
  'status',
  'applied_at',
  'closed_at',
  'rejection_side',
  'rejection_reason_id',
  'rejection_comment',
  'no_show_count',
  'reschedule_count',
  'no_answer_count',
  'offer_sent_at',
  'offer_decision',
  'offer_declined_reason',
  'exit_date',
  'is_result',
  'is_completed_at',
  'created_at',
  'updated_at',
];
const pick = (row: Record<string, unknown>, fields: string[]) =>
  Object.fromEntries(fields.map((k) => [k, row[k]]));
@Injectable()
export class PrivacyService {
  constructor(
    private readonly db: DataSource,
    private readonly audit: AuditService,
  ) {}
  private async candidate(m: EntityManager, id: string) {
    const [row] = await m.query('SELECT * FROM candidates WHERE id=$1 FOR UPDATE', [id]);
    if (!row) throw new NotFoundException('Кандидат не найден.');
    return row;
  }
  async anonymize(id: string, retention = false) {
    return this.db.transaction(async (m) => {
      const candidate = await this.candidate(m, id);
      if (candidate.is_anonymized) {
        if (retention) return null;
        throw new ConflictException('Кандидат уже обезличен.');
      }
      if (retention) {
        const [eligible] = await m.query(
          "SELECT pd_retention_until < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AS expired FROM candidates WHERE id=$1",
          [id],
        );
        if (!eligible.expired) return null;
      }
      // Lock the applications before clearing their text and dependent records.
      await m.query('SELECT id FROM applications WHERE candidate_id=$1 ORDER BY id FOR UPDATE', [
        id,
      ]);
      const applications = await m.query(
        `UPDATE applications SET rejection_comment=NULL,offer_declined_reason=NULL,source_detail=NULL WHERE candidate_id=$1 RETURNING id`,
        [id],
      );
      const comments = await m.query(
        `UPDATE comments SET text='[удалено]' WHERE (entity_type='candidate' AND entity_id=$1) OR (entity_type='application' AND entity_id IN(SELECT id FROM applications WHERE candidate_id=$1)) RETURNING id`,
        [id],
      );
      const events = await m.query(
        `UPDATE stage_events SET comment='[удалено]',meta='{}'::jsonb WHERE application_id IN(SELECT id FROM applications WHERE candidate_id=$1) RETURNING id`,
        [id],
      );
      const integrations = await m.query(
        `UPDATE integration_items SET payload='{}'::jsonb WHERE kind='application' AND (local_id IN(SELECT id FROM applications WHERE candidate_id=$1)
        OR (local_id IS NULL AND (($2::text IS NOT NULL AND lower(btrim(payload->'resume'->>'email'))=lower($2))
          OR ($3::text IS NOT NULL AND regexp_replace(payload->'resume'->>'phone','[^+0-9]','','g')=$3)))) RETURNING external_id`,
        [id, candidate.email, candidate.phone],
      );
      // Uploads use memoryStorage; no resume file or resume_file_id exists in this application.
      const rows = await m.query(
        `UPDATE candidates SET full_name='Обезличенный кандидат #'||id::text,
        email=NULL,phone=NULL,city=NULL,resume_url=NULL,resume_text=NULL,portfolio_url=NULL,
        experience_summary=NULL,skills='[]'::jsonb,source_detail=NULL,consent_source=NULL,
        salary_expectation=NULL,work_format=NULL,is_anonymized=true,anonymized_at=now(),updated_at=now()
        WHERE id=$1 RETURNING *`,
        [id],
      );
      // TypeORM PostgreSQL UPDATE returns [rows, affected].
      const row = rows[0][0];
      const audit_log = await this.audit.log(
        {
          entityType: 'candidate',
          entityId: id,
          action: 'candidate_anonymized',
          after: {
            fields: [
              'full_name',
              'email',
              'phone',
              'city',
              'resume_url',
              'resume_text',
              'portfolio_url',
              'experience_summary',
              'skills',
              'source_detail',
              'consent_source',
              'salary_expectation',
              'work_format',
              'is_anonymized',
              'anonymized_at',
            ],
            counts: {
              applications: applications[1],
              comments: comments[1],
              stage_events: events[1],
              integration_items: integrations[1],
            },
          },
        },
        m,
      );
      return { candidate: pick(row, candidateFields), audit_log };
    });
  }
  async exportPd(id: string) {
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const candidate = await this.candidate(m, id);
      const applications = await m.query(
        'SELECT * FROM applications WHERE candidate_id=$1 ORDER BY applied_at,id',
        [id],
      );
      const stage_events = await m.query(
        `SELECT e.id,e.application_id,e.event_type,e.from_stage_id,e.to_stage_id,e.occurred_at,e.duration_on_prev_stage_seconds,e.reason_id,e.comment,e.user_id,e.meta FROM stage_events e JOIN applications a ON a.id=e.application_id WHERE a.candidate_id=$1 ORDER BY e.occurred_at,e.id`,
        [id],
      );
      const comments = await m.query(
        `SELECT id,entity_type,entity_id,author_id,text,is_internal,created_at FROM comments WHERE (entity_type='candidate' AND entity_id=$1) OR (entity_type='application' AND entity_id IN(SELECT id FROM applications WHERE candidate_id=$1)) ORDER BY created_at,id`,
        [id],
      );
      const tags = await m.query(
        'SELECT t.id,t.name FROM tags t JOIN candidate_tags ct ON ct.tag_id=t.id WHERE ct.candidate_id=$1 ORDER BY t.name,t.id',
        [id],
      );
      await this.audit.log(
        { entityType: 'candidate', entityId: id, action: 'candidate_pd_exported' },
        m,
      );
      const stripSecrets = (value: unknown): unknown =>
        Array.isArray(value)
          ? value.map(stripSecrets)
          : value && typeof value === 'object'
            ? Object.fromEntries(
                Object.entries(value)
                  .filter(([k]) => !/(password|token|secret|authorization)/i.test(k))
                  .map(([k, v]) => [k, stripSecrets(v)]),
              )
            : value;
      return {
        candidate: pick(candidate, candidateFields),
        tags,
        applications: applications.map((a: Record<string, unknown>) => pick(a, applicationFields)),
        stage_events: stage_events.map((e: Record<string, unknown>) => ({
          ...e,
          meta: stripSecrets(e.meta),
        })),
        comments,
      };
    });
  }
}
