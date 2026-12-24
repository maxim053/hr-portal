import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  Actor,
  applicationWrite,
  checkDepartment,
  readApplication,
} from '../applications/application-access';
import { insertRow } from '../vacancies/vacancies.service';
import { CommentsQuery, CreateCommentDto } from './comments.dto';
@Injectable()
export class CommentsService {
  constructor(private readonly db: DataSource) {}
  private async access(m: EntityManager, q: CommentsQuery, actor: Actor) {
    if (q.entity_type === 'application') {
      await readApplication(m, q.entity_id, actor);
      return;
    }
    if (q.entity_type === 'vacancy') {
      const [v] = await m.query<{ department_id: string }[]>(
        'SELECT department_id FROM vacancies WHERE id=$1 FOR SHARE',
        [q.entity_id],
      );
      if (!v) throw new NotFoundException('Вакансия не найдена.');
      checkDepartment(v.department_id, actor);
      return;
    }
    if (
      !(await m.query('SELECT id FROM candidates WHERE id=$1 FOR KEY SHARE', [q.entity_id])).length
    )
      throw new NotFoundException('Кандидат не найден.');
    if (
      actor.role === 'manager' &&
      (!actor.department_id ||
        !(
          await m.query(
            `SELECT a.id FROM applications a JOIN vacancies v ON v.id=a.vacancy_id WHERE a.candidate_id=$1 AND v.department_id=$2 LIMIT 1`,
            [q.entity_id, actor.department_id],
          )
        ).length)
    )
      throw new ForbiddenException('У кандидата нет application в вашем отделе.');
  }
  list(q: CommentsQuery, actor: Actor) {
    return this.db.transaction(async (m) => {
      await this.access(m, q, actor);
      return m.query(
        'SELECT * FROM comments WHERE entity_type=$1 AND entity_id=$2 ORDER BY created_at,id',
        [q.entity_type, q.entity_id],
      );
    });
  }
  create(dto: CreateCommentDto, actor: Actor) {
    return applicationWrite(this.db, async (m) => {
      await this.access(m, dto, actor);
      return insertRow(m, 'comments', {
        ...dto,
        is_internal: actor.role === 'manager' ? true : (dto.is_internal ?? true),
        author_id: actor.id,
      });
    });
  }
}
