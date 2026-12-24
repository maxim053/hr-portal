import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';
import { PaginationDto } from './dto/pagination.dto';

export async function databaseOperation<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    const code = (error as { driverError?: { code?: string } }).driverError?.code;
    if (code === '23505')
      throw new ConflictException('Запись с таким кодом или названием уже существует.');
    if (code === '23P01')
      throw new UnprocessableEntityException(
        'Период пересекается с существующим периодом того же типа, включая неактивные.',
      );
    if (code === '23503') throw new BadRequestException('Указанный родитель не существует.');
    if (['23514', '23502', '22007', '22008'].includes(code ?? ''))
      throw new BadRequestException('Недопустимые значения полей или дат.');
    throw error;
  }
}

export async function requiredRecord<T extends ObjectLiteral>(
  repository: Repository<T>,
  id: string,
): Promise<T> {
  const item = await repository.createQueryBuilder('item').where('item.id = :id', { id }).getOne();
  if (!item) throw new NotFoundException('Запись не найдена.');
  return item;
}

export async function paginated<T extends ObjectLiteral>(
  query: SelectQueryBuilder<T>,
  filter: PaginationDto,
  hasCode = true,
) {
  if (filter.search) {
    const search = '%' + filter.search.replace(/[\\%_]/g, '\\$&') + '%';
    query.andWhere(
      hasCode ? '(item.name ILIKE :search OR item.code ILIKE :search)' : 'item.name ILIKE :search',
      { search },
    );
  }
  if (filter.is_active !== undefined)
    query.andWhere('item.is_active = :active', { active: filter.is_active });
  query
    .addOrderBy('item.id', 'ASC')
    .skip((filter.page - 1) * filter.limit)
    .take(filter.limit);
  const [items, total] = await query.getManyAndCount();
  return { items, total, page: filter.page, limit: filter.limit };
}
