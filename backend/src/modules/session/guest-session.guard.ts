import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { AuthenticatedGuestSession } from './interfaces/guest-session-payload.interface';
import { SessionService } from './session.service';

export const GUEST_SESSION_COOKIE_NAME = 'srms_guest_session';

export interface RequestWithGuestSession extends Request {
  guestSession?: AuthenticatedGuestSession;
}

function readCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

@Injectable()
export class GuestSessionGuard implements CanActivate {
  constructor(private readonly sessionService: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithGuestSession>();
    const token = this.extractToken(req);

    if (!token) {
      throw new UnauthorizedException({
        code: 'GUEST_SESSION_REQUIRED',
        message: 'Missing table session token. Please scan your table QR code.',
      });
    }

    const deviceIdHeader = req.headers['x-device-id'];
    const deviceId = typeof deviceIdHeader === 'string' ? deviceIdHeader.trim() : undefined;

    req.guestSession = await this.sessionService.verifyGuestSessionToken(token, deviceId);
    return true;
  }

  private extractToken(req: Request): string | null {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      return authHeader.slice(7).trim() || null;
    }
    return readCookieValue(req.headers.cookie, GUEST_SESSION_COOKIE_NAME);
  }
}
