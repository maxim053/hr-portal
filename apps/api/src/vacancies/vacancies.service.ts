import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import {
  DepartmentDto,
  StageDto,
  StatusDto,
  UpdateDepartmentDto,
  UpdateStageDto,
  UpdateVacancyDto,
  VacancyDto,
  VacancyQuery,
  Status,
} from './vacancies.dto';

type Actor = AuthenticatedRequest['user'];
interface Vacancy extends Record<string, unknown> {
  id: string;
  department_id: string;
  status: Status;
  salary_min: number | null;
  salary_max: number | null;
}
interface Stage extends StageDto {
  id: string;
  vacancy_id: string;
}
const editable = [
  'title',
  'department_id',
  'hr_owner_id',
  'hiring_manager_id',
  'positions_count',
  'priority',
  'salary_min',
  'salary_max',
  'currency',
  'requirements',
  'description',
  'evaluation_criteria',
  'opening_reason',
  'planned_close_at',
];
function pick(value: object, keys: string[]) {
  return Object.fromEntries(
    Object.entries(value).filter(([key, v]) => keys.includes(key) && v !== undefined),
  );
}
// Table/column identifiers below are internal constants; values always use parameters.
export async function insertRow<T>(m: EntityManager, table: string, value: object): Promise<T> {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  const [row] = await m.query<T[]>(
    `INSERT INTO "${table}" (${entries.map(([key]) => `"${key}"`).join(',')}) VALUES (${entries.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
    entries.map(([, v]) => v),
  );
  return row;
}
async function updateRow<T>(
  m: EntityManager,
  table: string,
  id: string,
  value: object,
): Promise<T> {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  const [rows] = await m.query<[T[], number]>(
    `UPDATE "${table}" SET ${entries.map(([key], i) => `"${key}"=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`,
    [id, ...entries.map(([, v]) => v)],
  );
  return rows[0];
}

@Injectable()
export class VacanciesService {
  constructor(private readonly db: DataSource) {}
  private async write<T>(work: (m: EntityManager) => Promise<T>) {
    try {
      return await this.db.transaction(work);
    } catch (error) {
      if (error instanceof QueryFailedError) {
        const code = (error.driverError as { code?: string }).code;
        if (code === '23505')
          throw new ConflictException('Запись с таким именем, code или order уже существует.');
        if (code === '23503')
          throw new BadRequestException('Связанная запись не существует или используется.');
        if (['23514', '23502', '22003', '22007', '22008'].includes(code ?? ''))
          throw new BadRequestException('Некорректные значения полей.');
      }
      throw error;
    }
  }
  private async vacancy(m: EntityManager, id: string, actor: Actor, lock = false) {
    const [row] = await m.query<Vacancy[]>(
      `SELECT v.*,(SELECT name FROM users WHERE id=v.hr_owner_id) AS hr_owner_name,(SELECT name FROM users WHERE id=v.hiring_manager_id) AS hiring_manager_name FROM vacancies v WHERE v.id=$1${lock ? ' FOR UPDATE' : ''}`,
      [id],
    );
    if (!row) throw new NotFoundException('Вакансия не найдена.');
    if (
      actor.role === 'manager' &&
      (!actor.department_id || actor.department_id !== row.department_id)
    )
      throw new ForbiddenException('Доступ разрешён только к вакансиям своего отдела.');
    return row;
  }
  private serialize(row: Vacancy, actor: Actor) {
    const result: Record<string, unknown> = { ...row };
    if (actor.role === 'manager') {
      delete result.salary_min;
      delete result.salary_max;
    }
    return result;
  }
  async list(q: VacancyQuery, actor: Actor) {
    const params: unknown[] = [];
    const conditions: string[] = [];
    const where = (sql: string, value: unknown) => {
      params.push(value);
      conditions.push(sql.replace('?', `$${params.length}`));
    };
    if (actor.role === 'manager') {
      if (!actor.department_id) return { items: [], total: 0, page: q.page, limit: q.limit };
      where('department_id=?', actor.department_id);
    }
    if (q.search) where('title ILIKE ?', `%${q.search.replace(/[\\%_]/g, '\\$&')}%`);
    for (const key of [
      'status',
      'department_id',
      'priority',
      'hr_owner_id',
      'hiring_manager_id',
    ] as const)
      if (q[key]) where(`${key}=?`, q[key]);
    const clause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    // One statement keeps total and items in the same PostgreSQL snapshot.
    const [result] = await this.db.query<{ items: Vacancy[]; total: number }[]>(
      `WITH filtered AS (SELECT v.*,(SELECT name FROM users WHERE id=v.hr_owner_id) AS hr_owner_name,(SELECT name FROM users WHERE id=v.hiring_manager_id) AS hiring_manager_name FROM vacancies v ${clause}) SELECT
      (SELECT count(*)::int FROM filtered) AS total,
      COALESCE((SELECT jsonb_agg(page_rows) FROM (SELECT * FROM filtered ORDER BY created_at DESC,id LIMIT $${params.length + 1} OFFSET $${params.length + 2}) page_rows),'[]'::jsonb) AS items`,
      [...params, q.limit, (q.page - 1) * q.limit],
    );
    return {
      ...result,
      items: result.items.map((row) => this.serialize(row, actor)),
      page: q.page,
      limit: q.limit,
    };
  }
  async get(id: string, actor: Actor, m = this.db.manager) {
    const row = await this.vacancy(m, id, actor);
    const stages = await m.query(
      'SELECT * FROM vacancy_stages WHERE vacancy_id=$1 ORDER BY "order",id',
      [id],
    );
    const status_history = await m.query(
      'SELECT * FROM vacancy_status_history WHERE vacancy_id=$1 ORDER BY changed_at,id',
      [id],
    );
    const hiring_plan = await m.query(
      'SELECT * FROM hiring_plan WHERE vacancy_id=$1 ORDER BY period_id',
      [id],
    );
    return { ...this.serialize(row, actor), stages, status_history, hiring_plan };
  }
  private async validateRefs(m: EntityManager, value: Record<string, unknown>) {
    for (const [key, table] of [
      ['department_id', 'departments'],
      ['hr_owner_id', 'users'],
      ['hiring_manager_id', 'users'],
    ]) {
      if (value[key] === undefined) continue;
      if (!(await m.query(`SELECT id FROM ${table} WHERE id=$1`, [value[key]])).length)
        throw new BadRequestException(`${key}: связанная запись не найдена.`);
    }
    if (
      value.salary_min != null &&
      value.salary_max != null &&
      Number(value.salary_min) > Number(value.salary_max)
    )
      throw new BadRequestException('salary_min должен быть не больше salary_max.');
  }
  private async syncPlan(m: EntityManager, id: string, actor: Actor) {
    await m.query(
      `INSERT INTO hiring_plan(vacancy_id,period_id,planned_positions,updated_by)
      SELECT v.id,p.id,v.positions_count,$2 FROM vacancies v CROSS JOIN LATERAL
      (SELECT id FROM reporting_periods WHERE is_active ORDER BY
        (start_date<=CURRENT_DATE AND end_date>CURRENT_DATE) DESC,
        CASE type WHEN 'month' THEN 0 WHEN 'custom_4week' THEN 1 WHEN 'quarter' THEN 2 ELSE 3 END,start_date,id LIMIT 1) p
      WHERE v.id=$1 ON CONFLICT(vacancy_id,period_id) DO UPDATE SET
        planned_positions=EXCLUDED.planned_positions,updated_by=EXCLUDED.updated_by,updated_at=now()`,
      [id, actor.id],
    );
  }
  async create(dto: VacancyDto, actor: Actor) {
    return this.write(async (m) => {
      const fields = pick(dto, editable);
      await this.validateRefs(m, fields);
      const [template] = await m.query<{ stages: StageDto[] }[]>(
        'SELECT stages FROM stage_templates WHERE code=$1',
        [dto.template_code],
      );
      if (!template) throw new BadRequestException('Шаблон воронки не найден.');
      const row = await insertRow<Vacancy>(m, 'vacancies', fields);
      for (const stage of template.stages)
        await insertRow(m, 'vacancy_stages', {
          ...pick(stage, ['code', 'name', 'order', 'is_optional', 'maps_to_analytic_stage']),
          vacancy_id: row.id,
        });
      await insertRow(m, 'vacancy_status_history', {
        vacancy_id: row.id,
        from_status: null,
        to_status: 'open',
        reason: dto.opening_reason,
        changed_by: actor.id,
      });
      await this.syncPlan(m, row.id, actor);
      return this.get(row.id, actor, m);
    });
  }
  async update(id: string, dto: UpdateVacancyDto, actor: Actor) {
    return this.write(async (m) => {
      const old = await this.vacancy(m, id, actor, true);
      const fields = pick(dto, editable);
      await this.validateRefs(m, { ...old, ...fields });
      await updateRow(m, 'vacancies', id, { ...fields, updated_at: new Date() });
      if (dto.positions_count !== undefined) await this.syncPlan(m, id, actor);
      return this.get(id, actor, m);
    });
  }
  private async clone(m: EntityManager, old: Vacancy, extra: object = {}) {
    const row = await insertRow<Vacancy>(m, 'vacancies', { ...pick(old, editable), ...extra });
    await m.query(
      `INSERT INTO vacancy_stages(vacancy_id,code,name,"order",is_optional,maps_to_analytic_stage,is_active)
      SELECT $2,code,name,"order",is_optional,maps_to_analytic_stage,is_active FROM vacancy_stages WHERE vacancy_id=$1`,
      [old.id, row.id],
    );
    return row;
  }
  async copy(id: string, actor: Actor) {
    return this.write(async (m) => {
      const old = await this.vacancy(m, id, actor, true);
      const row = await this.clone(m, old);
      await this.syncPlan(m, row.id, actor);
      return this.get(row.id, actor, m);
    });
  }
  async status(id: string, dto: StatusDto, actor: Actor) {
    if (['closed', 'paused'].includes(dto.status) && !dto.reason?.trim())
      throw new BadRequestException('Для closed и paused обязательна причина.');
    return this.write(async (m) => {
      const old = await this.vacancy(m, id, actor, true);
      if (old.status === dto.status) return this.get(id, actor, m);
      let target = id;
      let from: Status | null = old.status;
      if (old.status === 'closed') {
        const row = await this.clone(m, old, {
          status: dto.status,
          is_reopen: true,
          reopened_from_vacancy_id: id,
        });
        await this.syncPlan(m, row.id, actor);
        target = row.id;
        from = null;
      } else {
        await updateRow(m, 'vacancies', id, {
          status: dto.status,
          status_changed_at: new Date(),
          updated_at: new Date(),
          ...(dto.status === 'closed'
            ? { actual_close_at: new Date(), closing_reason: dto.reason }
            : {}),
        });
      }
      await insertRow(m, 'vacancy_status_history', {
        vacancy_id: target,
        from_status: from,
        to_status: dto.status,
        reason: dto.reason,
        changed_by: actor.id,
      });
      return this.get(target, actor, m);
    });
  }
  async stages(id: string, actor: Actor) {
    await this.vacancy(this.db.manager, id, actor);
    return this.db.query('SELECT * FROM vacancy_stages WHERE vacancy_id=$1 ORDER BY "order",id', [
      id,
    ]);
  }
  async createStage(id: string, dto: StageDto, actor: Actor) {
    return this.write(async (m) => {
      await this.vacancy(m, id, actor, true);
      return insertRow(m, 'vacancy_stages', { ...dto, vacancy_id: id });
    });
  }
  async updateStage(id: string, stageId: string, dto: UpdateStageDto, actor: Actor) {
    return this.write(async (m) => {
      await this.vacancy(m, id, actor, true);
      const [stage] = await m.query<Stage[]>(
        'SELECT * FROM vacancy_stages WHERE vacancy_id=$1 AND id=$2',
        [id, stageId],
      );
      if (!stage) throw new NotFoundException('Этап не найден.');
      if (!Object.keys(dto).length) return stage;
      return updateRow(m, 'vacancy_stages', stageId, dto);
    });
  }
  async deleteStage(id: string, stageId: string, actor: Actor) {
    return this.write(async (m) => {
      await this.vacancy(m, id, actor, true);
      const [stage] = await m.query<Stage[]>(
        'SELECT * FROM vacancy_stages WHERE vacancy_id=$1 AND id=$2',
        [id, stageId],
      );
      if (!stage) throw new NotFoundException('Этап не найден.');
      await this.assertStageUnused(m, stageId);
      try {
        await m.query('DELETE FROM vacancy_stages WHERE id=$1', [stageId]);
      } catch (error) {
        if (
          error instanceof QueryFailedError &&
          (error.driverError as { code?: string }).code === '23503'
        )
          throw new ConflictException(
            'Этап используется в applications или истории событий и не может быть удалён.',
          );
        throw error;
      }
      return { id: stageId, deleted: true };
    });
  }
  private async assertStageUnused(m: EntityManager, stageId: string): Promise<void> {
    const [row] = await m.query<{ used: boolean }[]>(
      `SELECT EXISTS(SELECT 1 FROM applications WHERE current_stage_id=$1)
      OR EXISTS(SELECT 1 FROM stage_events WHERE from_stage_id=$1 OR to_stage_id=$1) AS used`,
      [stageId],
    );
    if (row.used)
      throw new ConflictException(
        'Этап используется в applications или истории событий и не может быть удалён.',
      );
  }
  departments() {
    return this.db.query('SELECT * FROM departments ORDER BY name,id');
  }
  async department(id: string) {
    const [row] = await this.db.query('SELECT * FROM departments WHERE id=$1', [id]);
    if (!row) throw new NotFoundException('Отдел не найден.');
    return row;
  }
  createDepartment(dto: DepartmentDto) {
    return this.write((m) => insertRow(m, 'departments', dto));
  }
  updateDepartment(id: string, dto: UpdateDepartmentDto) {
    return this.write(async (m) => {
      if (!(await m.query('SELECT id FROM departments WHERE id=$1 FOR UPDATE', [id])).length)
        throw new NotFoundException('Отдел не найден.');
      return updateRow(m, 'departments', id, { ...dto, updated_at: new Date() });
    });
  }
}
