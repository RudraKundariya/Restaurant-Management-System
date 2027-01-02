import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { WaiterController } from './waiter.controller';
import { WaiterService } from './waiter.service';

@Module({
  imports: [RealtimeModule],
  controllers: [WaiterController],
  providers: [WaiterService],
  exports: [WaiterService],
})
export class WaiterModule {}
