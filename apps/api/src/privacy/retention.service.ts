import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { env } from '../config/env';
import { PrivacyService } from './privacy.service';
@Injectable()
export class RetentionService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<{ anonymized: number; skipped: number; errors: number }>;
  private readonly logger = new Logger(RetentionService.name);
  constructor(
    private readonly db: DataSource,
    private readonly privacy: PrivacyService,
  ) {}
  onModuleInit() {
    if (env.cronEnabled) {
      this.timer = setInterval(
        () => {
          void this.run().catch(() =>
            this.logger.error('Retention job failed; retry on next run.'),
          );
        },
        24 * 60 * 60 * 1000,
      );
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  run() {
    if (this.running) return this.running;
    this.running = this.execute().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }
  private async execute() {
    const result = { anonymized: 0, skipped: 0, errors: 0 };
    let cursor = '00000000-0000-0000-0000-000000000000';
    for (;;) {
      const rows = await this.db.query<{ id: string }[]>(
        `SELECT id FROM candidates WHERE NOT is_anonymized AND pd_retention_until < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AND id>$1 ORDER BY id LIMIT 100`,
        [cursor],
      );
      if (!rows.length) break;
      for (const row of rows) {
        cursor = row.id;
        try {
          const changed = await this.privacy.anonymize(row.id, true);
          if (changed) result.anonymized++;
          else result.skipped++;
        } catch {
          result.errors++;
          this.logger.error('Candidate retention failed; retry on next run.');
        }
      }
    }
    return result;
  }
}
