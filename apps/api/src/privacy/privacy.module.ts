import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { PrivacyController, RetentionController } from './privacy.controller';
import { PrivacyService } from './privacy.service';
import { RetentionService } from './retention.service';
@Module({
  imports: [DatabaseModule],
  controllers: [PrivacyController, RetentionController],
  providers: [PrivacyService, RetentionService],
})
export class PrivacyModule {}
