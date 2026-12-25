import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User } from './user.entity';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Explicit allowlist: never serialize the entity or a password hash directly.
export function publicUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    department_id: user.department_id,
    is_active: user.is_active,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

@Injectable()
export class UsersService {
  constructor(private readonly dataSource: DataSource) {}

  directory() {
    return this.dataSource.getRepository(User).find({
      select: { id: true, name: true, role: true, department_id: true },
      where: { is_active: true },
      order: { name: 'ASC', id: 'ASC' },
    });
  }

  findForLogin(email: string): Promise<User | null> {
    return this.dataSource
      .getRepository(User)
      .createQueryBuilder('user')
      .addSelect('user.password_hash')
      .where('user.email = :email', { email: normalizeEmail(email) })
      .getOne();
  }

  findActiveById(id: string): Promise<User | null> {
    return this.dataSource.getRepository(User).findOneBy({ id, is_active: true });
  }
}
