import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ComplaintsController } from './complaints.controller.js';
import { Complaints } from './complaints.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ComplaintsController],
  providers: [Complaints],
})
export class ComplaintsModule {}
