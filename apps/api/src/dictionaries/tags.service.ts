import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Tag } from './entities/tag.entity';
import { CreateTagDto, UpdateTagDto, ListTagDto } from './dto/tag.dto';
import { databaseOperation, paginated, requiredRecord } from './database-errors';

@Injectable()
export class TagsService {
  constructor(private readonly dataSource: DataSource) {}
  private get repository() {
    return this.dataSource.getRepository(Tag);
  }

  list(filter: ListTagDto) {
    const query = this.repository.createQueryBuilder('item').orderBy('item.name', 'ASC');
    return paginated(query, filter, false);
  }

  create(body: CreateTagDto) {
    return databaseOperation(() => this.repository.save(this.repository.create(body)));
  }

  async update(id: string, body: UpdateTagDto) {
    const item = await requiredRecord(this.repository, id);
    const updated = this.repository.merge(item, body);
    return databaseOperation(() => this.repository.save(updated));
  }
}
