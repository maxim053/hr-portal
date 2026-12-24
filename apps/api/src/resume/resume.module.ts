import { Module } from '@nestjs/common';
import { CandidatesModule } from '../candidates/candidates.module';
import { ResumeController } from './resume.controller';
import { ResumeService } from './resume.service';
@Module({
  imports: [CandidatesModule],
  controllers: [ResumeController],
  providers: [ResumeService],
})
export class ResumeModule {}
