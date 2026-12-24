import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { DataSource, EntityManager } from 'typeorm';
import { requireFile } from '../resume/upload';
import { candidateDto, intakeCandidate } from './intake-candidate';
import { Actor } from '../applications/application-access';
export type ImportKind = 'candidates' | 'view-stats' | 'expenses' | 'hiring-plan';
const columns: Record<ImportKind, string[]> = {
  candidates: [
    'full_name',
    'email',
    'phone',
    'city',
    'source_code',
    'work_format',
    'salary_expectation',
    'skills',
  ],
  'view-stats': ['vacancy_id', 'vacancy_title', 'period_code', 'source_code', 'views'],
  expenses: [
    'vacancy_id',
    'vacancy_title',
    'period_code',
    'source_code',
    'category',
    'amount',
    'comment',
  ],
  'hiring-plan': ['vacancy_id', 'vacancy_title', 'period_code', 'planned_positions'],
};
const hash = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const int = (value: string, name: string) => {
  if (!/^\d+$/.test(value) || Number(value) > 2147483647)
    throw new BadRequestException(`${name}: ожидается целое число >=0.`);
  return Number(value);
};
@Injectable()
export class ImportsService {
  constructor(private readonly db: DataSource) {}
  async run(kind: ImportKind, file: Express.Multer.File, actor: Actor) {
    requireFile(file);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer);
    } catch {
      throw new BadRequestException('CSV должен быть в UTF-8.');
    }
    let records: { record: string[]; info: { lines: number }; raw: string }[];
    try {
      records = parse(text, {
        bom: true,
        skip_empty_lines: true,
        relax_column_count: true,
        info: true,
        raw: true,
        max_record_size: 65536,
      }) as unknown as typeof records;
    } catch {
      throw new BadRequestException('Некорректный CSV: проверьте кавычки и размер строк.');
    }
    if (records.length < 2 || records.length > 5001)
      throw new BadRequestException('CSV должен содержать заголовок и 1–5000 строк.');
    const headers = records.shift()!.record.map((s) => s.trim());
    if (new Set(headers).size !== headers.length || headers.some((h) => !columns[kind].includes(h)))
      throw new BadRequestException('Повторяющиеся или неизвестные CSV-колонки.');
    const required =
      kind === 'candidates'
        ? ['full_name']
        : kind === 'expenses'
          ? ['period_code', 'category', 'amount']
          : kind === 'view-stats'
            ? ['period_code', 'views']
            : ['period_code', 'planned_positions'];
    if (
      required.some((h) => !headers.includes(h)) ||
      (['view-stats', 'hiring-plan'].includes(kind) &&
        !headers.includes('vacancy_id') &&
        !headers.includes('vacancy_title'))
    )
      throw new BadRequestException('Нет обязательных CSV-колонок.');
    const report = { created: 0, skipped: 0, errors: [] as { line: number; message: string }[] };
    for (const entry of records) {
      const line =
        entry.info.lines -
        (entry.raw.match(/\n/g)?.length ?? 0) +
        (entry.raw.endsWith('\n') ? 1 : 0);
      try {
        if (entry.record.length !== headers.length)
          throw new BadRequestException('Количество полей не совпадает с заголовком.');
        const row = Object.fromEntries(headers.map((h, i) => [h, entry.record[i].trim()]));
        const written = await this.db.transaction((m) => this.row(m, kind, row, actor));
        if (written) report.created++;
        else report.skipped++;
      } catch (error) {
        report.errors.push({
          line,
          message:
            error instanceof HttpException
              ? error.message
              : 'Не удалось сохранить строку: проверьте значения и ссылки.',
        });
      }
    }
    return report;
  }
  private async reference(
    m: EntityManager,
    table: string,
    key: string,
    value: string,
    label: string,
  ) {
    const rows = await m.query<{ id: string }[]>(`SELECT id FROM ${table} WHERE ${key}=$1`, [
      value,
    ]);
    if (rows.length !== 1)
      throw new BadRequestException(`${label}: запись не найдена или неоднозначна.`);
    return rows[0].id;
  }
  private async vacancy(m: EntityManager, r: Record<string, string>, required: boolean) {
    if (r.vacancy_id) {
      if (!/^[a-f0-9-]{36}$/i.test(r.vacancy_id))
        throw new BadRequestException('vacancy_id: неверный UUID.');
      const id = await this.reference(m, 'vacancies', 'id', r.vacancy_id, 'Вакансия');
      if (
        r.vacancy_title &&
        !(await m.query('SELECT id FROM vacancies WHERE id=$1 AND title=$2', [id, r.vacancy_title]))
          .length
      )
        throw new BadRequestException('vacancy_id и vacancy_title не совпадают.');
      return id;
    }
    if (r.vacancy_title)
      return this.reference(m, 'vacancies', 'title', r.vacancy_title, 'Название вакансии');
    if (required) throw new BadRequestException('Нужны vacancy_id или vacancy_title.');
    return null;
  }
  private async row(m: EntityManager, kind: ImportKind, r: Record<string, string>, actor: Actor) {
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`csv:${kind}`]);
    const source_id = r.source_code
      ? await this.reference(m, 'sources', 'code', r.source_code.toLowerCase(), 'Источник')
      : null;
    if (kind === 'candidates') {
      const dto = candidateDto({
        full_name: r.full_name,
        email: r.email || null,
        phone: r.phone || null,
        city: r.city || null,
        source_id,
        work_format: r.work_format || null,
        salary_expectation: r.salary_expectation
          ? int(r.salary_expectation, 'salary_expectation')
          : null,
        skills: (r.skills ?? '')
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      const fingerprint = hash(dto);
      if (
        (
          await m.query('SELECT target_id FROM import_receipts WHERE kind=$1 AND fingerprint=$2', [
            kind,
            fingerprint,
          ])
        ).length
      )
        return false;
      const result = await intakeCandidate(m, dto);
      await m.query('INSERT INTO import_receipts(kind,fingerprint,target_id) VALUES($1,$2,$3)', [
        kind,
        fingerprint,
        result.candidate.id,
      ]);
      return result.created;
    }
    const vacancy_id = await this.vacancy(m, r, kind !== 'expenses');
    const period_id = await this.reference(m, 'reporting_periods', 'code', r.period_code, 'Период');
    if (kind === 'expenses') {
      if (
        !['publication', 'resume_access', 'agency', 'referral', 'test_payment', 'other'].includes(
          r.category,
        )
      )
        throw new BadRequestException('Неизвестная категория расходов.');
      if (!/^\d+(?:\.\d{1,2})?$/.test(r.amount) || Number(r.amount) > 9999999999.99)
        throw new BadRequestException('amount: число >=0, максимум два знака после точки.');
      const amount = Number(r.amount).toFixed(2),
        comment = r.comment || null;
      const fingerprint = hash({
        vacancy_id,
        period_id,
        source_id,
        category: r.category,
        amount,
        comment,
      });
      if (
        (
          await m.query('SELECT target_id FROM import_receipts WHERE kind=$1 AND fingerprint=$2', [
            kind,
            fingerprint,
          ])
        ).length
      )
        return false;
      const [expense] = await m.query<{ id: string }[]>(
        'INSERT INTO expenses(vacancy_id,period_id,source_id,category,amount,comment,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
        [vacancy_id, period_id, source_id, r.category, amount, comment, actor.id],
      );
      await m.query('INSERT INTO import_receipts(kind,fingerprint,target_id) VALUES($1,$2,$3)', [
        kind,
        fingerprint,
        expense.id,
      ]);
      return true;
    }
    if (kind === 'view-stats') {
      const views = int(r.views, 'views');
      const rows = await m.query(
        `INSERT INTO vacancy_view_stats(vacancy_id,period_id,source_id,views,imported_from) VALUES($1,$2,$3,$4,'csv')
        ON CONFLICT(vacancy_id,period_id,source_id) DO UPDATE SET views=EXCLUDED.views,imported_from='csv',imported_at=now()
        WHERE vacancy_view_stats.views IS DISTINCT FROM EXCLUDED.views RETURNING id`,
        [vacancy_id, period_id, source_id, views],
      );
      return rows.length > 0;
    }
    const rows = await m.query(
      `INSERT INTO hiring_plan(vacancy_id,period_id,planned_positions,updated_by) VALUES($1,$2,$3,$4)
      ON CONFLICT(vacancy_id,period_id) DO UPDATE SET planned_positions=EXCLUDED.planned_positions,updated_by=EXCLUDED.updated_by,updated_at=now()
      WHERE hiring_plan.planned_positions IS DISTINCT FROM EXCLUDED.planned_positions RETURNING id`,
      [vacancy_id, period_id, int(r.planned_positions, 'planned_positions'), actor.id],
    );
    return rows.length > 0;
  }
}
