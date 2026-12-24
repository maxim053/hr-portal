import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { VacanciesService } from './vacancies.service';
import { VacanciesController, DepartmentsController } from './vacancies.controller';
@Module({
  imports: [DatabaseModule],
  providers: [VacanciesService],
  controllers: [VacanciesController, DepartmentsController],
})
export class VacanciesModule {}
