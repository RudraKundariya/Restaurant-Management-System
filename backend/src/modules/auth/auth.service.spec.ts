import {
  BadRequestException,
  HttpException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from './auth.service';

function makeConfigService(overrides: Record<string, string> = {}): ConfigService {
  const values: Record<string, string> = {
    JWT_ACCESS_SECRET: 'test-access-secret-1234567890',
    JWT_REFRESH_SECRET: 'test-refresh-secret-1234567890',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
    AUTH_MAX_FAILED_ATTEMPTS: '5',
    AUTH_LOCKOUT_MINUTES: '15',
    ...overrides,
  };
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: JwtService;
  let prisma: {
    restaurant: { findUnique: jest.Mock };
    user: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      update: jest.Mock;
    };
    refreshToken: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };

  let passwordHash: string;
  let pinHash: string;

  beforeAll(async () => {
    passwordHash = await argon2.hash('Secret@123');
    pinHash = await argon2.hash('2468');
  });

  beforeEach(() => {
    jwtService = new JwtService();
    prisma = {
      restaurant: { findUnique: jest.fn() },
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      refreshToken: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn(async (arg: unknown) => {
        if (Array.isArray(arg)) {
          return Promise.all(arg);
        }
        if (typeof arg === 'function') {
          return arg(prisma);
        }
        return undefined;
      }),
    };

    service = new AuthService(prisma as unknown as PrismaService, jwtService, makeConfigService());
  });

  it('logs in valid email/password user and issues access + refresh tokens', async () => {
    prisma.restaurant.findUnique.mockResolvedValueOnce({ id: 'rest-1' });
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      restaurantId: 'rest-1',
      name: 'Owner',
      email: 'owner@test.in',
      passwordHash,
      pinHash: null,
      role: UserRole.OWNER,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    prisma.user.update.mockResolvedValueOnce({});
    prisma.refreshToken.create.mockResolvedValueOnce({});

    const res = await service.login(
      { email: 'owner@test.in', password: 'Secret@123', restaurantSlug: 'demo' },
      { ipAddress: '127.0.0.1' },
    );

    expect(res.tokenType).toBe('Bearer');
    expect(res.expiresIn).toBe(900);
    expect(res.user.role).toBe(UserRole.OWNER);
    expect(res.accessToken).toBeTruthy();
    expect(res.refreshToken).toBeTruthy();
  });

  it('locks account with HTTP 423 on the 5th failed attempt', async () => {
    prisma.restaurant.findUnique.mockResolvedValueOnce({ id: 'rest-1' });
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      restaurantId: 'rest-1',
      name: 'Manager',
      email: 'm@test.in',
      passwordHash,
      pinHash: null,
      role: UserRole.MANAGER,
      isActive: true,
      failedLoginAttempts: 4,
      lockedUntil: null,
    });
    prisma.user.update.mockResolvedValueOnce({ failedLoginAttempts: 5 }).mockResolvedValueOnce({});

    let caught: unknown;
    try {
      await service.login(
        { email: 'm@test.in', password: 'WrongPassword', restaurantSlug: 'demo' },
        {},
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).getStatus()).toBe(HttpStatus.LOCKED);
  });

  it('rejects valid password while account is locked', async () => {
    prisma.restaurant.findUnique.mockResolvedValueOnce({ id: 'rest-1' });
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      restaurantId: 'rest-1',
      name: 'Manager',
      email: 'm@test.in',
      passwordHash,
      pinHash: null,
      role: UserRole.MANAGER,
      isActive: true,
      failedLoginAttempts: 5,
      lockedUntil: new Date(Date.now() + 60_000),
    });

    await expect(
      service.login({ email: 'm@test.in', password: 'Secret@123', restaurantSlug: 'demo' }, {}),
    ).rejects.toThrow(HttpException);
  });

  it('requires staffId or email for PIN login', async () => {
    await expect(service.pinLogin({ pin: '2468' }, {})).rejects.toThrow(BadRequestException);
  });

  it('logs in floor staff with valid PIN', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'waiter-1',
      restaurantId: 'rest-1',
      name: 'Waiter',
      email: 'waiter@test.in',
      passwordHash: null,
      pinHash,
      role: UserRole.WAITER,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    prisma.user.update.mockResolvedValueOnce({});
    prisma.refreshToken.create.mockResolvedValueOnce({});

    const res = await service.pinLogin({ staffId: 'waiter-1', pin: '2468' }, {});
    expect(res.user.role).toBe(UserRole.WAITER);
    expect(res.accessToken).toBeTruthy();
  });

  it('revokes entire token family when a revoked refresh token is replayed', async () => {
    const token = await jwtService.signAsync(
      {
        sub: 'user-1',
        restaurantId: 'rest-1',
        role: UserRole.OWNER,
        jti: 'tok-1',
        familyId: 'fam-1',
        type: 'refresh',
      },
      { secret: 'test-refresh-secret-1234567890', expiresIn: 3600 },
    );

    prisma.refreshToken.findUnique.mockResolvedValueOnce({
      id: 'tok-1',
      restaurantId: 'rest-1',
      familyId: 'fam-1',
      revokedAt: new Date(), // already rotated
      expiresAt: new Date(Date.now() + 60_000),
      user: {
        id: 'user-1',
        restaurantId: 'rest-1',
        role: UserRole.OWNER,
        isActive: true,
      },
    });
    prisma.refreshToken.updateMany.mockResolvedValueOnce({ count: 1 });

    await expect(service.refresh(token, {})).rejects.toThrow(UnauthorizedException);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { familyId: 'fam-1', revokedAt: null },
      }),
    );
  });

  it('rejects unlocking a user outside the caller restaurant', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(null);

    await expect(
      service.unlockStaffAccount(
        {
          userId: 'owner-1',
          restaurantId: 'rest-1',
          role: UserRole.OWNER,
          email: 'owner@test.in',
          name: 'Owner',
        },
        'user-in-rest-2',
      ),
    ).rejects.toThrow(NotFoundException);
  });
});
