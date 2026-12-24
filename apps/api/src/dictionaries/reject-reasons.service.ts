import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { RejectReason } from './entities/reject-reason.entity';
import {
  CreateRejectReasonDto,
  UpdateRejectReasonDto,
  ListRejectReasonDto,
} from './dto/reject-reason.dto';
import { databaseOperation, paginated, requiredRecord } from './database-errors';

@Injectable()
export class RejectReasonsService {
  constructor(private readonly dataSource: DataSource) {}

  list(filter: ListRejectReasonDto) {
    const query = this.dataSource
      .getRepository(RejectReason)
      .createQueryBuilder('item')
      .orderBy('item.sort_order', 'ASC');
    if (filter.side) query.andWhere('item.side = :side', { side: filter.side });
    if (filter.parent_id === null) query.andWhere('item.parent_id IS NULL');
    else if (filter.parent_id !== undefined)
      query.andWhere('item.parent_id = :parent', { parent: filter.parent_id });
    return paginated(query, filter);
  }

  private async validateParent(
    manager: EntityManager,
    parent: string | null | undefined,
    id?: string,
  ) {
    if (parent == null) return;
    if (parent === id)
      throw new BadRequestException('Причина отказа не может быть своим родителем.');
    if (!(await manager.getRepository(RejectReason).existsBy({ id: parent })))
      throw new BadRequestException('Указанный родитель не существует.');
    const ancestors: { id: string }[] = await manager.query(
      `
      WITH RECURSIVE ancestors AS (
        SELECT id, parent_id FROM reject_reasons WHERE id = $1
        UNION
        SELECT r.id, r.parent_id FROM reject_reasons r JOIN ancestors a ON r.id = a.parent_id
      ) SELECT id FROM ancestors
    `,
      [parent],
    );
    if (id && ancestors.some((ancestor) => ancestor.id === id))
      throw new BadRequestException(
        'Родитель не может быть потомком этой причины: возникнет цикл.',
      );
  }

  create(body: CreateRejectReasonDto) {
    return databaseOperation(() =>
      this.dataSource.transaction(async (manager) => {
        // Serialize hierarchy changes, including concurrent A→B / B→A requests.
        await manager.query('SELECT pg_advisory_xact_lock(1798120, 1)');
        await this.validateParent(manager, body.parent_id);
        const repository = manager.getRepository(RejectReason);
        return repository.save(repository.create(body));
      }),
    );
  }

  update(id: string, body: UpdateRejectReasonDto) {
    return databaseOperation(() =>
      this.dataSource.transaction(async (manager) => {
        await manager.query('SELECT pg_advisory_xact_lock(1798120, 1)');
        const repository = manager.getRepository(RejectReason);
        const item = await requiredRecord(repository, id);
        const updated = repository.merge(item, body);
        await this.validateParent(manager, updated.parent_id, item.id);
        return repository.save(updated);
      }),
    );
  }
}
