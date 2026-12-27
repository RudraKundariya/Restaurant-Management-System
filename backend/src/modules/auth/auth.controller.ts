import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Request } from 'express';
import { assertAuthenticated, AuthClientMeta, AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { Roles } from './decorators/roles.decorator';
import { LoginDto } from './dto/login.dto';
import { LogoutDto } from './dto/logout.dto';
import { PinLoginDto } from './dto/pin-login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { AuthenticatedUser } from './interfaces/jwt-payload.interface';

function extractClientMeta(req: Request): AuthClientMeta {
  return {
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, extractClientMeta(req));
  }

  @Public()
  @Post('pin-login')
  @HttpCode(HttpStatus.OK)
  pinLogin(@Body() dto: PinLoginDto, @Req() req: Request) {
    return this.authService.pinLogin(dto, extractClientMeta(req));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body() dto: RefreshTokenDto, @Req() req: Request) {
    return this.authService.refresh(dto.refreshToken, extractClientMeta(req));
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: LogoutDto) {
    return this.authService.logout(assertAuthenticated(user), dto.refreshToken);
  }

  @Get('me')
  getMe(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.authService.getMe(assertAuthenticated(user));
  }

  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @Get('sessions')
  listActiveSessions(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.authService.listActiveSessions(assertAuthenticated(user));
  }

  @Roles(UserRole.OWNER)
  @Post('unlock/:userId')
  @HttpCode(HttpStatus.OK)
  unlockAccount(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ) {
    return this.authService.unlockStaffAccount(assertAuthenticated(user), userId);
  }
}
