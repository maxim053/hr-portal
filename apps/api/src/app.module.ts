import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { AdminModule } from './admin/admin.module';

@Module({ imports: [AuthModule, HealthModule, AdminModule] })
export class AppModule {}
