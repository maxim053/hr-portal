import { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateIntake1798170000000 implements MigrationInterface {
  name = 'CreateIntake1798170000000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE import_receipts (
      kind varchar(32) NOT NULL, fingerprint varchar(64) NOT NULL, target_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(kind,fingerprint)
    );
    CREATE TABLE integration_configs (
      channel varchar(32) PRIMARY KEY, status varchar(32) NOT NULL DEFAULT 'idle',
      started_at timestamptz, finished_at timestamptz, last_success_at timestamptz,
      last_error text, summary jsonb NOT NULL DEFAULT '{}'
    );
    INSERT INTO integration_configs(channel) VALUES('hh'),('avito');
    CREATE TABLE integration_items (
      channel varchar(32) NOT NULL REFERENCES integration_configs(channel),
      kind varchar(32) NOT NULL, external_id varchar(255) NOT NULL,
      payload jsonb NOT NULL, local_id uuid, updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(channel,kind,external_id)
    );`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE integration_items,integration_configs,import_receipts;');
  }
}
