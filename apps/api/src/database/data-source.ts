import { Department } from '../vacancies/department.entity';
import { Candidate } from '../candidates/candidate.entity';
import { Source } from '../dictionaries/entities/source.entity';
import { RejectReason } from '../dictionaries/entities/reject-reason.entity';
import { Tag } from '../dictionaries/entities/tag.entity';
import { ReportingPeriod } from '../dictionaries/entities/reporting-period.entity';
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
  entities: [Department, User, Source, RejectReason, Tag, ReportingPeriod, Candidate],
  migrations: [join(__dirname, 'migrations', '*{.ts,.js}')],
  connectTimeoutMS: 5000,
  extra: { connectionTimeoutMillis: 5000, query_timeout: 5000 },
});
