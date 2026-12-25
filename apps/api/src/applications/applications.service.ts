import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { insertRow } from '../vacancies/vacancies.service';
import {
  Actor,
  ApplicationRow,
  applicationWrite,
  checkDepartment,
  readApplication,
  updateApplication,
} from './application-access';
import {
  ApplicationEventDto,
  ApplicationQuery,
  CreateApplicationDto,
  HireDto,
  IsResultDto,
  OfferDto,
  RejectDto,
  RevertDto,
  TransitionDto,
} from './applications.dto';
interface Stage {
  id: string;
  name: string;
  order: number;
  is_optional: boolean;
  is_active: boolean;
  maps_to_analytic_stage: string;
}
@Injectable()
export class ApplicationsService {
  constructor(private readonly db: DataSource) {}
  get(id: string, actor: Actor) {
    return readApplication(this.db.manager, id, actor);
  }
  async list(q: ApplicationQuery, actor: Actor) {
    const values: unknown[] = [];
    const conditions: string[] = [];
    const add = (field: string, value: unknown) => {
      values.push(value);
      conditions.push(`${field}=$${values.length}`);
    };
    if (actor.role === 'manager') {
      if (!actor.department_id) return { items: [], total: 0, page: q.page, limit: q.limit };
      add('v.department_id', actor.department_id);
    }
    for (const key of ['candidate_id', 'vacancy_id', 'status', 'search_type'] as const)
      if (q[key]) add(`a.${key}`, q[key]);
    if (q.stage_id) add('a.current_stage_id', q.stage_id);
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [result] = await this.db.query(
      `WITH filtered AS (SELECT a.* FROM applications a JOIN vacancies v ON v.id=a.vacancy_id ${where})
      SELECT (SELECT count(*)::int FROM filtered) AS total,
      COALESCE((SELECT jsonb_agg(r) FROM (SELECT * FROM filtered ORDER BY applied_at DESC,id LIMIT $${values.length + 1} OFFSET $${values.length + 2}) r),'[]'::jsonb) AS items`,
      [...values, q.limit, (q.page - 1) * q.limit],
    );
    return { ...result, page: q.page, limit: q.limit };
  }
  async create(dto: CreateApplicationDto, actor: Actor) {
    return applicationWrite(this.db, async (m) => {
      const [v] = await m.query<{ status: string }[]>(
        'SELECT status FROM vacancies WHERE id=$1 FOR UPDATE',
        [dto.vacancy_id],
      );
      if (!v) throw new BadRequestException('Вакансия не найдена.');
      if (v.status === 'closed')
        throw new BadRequestException('Нельзя создать отклик на закрытую вакансию.');
      // Paused vacancies intentionally accept new applications.
      if (
        !(await m.query('SELECT id FROM candidates WHERE id=$1 FOR KEY SHARE', [dto.candidate_id]))
          .length
      )
        throw new BadRequestException('Кандидат не найден.');
      if (
        dto.source_id &&
        !(await m.query('SELECT id FROM sources WHERE id=$1 FOR KEY SHARE', [dto.source_id])).length
      )
        throw new BadRequestException('Источник не найден.');
      const [stage] = await m.query<Stage[]>(
        'SELECT * FROM vacancy_stages WHERE vacancy_id=$1 AND is_active ORDER BY "order" LIMIT 1',
        [dto.vacancy_id],
      );
      if (!stage) throw new BadRequestException('У вакансии нет активных этапов.');
      const existing_active = await m.query(
        "SELECT * FROM applications WHERE candidate_id=$1 AND vacancy_id=$2 AND status='active' ORDER BY applied_at,id",
        [dto.candidate_id, dto.vacancy_id],
      );
      const at = await this.now(m);
      const row = await insertRow<ApplicationRow>(m, 'applications', {
        ...dto,
        current_stage_id: stage.id,
        applied_at: at,
        created_at: at,
        updated_at: at,
      });
      await this.event(m, row, 'enter', actor, at, { from_stage_id: null, to_stage_id: stage.id });
      return { ...row, existing_active };
    });
  }
  private async now(m: EntityManager): Promise<string> {
    const [row] = await m.query<{ at: string }[]>('SELECT clock_timestamp()::text AS at');
    return row.at;
  }
  private async lock(m: EntityManager, id: string, actor: Actor) {
    const [reference] = await m.query<{ vacancy_id: string }[]>(
      'SELECT vacancy_id FROM applications WHERE id=$1',
      [id],
    );
    if (!reference) throw new NotFoundException('Application не найден.');
    // Same lock order as stage mutation: vacancy first, then application.
    const [v] = await m.query<{ department_id: string }[]>(
      'SELECT department_id FROM vacancies WHERE id=$1 FOR UPDATE',
      [reference.vacancy_id],
    );
    if (!v) throw new NotFoundException('Вакансия не найдена.');
    checkDepartment(v.department_id, actor);
    const [row] = await m.query<ApplicationRow[]>(
      'SELECT * FROM applications WHERE id=$1 FOR UPDATE',
      [id],
    );
    if (!row) throw new NotFoundException('Application не найден.');
    return row;
  }
  private active(row: ApplicationRow) {
    if (row.status !== 'active')
      throw new ConflictException('Действие доступно только для active application.');
    if (!row.current_stage_id)
      throw new ConflictException('У active application отсутствует текущий этап.');
  }
  private async duration(m: EntityManager, row: ApplicationRow, at: string): Promise<number> {
    const [entry] = await m.query<{ duration: number }[]>(
      `SELECT GREATEST(0,FLOOR(EXTRACT(EPOCH FROM ($3::timestamptz-occurred_at))))::int AS duration
      FROM stage_events WHERE application_id=$1 AND to_stage_id=$2 AND event_type IN ('enter','transition','skip','revert','hire','offer') AND (event_type<>'offer' OR from_stage_id IS DISTINCT FROM to_stage_id)
      ORDER BY occurred_at DESC,id DESC LIMIT 1`,
      [row.id, row.current_stage_id, at],
    );
    if (!entry) throw new ConflictException('Не найдено событие входа на текущий этап.');
    return entry.duration;
  }
  private event(
    m: EntityManager,
    row: ApplicationRow,
    type: string,
    actor: Actor,
    at: string,
    extra: Record<string, unknown> = {},
  ) {
    return insertRow(m, 'stage_events', {
      application_id: row.id,
      event_type: type,
      from_stage_id: row.current_stage_id,
      to_stage_id: row.current_stage_id,
      occurred_at: at,
      user_id: actor.id,
      ...extra,
    });
  }
  private mutate(
    id: string,
    actor: Actor,
    work: (m: EntityManager, row: ApplicationRow, at: string) => Promise<ApplicationRow>,
    hired = false,
  ) {
    return applicationWrite(this.db, async (m) => {
      const row = await this.lock(m, id, actor);
      if (hired) {
        if (row.status !== 'hired')
          throw new ConflictException('Результат ИС доступен только для hired application.');
      } else this.active(row);
      return work(m, row, await this.now(m));
    });
  }
  transition(id: string, dto: TransitionDto | RevertDto, actor: Actor, revert = false) {
    return this.mutate(id, actor, async (m, row, at) => {
      const stages = await m.query<Stage[]>(
        'SELECT * FROM vacancy_stages WHERE vacancy_id=$1 ORDER BY "order"',
        [row.vacancy_id],
      );
      const current = stages.find((s) => s.id === row.current_stage_id);
      const target = stages.find((s) => s.id === dto.to_stage_id.toLowerCase() && s.is_active);
      if (!current || !target)
        throw new BadRequestException('Целевой этап должен быть активным этапом этой вакансии.');
      let type = 'transition';
      if (revert) {
        if (!dto.comment?.trim() || target.order >= current.order)
          throw new BadRequestException('Возврат требует комментарий и более ранний этап.');
        type = 'revert';
      } else {
        if (target.order <= current.order)
          throw new BadRequestException('Переход назад возможен только через /revert.');
        const skipped = stages.filter(
          (s) => s.is_active && s.order > current.order && s.order < target.order,
        );
        if (skipped.some((s) => !s.is_optional))
          throw new BadRequestException(
            `Следующий доступный этап: ${stages.find((s) => s.is_active && s.order > current.order)?.name}. Обязательные этапы нельзя пропускать.`,
          );
        if (skipped.length) type = 'skip';
      }
      const duration = await this.duration(m, row, at);
      await this.event(m, row, type, actor, at, {
        to_stage_id: target.id,
        comment: dto.comment,
        duration_on_prev_stage_seconds: duration,
      });
      return updateApplication(m, id, { current_stage_id: target.id, updated_at: at });
    });
  }
  reject(id: string, dto: RejectDto, actor: Actor) {
    return this.mutate(id, actor, async (m, row, at) => {
      const [reason] = await m.query<{ side: string }[]>(
        'SELECT side FROM reject_reasons WHERE id=$1 FOR SHARE',
        [dto.rejection_reason_id],
      );
      if (!reason || !['any', dto.rejection_side].includes(reason.side))
        throw new BadRequestException('Причина отказа не найдена или не соответствует стороне.');
      await this.event(m, row, 'reject', actor, at, {
        to_stage_id: null,
        reason_id: dto.rejection_reason_id,
        comment: dto.comment,
        duration_on_prev_stage_seconds: await this.duration(m, row, at),
      });
      return updateApplication(m, id, {
        status: 'rejected',
        closed_at: at,
        rejection_side: dto.rejection_side,
        rejection_reason_id: dto.rejection_reason_id,
        rejection_comment: dto.comment ?? null,
        updated_at: at,
      });
    });
  }
  recordEvent(id: string, dto: ApplicationEventDto, actor: Actor) {
    return this.mutate(id, actor, async (m, row, at) => {
      const column = {
        no_show: 'no_show_count',
        reschedule: 'reschedule_count',
        no_answer: 'no_answer_count',
      }[dto.type];
      await this.event(m, row, dto.type, actor, at, {
        comment: dto.comment,
        duration_on_prev_stage_seconds: null,
      });
      return updateApplication(m, id, { [column]: Number(row[column]) + 1, updated_at: at });
    });
  }
  offer(id: string, dto: OfferDto, actor: Actor) {
    return this.mutate(id, actor, async (m, row, at) => {
      const decision = dto.offer_decision ?? row.offer_decision ?? 'pending';
      const reason =
        decision === 'declined' ? (dto.offer_declined_reason ?? row.offer_declined_reason) : null;
      if (decision === 'declined' && !reason?.trim())
        throw new BadRequestException('Для отклонённого оффера обязательна причина.');
      const fields = {
        offer_sent_at: dto.offer_sent_at ?? row.offer_sent_at ?? at,
        offer_decision: decision,
        offer_declined_reason: reason,
      };
      const stages = await m.query<Stage[]>(
        'SELECT * FROM vacancy_stages WHERE vacancy_id=$1 ORDER BY "order"',
        [row.vacancy_id],
      );
      const current = stages.find((s) => s.id === row.current_stage_id);
      const offer = stages.find((s) => s.is_active && s.maps_to_analytic_stage === 'OFFERS');
      if (!current || !offer)
        throw new BadRequestException('У вакансии нет активного этапа оффера.');
      const moves = current.order < offer.order;
      const target = moves ? offer.id : row.current_stage_id;
      await this.event(m, row, 'offer', actor, at, {
        to_stage_id: target,
        duration_on_prev_stage_seconds: moves ? await this.duration(m, row, at) : null,
        meta: JSON.stringify(fields),
      });
      return updateApplication(m, id, { ...fields, current_stage_id: target, updated_at: at });
    });
  }
  hire(id: string, dto: HireDto, actor: Actor) {
    return this.mutate(id, actor, async (m, row, at) => {
      const [target] = await m.query<Stage[]>(
        'SELECT * FROM vacancy_stages WHERE vacancy_id=$1 AND is_active AND maps_to_analytic_stage=\'HIRED\' ORDER BY "order" LIMIT 1',
        [row.vacancy_id],
      );
      const to = target?.id ?? row.current_stage_id;
      await this.event(m, row, 'hire', actor, at, {
        to_stage_id: to,
        duration_on_prev_stage_seconds: await this.duration(m, row, at),
        meta: JSON.stringify({ exit_date: dto.exit_date }),
      });
      return updateApplication(m, id, {
        current_stage_id: to,
        status: 'hired',
        exit_date: dto.exit_date,
        closed_at: `${dto.exit_date}T00:00:00.000Z`,
        is_result: dto.is_result ?? 'pending',
        updated_at: at,
      });
    });
  }
  isResult(id: string, dto: IsResultDto, actor: Actor) {
    return this.mutate(
      id,
      actor,
      async (m, row, at) => {
        await this.event(m, row, 'is_result', actor, at, { meta: JSON.stringify(dto) });
        return updateApplication(m, id, { ...dto, updated_at: at });
      },
      true,
    );
  }
  async timeline(id: string, actor: Actor) {
    const row = await this.get(id, actor);
    const records = await this.db.query<{ entry: unknown }[]>(
      `SELECT entry FROM (
      SELECT e.occurred_at,e.id,'event' AS kind,to_jsonb(e)||jsonb_build_object(
        'kind','event','reason_name',r.name,'rejection_side',CASE WHEN e.event_type='reject' THEN a.rejection_side END,
        'offer_decision',CASE WHEN e.event_type='offer' THEN COALESCE(e.meta->>'offer_decision',a.offer_decision::text) END,
        'offer_declined_reason',CASE WHEN e.event_type='offer' THEN CASE WHEN e.meta ? 'offer_declined_reason' THEN e.meta->>'offer_declined_reason' ELSE a.offer_declined_reason END END,
        'exit_date',CASE WHEN e.event_type='hire' THEN COALESCE(e.meta->>'exit_date',a.exit_date::text) END) AS entry
      FROM stage_events e JOIN applications a ON a.id=e.application_id LEFT JOIN reject_reasons r ON r.id=e.reason_id WHERE application_id=$1
      UNION ALL
      SELECT created_at AS occurred_at,id,'comment' AS kind,to_jsonb(c)||jsonb_build_object('kind','comment','occurred_at',created_at) AS entry
      FROM comments c WHERE (entity_type='application' AND entity_id=$1) OR (entity_type='candidate' AND entity_id=$2)
      ) timeline ORDER BY occurred_at,id,kind`,
      [id, row.candidate_id],
    );
    return records.map((r) => r.entry);
  }
}
