import { AuditModule } from './audit/audit.module';
import { PrivacyModule } from './privacy/privacy.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { ResumeModule } from './resume/resume.module';
import { ImportsModule } from './imports/imports.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { ApplicationsModule } from './applications/applications.module';
import { CommentsModule } from './comments/comments.module';
import { VacanciesModule } from './vacancies/vacancies.module';
import { CandidatesModule } from './candidates/candidates.module';
import { DictionariesModule } from './dictionaries/dictionaries.module';
import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { AdminModule } from './admin/admin.module';

@Module({
  imports: [
    AuditModule,
    PrivacyModule,
    AnalyticsModule,
    ResumeModule,
    ImportsModule,
    IntegrationsModule,
    ApplicationsModule,
    CommentsModule,
    VacanciesModule,
    AuthModule,
    HealthModule,
    AdminModule,
    DictionariesModule,
    CandidatesModule,
  ],
})
export class AppModule {}
