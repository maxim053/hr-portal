import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DataSource, EntitySubscriberInterface, TransactionStartEvent } from 'typeorm';
import { env } from '../config/env';
import { auditContext } from './audit.context';

@Injectable()
export class AuditSubscriber implements EntitySubscriberInterface, OnModuleInit, OnModuleDestroy {
  constructor(private readonly db: DataSource) {}
  onModuleInit() {
    this.db.subscribers.push(this);
  }
  onModuleDestroy() {
    const index = this.db.subscribers.indexOf(this);
    if (index >= 0) this.db.subscribers.splice(index, 1);
  }
  async afterTransactionStart(event: TransactionStartEvent) {
    const actor = auditContext.getStore();
    // LOCAL settings are automatically cleared on commit/rollback, including pooled connections.
    await event.queryRunner.query(
      `SELECT set_config('app.user_id',$1,true),set_config('app.ip',$2,true),set_config('app.pd_retention_days',$3,true)`,
      [actor?.userId ?? '', actor?.ip ?? '', String(env.pdRetentionDays)],
    );
  }
}
