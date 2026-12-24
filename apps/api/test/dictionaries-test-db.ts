import { createRequire } from 'node:module';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { DataSource as DataSourceType } from 'typeorm';

export const compiled = createRequire(import.meta.url);
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.PORT = '3001';
process.env.CRON_ENABLED = 'false';
process.env.PD_RETENTION_DAYS = '365';
process.env.JWT_SECRET = 'isolated-dictionaries-test-secret-at-least-32-characters';
process.env.JWT_TTL_SECONDS = '28800';

export async function startTestDatabase() {
  const container = await new PostgreSqlContainer('postgres:17-bookworm')
    .withDatabase('hr_portal_tests')
    .withUsername('hr_test')
    .withPassword('hr_test_password')
    .start();
  const { DataSource } = compiled('typeorm') as typeof import('typeorm');
  const template = compiled('../dist/database/data-source.js').default as DataSourceType;
  const database = new DataSource({ ...template.options, url: container.getConnectionUri() });
  try {
    await database.initialize();
    await database.runMigrations();
  } catch (error) {
    if (database.isInitialized) await database.destroy();
    await container.stop();
    throw error;
  }
  return {
    database,
    stop: async () => {
      if (database.isInitialized) await database.destroy();
      await container.stop();
    },
  };
}
