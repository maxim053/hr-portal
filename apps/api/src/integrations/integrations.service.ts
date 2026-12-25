import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Actor } from '../applications/application-access';
import { insertRow } from '../vacancies/vacancies.service';
import { candidateDto, intakeCandidate } from '../imports/intake-candidate';
import { ChannelAdapter, ChannelApplication } from './channel-adapter';
import { HhAdapter } from './hh-adapter';
import { AvitoAdapter } from './avito-adapter';
@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);
  constructor(private readonly db: DataSource) {}
  adapter(channel: string): ChannelAdapter {
    if (channel === 'hh') return new HhAdapter();
    if (channel === 'avito') return new AvitoAdapter();
    throw new NotFoundException('Неизвестный канал.');
  }
  async status(channel: string) {
    const adapter = this.adapter(channel);
    const [row] = await this.db.query('SELECT * FROM integration_configs WHERE channel=$1', [
      channel,
    ]);
    return {
      ...row,
      mode: adapter.mode,
      capabilities: {
        vacancies: channel === 'hh',
        applications: channel === 'hh',
        push_status: adapter.mode === 'mock',
        view_stats: adapter.mode === 'mock',
      },
      ...(channel === 'avito' ? { note: 'pending API; используйте CSV' } : {}),
    };
  }
  async list() {
    return Promise.all(['hh', 'avito'].map((c) => this.status(c)));
  }
  async sync(channel: string, actor: Actor, since?: string) {
    const adapter = this.adapter(channel);
    const runner = this.db.createQueryRunner();
    await runner.connect();
    let locked = false;
    const created_items: { candidate_id: string; application_id: string; full_name: string }[] = [];
    try {
      const [lock] = await runner.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [
        `integration:${channel}`,
      ]);
      if (!lock.locked) throw new ConflictException('Синхронизация уже выполняется.');
      locked = true;
      await runner.query(
        "UPDATE integration_configs SET status='running',started_at=clock_timestamp(),finished_at=NULL,last_error=NULL,summary='{}'::jsonb WHERE channel=$1",
        [channel],
      );
      if (adapter.mode === 'pending') {
        await runner.query(
          "UPDATE integration_configs SET status='pending',finished_at=clock_timestamp(),summary=$2 WHERE channel=$1",
          [channel, JSON.stringify({ message: 'pending API; используйте CSV' })],
        );
        return this.status(channel);
      }
      const vacancies = await adapter.fetchVacancies();
      const applications = await adapter.fetchApplications(since);
      const summary = {
        vacancies: vacancies.length,
        applications: applications.length,
        created: 0,
        skipped: 0,
        unmapped: 0,
        errors: 0,
      };
      for (const vacancy of vacancies) {
        const local = await this.db.query<{ id: string }[]>(
          'SELECT id FROM vacancies WHERE title=$1',
          [vacancy.title],
        );
        await this.db.query(
          `INSERT INTO integration_items(channel,kind,external_id,payload,local_id) VALUES($1,'vacancy',$2,$3,$4)
          ON CONFLICT(channel,kind,external_id) DO UPDATE SET payload=EXCLUDED.payload,local_id=COALESCE(integration_items.local_id,EXCLUDED.local_id),updated_at=now()`,
          [channel, vacancy.id, JSON.stringify(vacancy), local.length === 1 ? local[0].id : null],
        );
      }
      for (const application of applications) {
        try {
          const existing = await this.db.query(
            "SELECT local_id FROM integration_items WHERE channel=$1 AND kind='application' AND external_id=$2",
            [channel, application.id],
          );
          if (existing[0]?.local_id) {
            summary.skipped++;
            continue;
          }
          const resume = await adapter.fetchResume(application.resume_id);
          const result = await this.db.transaction((m) =>
            this.receive(m, channel, application, resume, actor),
          );
          summary[result]++;
          if (result === 'created') {
            const items = await this.db.query(
              `SELECT a.id AS application_id,c.id AS candidate_id,c.full_name
              FROM integration_items i JOIN applications a ON a.id=i.local_id JOIN candidates c ON c.id=a.candidate_id
              WHERE i.channel=$1 AND i.kind='application' AND i.external_id=$2`,
              [channel, application.id],
            );
            created_items.push(...items);
          }
        } catch {
          summary.errors++;
          this.logger.warn(`${channel}: application could not be imported`);
        }
      }
      await runner.query(
        `UPDATE integration_configs SET status=$2::varchar,finished_at=clock_timestamp(),last_success_at=CASE WHEN $2::varchar='success' THEN clock_timestamp() ELSE last_success_at END,summary=$3 WHERE channel=$1`,
        [
          channel,
          summary.errors ? 'partial' : summary.unmapped ? 'pending_mapping' : 'success',
          JSON.stringify(summary),
        ],
      );
    } catch (error) {
      if (error instanceof ConflictException || !locked) throw error;
      const safe =
        error instanceof Error && /^HH_[A-Z0-9_]+$/.test(error.message)
          ? error.message
          : 'SYNC_FAILED';
      this.logger.warn(`${channel}: ${safe}`);
      await runner.query(
        "UPDATE integration_configs SET status='error',finished_at=clock_timestamp(),last_error=$2 WHERE channel=$1",
        [channel, safe],
      );
    } finally {
      if (locked)
        await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [`integration:${channel}`]);
      await runner.release();
    }
    return { ...(await this.status(channel)), created_items };
  }
  private async receive(
    m: EntityManager,
    channel: string,
    a: ChannelApplication,
    resume: object,
    actor: Actor,
  ): Promise<'created' | 'unmapped'> {
    const [mapped] = await m.query<{ local_id: string | null }[]>(
      "SELECT local_id FROM integration_items WHERE channel=$1 AND kind='vacancy' AND external_id=$2",
      [channel, a.vacancy_id],
    );
    let localId: string | null = null;
    if (mapped?.local_id) {
      const [vacancy] = await m.query<{ status: string }[]>(
        'SELECT status FROM vacancies WHERE id=$1 FOR UPDATE',
        [mapped.local_id],
      );
      const [stage] = await m.query<{ id: string }[]>(
        'SELECT id FROM vacancy_stages WHERE vacancy_id=$1 AND is_active ORDER BY "order" LIMIT 1',
        [mapped.local_id],
      );
      if (vacancy && vacancy.status !== 'closed' && stage) {
        const [source] = await m.query<{ id: string }[]>('SELECT id FROM sources WHERE code=$1', [
          channel,
        ]);
        if (!source) throw new Error('source missing');
        const { id: externalId, ...fields } = resume as Record<string, unknown>;
        void externalId;
        const candidate = await intakeCandidate(
          m,
          candidateDto({ ...fields, source_id: source.id, source_detail: channel }),
        );
        const [time] = await m.query<{ at: string }[]>('SELECT clock_timestamp()::text AS at');
        const row = await insertRow<{ id: string }>(m, 'applications', {
          candidate_id: candidate.candidate.id,
          vacancy_id: mapped.local_id,
          source_id: source.id,
          source_detail: `${channel}:${a.id}`,
          search_type: 'inbound',
          current_stage_id: stage.id,
          applied_at: time.at,
          created_at: time.at,
          updated_at: time.at,
        });
        await insertRow(m, 'stage_events', {
          application_id: row.id,
          event_type: 'enter',
          to_stage_id: stage.id,
          occurred_at: time.at,
          user_id: actor.id,
          meta: JSON.stringify({ channel, external_id: a.id, external_created_at: a.created_at }),
        });
        localId = row.id;
      }
    }
    await m.query(
      `INSERT INTO integration_items(channel,kind,external_id,payload,local_id) VALUES($1,'application',$2,$3,$4)
      ON CONFLICT(channel,kind,external_id) DO UPDATE SET payload=EXCLUDED.payload,local_id=EXCLUDED.local_id,updated_at=now()`,
      [channel, a.id, JSON.stringify({ application: a, resume }), localId],
    );
    return localId ? 'created' : 'unmapped';
  }
}
