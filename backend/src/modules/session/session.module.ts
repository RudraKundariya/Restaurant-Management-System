import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { GuestSessionGuard } from './guest-session.guard';
import { ScanRateLimitGuard } from './scan-rate-limit.guard';
import { SessionController } from './session.controller';
import { SessionService } from './session.service';

@Module({
  imports: [JwtModule.register({})],
  controllers: [SessionController],
  providers: [SessionService, GuestSessionGuard, ScanRateLimitGuard],
  exports: [SessionService, GuestSessionGuard],
})
export class SessionModule {}
