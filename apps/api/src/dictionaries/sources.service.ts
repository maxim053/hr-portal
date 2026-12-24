import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Source } from './entities/source.entity';
import { CreateSourceDto, UpdateSourceDto, ListSourceDto } from './dto/source.dto';
import { databaseOperation, paginated, requiredRecord } from './database-errors';

@Injectable()
export class SourcesService {
  constructor(private readonly dataSource: DataSource) {}
  private get repository() {
    return this.dataSource.getRepository(Source);
  }

  list(filter: ListSourceDto) {
    const query = this.repository.createQueryBuilder('item').orderBy('item.sort_order', 'ASC');
    return paginated(query, filter, true);
  }

  create(body: CreateSourceDto) {
    return databaseOperation(() => this.repository.save(this.repository.create(body)));
  }

  async update(id: string, body: UpdateSourceDto) {
    const item = await requiredRecord(this.repository, id);
    const updated = this.repository.merge(item, body);
    return databaseOperation(() => this.repository.save(updated));
  }
}
