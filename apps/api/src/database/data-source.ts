import 'reflect-metadata';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { User } from '../users/user.entity';
import { env } from '../config/env';

export default new DataSource({
  type: 'postgres',
  uuidExtension: 'pgcrypto',
  installExtensions: false,
  url: env.databaseUrl,
  synchronize: false,
  migrationsRun: false,
  entities: [User],
  migrations: [join(__dirname, 'migrations', '*{.ts,.js}')],
  connectTimeoutMS: 5000,
  extra: { connectionTimeoutMillis: 5000, query_timeout: 5000 },
});
