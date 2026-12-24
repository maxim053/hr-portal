import { VacanciesModule } from './vacancies/vacancies.module';
import { CandidatesModule } from './candidates/candidates.module';
import { DictionariesModule } from './dictionaries/dictionaries.module';
import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { AdminModule } from './admin/admin.module';

@Module({
  imports: [
    VacanciesModule,
    AuthModule,
    HealthModule,
    AdminModule,
    DictionariesModule,
    CandidatesModule,
  ],
})
export class AppModule {}
