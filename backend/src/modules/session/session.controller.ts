import { Body, Controller, Get, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { ScanSessionDto } from './dto/scan-session.dto';
import { UpdateGuestCountDto } from './dto/update-guest-count.dto';
import {
  GUEST_SESSION_COOKIE_NAME,
  GuestSessionGuard,
  RequestWithGuestSession,
} from './guest-session.guard';
import { ScanRateLimitGuard } from './scan-rate-limit.guard';
import { GUEST_SESSION_TTL_SECONDS, SessionService } from './session.service';

@ApiTags('Guest - Table Sessions')
@Controller('sessions')
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  @Public()
  @UseGuards(ScanRateLimitGuard)
  @Post('scan')
  @ApiOperation({ summary: 'Scan table QR token to create or join an active table session' })
  async scan(
    @Body() dto: ScanSessionDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const headerDeviceId = req.headers['x-device-id'];
    const result = await this.sessionService.scanAndJoinOrCreate(
      dto,
      typeof headerDeviceId === 'string' ? headerDeviceId : undefined,
    );

    res.cookie(GUEST_SESSION_COOKIE_NAME, result.sessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: GUEST_SESSION_TTL_SECONDS * 1000,
      path: '/',
    });

    return result;
  }

  @Public()
  @UseGuards(GuestSessionGuard)
  @Get('me')
  @ApiOperation({ summary: 'Get active guest session snapshot (bound session token required)' })
  getMe(@Req() req: RequestWithGuestSession) {
    return this.sessionService.getCurrentSession(req.guestSession!);
  }

  @Public()
  @UseGuards(GuestSessionGuard)
  @Patch('me')
  @ApiOperation({ summary: 'Update guest count on active table session' })
  updateMe(@Req() req: RequestWithGuestSession, @Body() dto: UpdateGuestCountDto) {
    return this.sessionService.updateGuestCount(req.guestSession!, dto.guestCount);
  }
}
