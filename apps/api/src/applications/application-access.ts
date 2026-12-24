import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
export type Actor = AuthenticatedRequest['user'];
export interface ApplicationRow extends Record<string, unknown> {
  id: string;
  vacancy_id: string;
  candidate_id: string;
  current_stage_id: string | null;
  status: 'active' | 'hired' | 'rejected' | 'withdrawn';
  offer_sent_at: Date | null;
  offer_decision: string | null;
  offer_declined_reason: string | null;
}
export function checkDepartment(department: string, actor: Actor) {
  if (actor.role === 'manager' && (!actor.department_id || actor.department_id !== department))
    throw new ForbiddenException('Доступ разрешён только в своём отделе.');
}
export async function readApplication(m: EntityManager, id: string, actor: Actor) {
  const [row] = await m.query<(ApplicationRow & { department_id: string })[]>(
    `SELECT a.*,a.exit_date::text AS exit_date,a.is_completed_at::text AS is_completed_at,v.department_id FROM applications a JOIN vacancies v ON v.id=a.vacancy_id WHERE a.id=$1`,
    [id],
  );
  if (!row) throw new NotFoundException('Application не найден.');
  checkDepartment(row.department_id, actor);
  const { department_id, ...result } = row;
  void department_id;
  return result as ApplicationRow;
}
export async function applicationWrite<T>(db: DataSource, work: (m: EntityManager) => Promise<T>) {
  try {
    return await db.transaction(work);
  } catch (error) {
    if (error instanceof QueryFailedError) {
      const code = (error.driverError as { code?: string }).code;
      if (['23503', '23514', '23502', '22003', '22007', '22008'].includes(code ?? ''))
        throw new BadRequestException('Некорректные данные или связанная запись не существует.');
    }
    throw error;
  }
}
export async function updateApplication(
  m: EntityManager,
  id: string,
  fields: Record<string, unknown>,
) {
  const values = Object.entries(fields).filter(([, v]) => v !== undefined);
  const [rows] = await m.query<[ApplicationRow[], number]>(
    `UPDATE applications SET ${values.map(([k], i) => `"${k}"=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *,exit_date::text AS exit_date,is_completed_at::text AS is_completed_at`,
    [id, ...values.map(([, v]) => v)],
  );
  return rows[0];
}
