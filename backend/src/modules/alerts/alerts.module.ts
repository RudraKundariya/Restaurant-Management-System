import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { SessionModule } from '../session/session.module';
import { AlertQueueService } from './alert-queue.service';
import { GuestAlertsController, StaffAlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';

@Module({
  imports: [RealtimeModule, SessionModule],
  controllers: [GuestAlertsController, StaffAlertsController],
  providers: [AlertQueueService, AlertsService],
  exports: [AlertQueueService, AlertsService],
})
export class AlertsModule {}
