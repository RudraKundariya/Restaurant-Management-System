import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { SessionModule } from '../session/session.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';

@Module({
  imports: [SessionModule, RealtimeModule],
  controllers: [CartController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}
