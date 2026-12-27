import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { PinLoginDto } from './dto/pin-login.dto';
import {
  AccessTokenPayload,
  AuthenticatedUser,
  RefreshTokenPayload,
} from './interfaces/jwt-payload.interface';

export interface AuthClientMeta {
  ipAddress?: string;
  userAgent?: string;
}

export interface AuthUserResponse {
  id: string;
  restaurantId: string;
  name: string;
  email: string | null;
  role: UserRole;
}

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: AuthUserResponse;
}

function parseDurationToSeconds(raw: string, fallbackSeconds: number): number {
  const match = /^(\d+)\s*([smhd])$/i.exec(raw.trim());
  if (!match) {
    const asNumber = Number(raw);
    return Number.isFinite(asNumber) && asNumber > 0 ? Math.floor(asNumber) : fallbackSeconds;
  }

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multiplier = unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : 86400;
  return amount * multiplier;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toUserResponse(user: Pick<User, 'id' | 'restaurantId' | 'name' | 'email' | 'role'>) {
  return {
    id: user.id,
    restaurantId: user.restaurantId,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

@Injectable()
export class AuthService {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;
  private readonly accessExpiresInSec: number;
  private readonly refreshExpiresInSec: number;
  private readonly maxFailedAttempts: number;
  private readonly lockoutDurationMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    const accessSecret = this.configService.get<string>('JWT_ACCESS_SECRET')?.trim();
    const refreshSecret = this.configService.get<string>('JWT_REFRESH_SECRET')?.trim();

    if (!accessSecret || !refreshSecret) {
      throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set');
    }

    this.accessSecret = accessSecret;
    this.refreshSecret = refreshSecret;
    this.accessExpiresInSec = parseDurationToSeconds(
      this.configService.get<string>('JWT_ACCESS_EXPIRES_IN') ?? '15m',
      15 * 60,
    );
    this.refreshExpiresInSec = parseDurationToSeconds(
      this.configService.get<string>('JWT_REFRESH_EXPIRES_IN') ?? '7d',
      7 * 24 * 60 * 60,
    );

    const maxAttempts = Number(this.configService.get<string>('AUTH_MAX_FAILED_ATTEMPTS') ?? 5);
    const lockoutMin = Number(this.configService.get<string>('AUTH_LOCKOUT_MINUTES') ?? 15);
    this.maxFailedAttempts = Number.isFinite(maxAttempts) && maxAttempts > 0 ? maxAttempts : 5;
    this.lockoutDurationMs =
      (Number.isFinite(lockoutMin) && lockoutMin > 0 ? lockoutMin : 15) * 60 * 1000;
  }

  async login(dto: LoginDto, meta: AuthClientMeta): Promise<AuthTokensResponse> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.findUserByEmail(email, dto.restaurantSlug);

    if (!user || !user.isActive) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    this.assertNotLocked(user);

    const passwordValid = await this.safeVerify(user.passwordHash, dto.password);
    if (!passwordValid) {
      await this.handleFailedAttempt(user.id);
    }

    return this.completeLogin(user, meta);
  }

  async pinLogin(dto: PinLoginDto, meta: AuthClientMeta): Promise<AuthTokensResponse> {
    if (!dto.staffId && !dto.email) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Either staffId or email is required for PIN login',
      });
    }

    let user: User | null = null;
    if (dto.staffId) {
      user = await this.prisma.user.findUnique({ where: { id: dto.staffId } });
      if (dto.restaurantSlug && user) {
        const restaurant = await this.prisma.restaurant.findUnique({
          where: { slug: dto.restaurantSlug.trim().toLowerCase() },
          select: { id: true },
        });
        if (!restaurant || user.restaurantId !== restaurant.id) {
          user = null;
        }
      }
    } else if (dto.email) {
      user = await this.findUserByEmail(dto.email.trim().toLowerCase(), dto.restaurantSlug);
    }

    if (!user || !user.isActive) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid staff identifier or PIN',
      });
    }

    this.assertNotLocked(user);

    const pinValid = await this.safeVerify(user.pinHash, dto.pin);
    if (!pinValid) {
      await this.handleFailedAttempt(user.id);
    }

    return this.completeLogin(user, meta);
  }

  async refresh(rawRefreshToken: string, meta: AuthClientMeta): Promise<AuthTokensResponse> {
    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<RefreshTokenPayload>(rawRefreshToken, {
        secret: this.refreshSecret,
      });
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh token is invalid or expired',
      });
    }

    if (payload.type !== 'refresh' || !payload.jti || !payload.familyId || !payload.sub) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh token is invalid',
      });
    }

    const tokenHash = hashToken(rawRefreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh token not recognized',
      });
    }

    if (existing.revokedAt !== null) {
      // Reuse of a rotated/revoked token indicates potential theft: revoke entire family
      await this.revokeFamily(existing.familyId);
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSED',
        message: 'Refresh token was already used; please sign in again',
      });
    }

    const now = new Date();
    if (existing.expiresAt <= now) {
      await this.prisma.refreshToken.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_EXPIRED',
        message: 'Refresh token has expired',
      });
    }

    const { user } = existing;
    if (
      !user.isActive ||
      user.restaurantId !== existing.restaurantId ||
      user.role !== payload.role
    ) {
      await this.revokeFamily(existing.familyId);
      throw new UnauthorizedException({
        code: 'TOKEN_INVALIDATED',
        message: 'Session is no longer valid; please sign in again',
      });
    }

    const nextTokenId = randomUUID();
    const { accessToken, refreshToken, refreshExpiresAt } = await this.signTokenPair(
      user,
      nextTokenId,
      existing.familyId,
    );

    const rotated = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.refreshToken.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: { revokedAt: now, replacedById: nextTokenId },
      });

      if (claim.count !== 1) {
        return false;
      }

      await tx.refreshToken.create({
        data: {
          id: nextTokenId,
          restaurantId: user.restaurantId,
          userId: user.id,
          familyId: existing.familyId,
          tokenHash: hashToken(refreshToken),
          expiresAt: refreshExpiresAt,
          ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
          userAgent: meta.userAgent?.slice(0, 255) ?? null,
        },
      });

      return true;
    });

    if (!rotated) {
      await this.revokeFamily(existing.familyId);
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSED',
        message: 'Refresh token was already used; please sign in again',
      });
    }

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.accessExpiresInSec,
      user: toUserResponse(user),
    };
  }

  async logout(
    currentUser: AuthenticatedUser,
    rawRefreshToken?: string,
  ): Promise<{ success: true }> {
    const now = new Date();

    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken);
      const token = await this.prisma.refreshToken.findFirst({
        where: {
          tokenHash,
          userId: currentUser.userId,
          restaurantId: currentUser.restaurantId,
        },
        select: { familyId: true },
      });

      if (token) {
        await this.revokeFamily(token.familyId);
        return { success: true };
      }
    }

    await this.prisma.refreshToken.updateMany({
      where: {
        userId: currentUser.userId,
        restaurantId: currentUser.restaurantId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    return { success: true };
  }

  async getMe(
    currentUser: AuthenticatedUser,
  ): Promise<AuthUserResponse & { lastLoginAt: Date | null }> {
    const user = await this.prisma.user.findFirst({
      where: {
        id: currentUser.userId,
        restaurantId: currentUser.restaurantId,
        isActive: true,
      },
      select: {
        id: true,
        restaurantId: true,
        name: true,
        email: true,
        role: true,
        lastLoginAt: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'User account not found or inactive',
      });
    }

    return user;
  }

  async listActiveSessions(currentUser: AuthenticatedUser) {
    const now = new Date();
    const sessions = await this.prisma.refreshToken.findMany({
      where: {
        restaurantId: currentUser.restaurantId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userId: true,
        familyId: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
        user: {
          select: {
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    return { sessions };
  }

  async unlockStaffAccount(currentUser: AuthenticatedUser, targetUserId: string) {
    const target = await this.prisma.user.findFirst({
      where: {
        id: targetUserId,
        restaurantId: currentUser.restaurantId,
      },
      select: { id: true, name: true, role: true },
    });

    if (!target) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Staff user not found in this restaurant',
      });
    }

    await this.prisma.user.update({
      where: { id: target.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    return {
      unlocked: true,
      userId: target.id,
      name: target.name,
      role: target.role,
    };
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: this.accessSecret,
      });
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_ACCESS_TOKEN',
        message: 'Access token is invalid or expired',
      });
    }

    if (payload.type !== 'access' || !payload.sub || !payload.restaurantId || !payload.role) {
      throw new UnauthorizedException({
        code: 'INVALID_ACCESS_TOKEN',
        message: 'Access token is invalid',
      });
    }

    return payload;
  }

  private async findUserByEmail(email: string, restaurantSlug?: string): Promise<User | null> {
    if (restaurantSlug) {
      const restaurant = await this.prisma.restaurant.findUnique({
        where: { slug: restaurantSlug.trim().toLowerCase() },
        select: { id: true },
      });
      if (!restaurant) {
        return null;
      }
      return this.prisma.user.findUnique({
        where: { restaurantId_email: { restaurantId: restaurant.id, email } },
      });
    }

    const matches = await this.prisma.user.findMany({
      where: { email },
      take: 2,
    });

    if (matches.length === 0) {
      return null;
    }

    if (matches.length > 1) {
      throw new BadRequestException({
        code: 'RESTAURANT_SLUG_REQUIRED',
        message: 'Multiple accounts match this email; please specify restaurantSlug',
      });
    }

    return matches[0];
  }

  private assertNotLocked(user: User): void {
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000),
      );
      throw new HttpException(
        {
          code: 'ACCOUNT_LOCKED',
          message: `Account is locked due to repeated failed login attempts. Try again in ${retryAfterSeconds} seconds.`,
        },
        HttpStatus.LOCKED,
      );
    }
  }

  private async safeVerify(hash: string | null, plain: string): Promise<boolean> {
    if (!hash) {
      return false;
    }
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }

  private async handleFailedAttempt(userId: string): Promise<never> {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        failedLoginAttempts: { increment: 1 },
      },
      select: { failedLoginAttempts: true },
    });

    if (updated.failedLoginAttempts >= this.maxFailedAttempts) {
      const lockedUntil = new Date(Date.now() + this.lockoutDurationMs);
      await this.prisma.user.update({
        where: { id: userId },
        data: { lockedUntil },
      });

      const retryAfterSeconds = Math.ceil(this.lockoutDurationMs / 1000);
      throw new HttpException(
        {
          code: 'ACCOUNT_LOCKED',
          message: `Account locked after ${this.maxFailedAttempts} failed attempts. Try again in ${retryAfterSeconds} seconds.`,
        },
        HttpStatus.LOCKED,
      );
    }

    throw new UnauthorizedException({
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid credentials',
    });
  }

  private async completeLogin(user: User, meta: AuthClientMeta): Promise<AuthTokensResponse> {
    const now = new Date();
    const tokenId = randomUUID();
    const familyId = randomUUID();
    const { accessToken, refreshToken, refreshExpiresAt } = await this.signTokenPair(
      user,
      tokenId,
      familyId,
    );

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: now,
        },
      }),
      this.prisma.refreshToken.create({
        data: {
          id: tokenId,
          restaurantId: user.restaurantId,
          userId: user.id,
          familyId,
          tokenHash: hashToken(refreshToken),
          expiresAt: refreshExpiresAt,
          ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
          userAgent: meta.userAgent?.slice(0, 255) ?? null,
        },
      }),
    ]);

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.accessExpiresInSec,
      user: toUserResponse(user),
    };
  }

  private async signTokenPair(user: User, tokenId: string, familyId: string) {
    const accessPayload: AccessTokenPayload = {
      sub: user.id,
      restaurantId: user.restaurantId,
      role: user.role,
      type: 'access',
    };

    const refreshPayload: RefreshTokenPayload = {
      sub: user.id,
      restaurantId: user.restaurantId,
      role: user.role,
      jti: tokenId,
      familyId,
      type: 'refresh',
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload, {
        secret: this.accessSecret,
        expiresIn: this.accessExpiresInSec,
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: this.refreshSecret,
        expiresIn: this.refreshExpiresInSec,
      }),
    ]);

    const refreshExpiresAt = new Date(Date.now() + this.refreshExpiresInSec * 1000);
    return { accessToken, refreshToken, refreshExpiresAt };
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: {
        familyId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  }
}

export function assertAuthenticated(user: AuthenticatedUser | undefined): AuthenticatedUser {
  if (!user) {
    throw new ForbiddenException({
      code: 'UNAUTHORIZED',
      message: 'Authentication required',
    });
  }
  return user;
}
