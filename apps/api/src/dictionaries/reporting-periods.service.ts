import { Injectable, BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ReportingPeriod } from './entities/reporting-period.entity';
import {
  CreateReportingPeriodDto,
  UpdateReportingPeriodDto,
  ListReportingPeriodDto,
} from './dto/reporting-period.dto';
import { databaseOperation, paginated, requiredRecord } from './database-errors';

@Injectable()
export class ReportingPeriodsService {
  constructor(private readonly dataSource: DataSource) {}
  private get repository() {
    return this.dataSource.getRepository(ReportingPeriod);
  }

  list(filter: ListReportingPeriodDto) {
    const query = this.repository.createQueryBuilder('item').orderBy('item.start_date', 'ASC');
    if (filter.type) query.andWhere('item.type = :type', { type: filter.type });
    return paginated(query, filter, true);
  }

  private validateDates(value: { start_date: string; end_date: string }) {
    if (value.start_date >= value.end_date)
      throw new BadRequestException('Дата начала должна быть раньше даты окончания.');
  }

  create(body: CreateReportingPeriodDto) {
    this.validateDates(body);
    return databaseOperation(() => this.repository.save(this.repository.create(body)));
  }

  async update(id: string, body: UpdateReportingPeriodDto) {
    const item = await requiredRecord(this.repository, id);
    const updated = this.repository.merge(item, body);
    this.validateDates(updated);
    return databaseOperation(() => this.repository.save(updated));
  }
}
