import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { auditContext } from './audit.context';
import { AuditQuery } from './audit.dto';

type Snapshot = {
  fields?: string[];
  counts?: Partial<
    Record<'applications' | 'comments' | 'stage_events' | 'integration_items', number>
  >;
};
export interface AuditInput {
  userId?: string | null;
  entityType: string;
  entityId?: string | null;
  action: string;
  before?: Snapshot;
  after?: Snapshot;
  ip?: string | null;
}
@Injectable()
export class AuditService {
  constructor(private readonly db: DataSource) {}
  async log(input: AuditInput, manager: EntityManager = this.db.manager) {
    const context = auditContext.getStore();
    const clean = (s?: Snapshot) =>
      s
        ? {
            ...(s.fields ? { fields: s.fields.filter((f) => /^[a-z_]{1,64}$/.test(f)) } : {}),
            ...(s.counts
              ? {
                  counts: Object.fromEntries(
                    ['applications', 'comments', 'stage_events', 'integration_items']
                      .filter((k) => Number.isSafeInteger(s.counts?.[k as keyof typeof s.counts]))
                      .map((k) => [k, s.counts?.[k as keyof typeof s.counts]]),
                  ),
                }
              : {}),
          }
        : null;
    const [row] = await manager.query(
      `INSERT INTO audit_log(user_id,entity_type,entity_id,action,"before","after",ip) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        input.userId === undefined ? (context?.userId ?? null) : input.userId,
        input.entityType,
        input.entityId ?? null,
        input.action,
        clean(input.before),
        clean(input.after),
        input.ip === undefined ? (context?.ip ?? null) : input.ip,
      ],
    );
    return row;
  }
  async list(q: AuditQuery) {
    if (q.from && q.to && new Date(q.from) > new Date(q.to))
      throw new BadRequestException('from должен быть не позже to.');
    const values: unknown[] = [];
    const where: string[] = [];
    for (const [column, value, operator] of [
      ['entity_type', q.entity_type, '='],
      ['entity_id', q.entity_id, '='],
      ['user_id', q.user_id, '='],
      ['created_at', q.from, '>='],
      ['created_at', q.to, '<='],
    ]) {
      if (value !== undefined) {
        values.push(value);
        where.push(`${column} ${operator} $${values.length}`);
      }
    }
    const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const [{ total }] = await m.query(
        `SELECT count(*)::int AS total FROM audit_log ${clause}`,
        values,
      );
      const items = await m.query(
        `SELECT * FROM audit_log ${clause} ORDER BY created_at DESC,id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, q.limit, (q.page - 1) * q.limit],
      );
      return { items, total, page: q.page, limit: q.limit };
    });
  }
}
