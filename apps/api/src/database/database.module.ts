import { Module, OnApplicationShutdown } from '@nestjs/common';
import { DataSource } from 'typeorm';
import dataSource from './data-source';

@Module({
  providers: [
    {
      provide: DataSource,
      useFactory: () => dataSource.initialize(),
    },
  ],
  exports: [DataSource],
})
export class DatabaseModule implements OnApplicationShutdown {
  async onApplicationShutdown(): Promise<void> {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}
