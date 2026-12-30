import {
  ConflictException,
  ExecutionContext,
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { SessionStatus, TableStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { generateSecureQrToken } from '../tables/qr.service';
import { ScanRateLimitGuard } from './scan-rate-limit.guard';
import { hashDeviceId, hashQrToken, SessionService } from './session.service';

describe('SessionService & ScanRateLimitGuard', () => {
  const secret = 'test-guest-session-secret-0123456789';
  let jwtService: JwtService;
  let configService: ConfigService;

  beforeEach(() => {
    jwtService = new JwtService({});
    configService = {
      get: (key: string) => (key === 'GUEST_SESSION_SECRET' ? secret : undefined),
    } as ConfigService;
  });

  function buildMockPrisma(overrides: {
    tableRow?: Record<string, unknown> | null;
    activeSession?: Record<string, unknown> | null;
    sessionById?: Record<string, unknown> | null;
  }) {
    const tableStatusLogCreate = jest.fn().mockResolvedValue({});
    const tableUpdate = jest.fn().mockResolvedValue({});
    const tableSessionCreate = jest.fn().mockResolvedValue({
      id: 'sess-new-1',
      status: SessionStatus.ACTIVE,
      guestCount: 3,
      startedAt: new Date('2026-12-30T10:00:00Z'),
      lastActivityAt: new Date('2026-12-30T10:00:00Z'),
    });
    const tableSessionUpdate = jest.fn().mockResolvedValue({
      id: 'sess-existing-1',
      status: SessionStatus.ACTIVE,
      guestCount: 4,
      startedAt: new Date('2026-12-30T09:50:00Z'),
      lastActivityAt: new Date('2026-12-30T10:00:00Z'),
    });

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue(overrides.tableRow ? [overrides.tableRow] : []),
      restaurant: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'rest-1',
          name: 'Spice Garden Kitchen',
          slug: 'spice-garden-main',
          currency: 'INR',
        }),
      },
      floor: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ name: 'Indoor' }),
      },
      tableSession: {
        findFirst: jest.fn().mockResolvedValue(overrides.activeSession ?? null),
        create: tableSessionCreate,
        update: tableSessionUpdate,
      },
      table: {
        update: tableUpdate,
      },
      tableStatusLog: {
        create: tableStatusLogCreate,
      },
    };

    const prisma = {
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      tableSession: {
        findUnique: jest.fn().mockResolvedValue(overrides.sessionById ?? null),
      },
    } as unknown as PrismaService;

    return { prisma, tableStatusLogCreate, tableUpdate, tableSessionCreate, tableSessionUpdate };
  }

  it('creates a new ACTIVE session, marks AVAILABLE table OCCUPIED, and logs status change', async () => {
    const qrToken = generateSecureQrToken();
    const { prisma, tableSessionCreate, tableUpdate, tableStatusLogCreate } = buildMockPrisma({
      tableRow: {
        id: 'tbl-1',
        restaurant_id: 'rest-1',
        floor_id: 'flr-1',
        label: 'T04',
        capacity: 4,
        status: TableStatus.AVAILABLE,
        current_session_id: null,
        qr_token: qrToken,
        is_active: true,
      },
    });

    const service = new SessionService(prisma, jwtService, configService);
    const result = await service.scanAndJoinOrCreate({
      qrToken,
      guestCount: 3,
      deviceId: 'device-abc-12345',
    });

    expect(result.joinedExisting).toBe(false);
    expect(result.table.status).toBe(TableStatus.OCCUPIED);
    expect(result.table.label).toBe('T04');
    expect(tableSessionCreate).toHaveBeenCalledTimes(1);
    expect(tableUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentSessionId: 'sess-new-1',
          status: TableStatus.OCCUPIED,
        }),
      }),
    );
    expect(tableStatusLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fromStatus: TableStatus.AVAILABLE,
          toStatus: TableStatus.OCCUPIED,
          reason: 'QR_SCAN',
        }),
      }),
    );
    expect(result.sessionToken).toBeTruthy();
  });

  it('joins an existing ACTIVE session instead of creating a duplicate', async () => {
    const qrToken = generateSecureQrToken();
    const { prisma, tableSessionCreate, tableSessionUpdate, tableStatusLogCreate } =
      buildMockPrisma({
        tableRow: {
          id: 'tbl-1',
          restaurant_id: 'rest-1',
          floor_id: 'flr-1',
          label: 'T04',
          capacity: 4,
          status: TableStatus.OCCUPIED,
          current_session_id: 'sess-existing-1',
          qr_token: qrToken,
          is_active: true,
        },
        activeSession: {
          id: 'sess-existing-1',
          status: SessionStatus.ACTIVE,
          guestCount: 2,
        },
      });

    const service = new SessionService(prisma, jwtService, configService);
    const result = await service.scanAndJoinOrCreate({ qrToken, guestCount: 4 });

    expect(result.joinedExisting).toBe(true);
    expect(tableSessionCreate).not.toHaveBeenCalled();
    expect(tableSessionUpdate).toHaveBeenCalledTimes(1);
    expect(tableStatusLogCreate).not.toHaveBeenCalled();
  });

  it('rejects opening a new session on a table needing cleaning', async () => {
    const qrToken = generateSecureQrToken();
    const { prisma } = buildMockPrisma({
      tableRow: {
        id: 'tbl-2',
        restaurant_id: 'rest-1',
        floor_id: 'flr-1',
        label: 'T08',
        capacity: 4,
        status: TableStatus.NEEDS_CLEANING,
        current_session_id: null,
        qr_token: qrToken,
        is_active: true,
      },
    });

    const service = new SessionService(prisma, jwtService, configService);
    await expect(service.scanAndJoinOrCreate({ qrToken })).rejects.toThrow(ConflictException);
  });

  it('rejects malformed QR token with uniform 404', async () => {
    const { prisma } = buildMockPrisma({});
    const service = new SessionService(prisma, jwtService, configService);
    await expect(service.scanAndJoinOrCreate({ qrToken: 'short' })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('enforces device binding and QR token rotation binding on session tokens', async () => {
    const qrToken = generateSecureQrToken();
    const rotatedQrToken = generateSecureQrToken();
    const deviceId = 'device-xyz-99999';

    const token = await jwtService.signAsync(
      {
        sub: 'sess-1',
        sessionId: 'sess-1',
        tableId: 'tbl-1',
        restaurantId: 'rest-1',
        qrTokenHash: hashQrToken(qrToken),
        deviceHash: hashDeviceId(deviceId),
        typ: 'guest_session',
      },
      { secret, expiresIn: 3600 },
    );

    const { prisma } = buildMockPrisma({
      sessionById: {
        id: 'sess-1',
        tableId: 'tbl-1',
        restaurantId: 'rest-1',
        status: SessionStatus.ACTIVE,
        table: {
          id: 'tbl-1',
          restaurantId: 'rest-1',
          qrToken,
          isActive: true,
        },
      },
    });
    const service = new SessionService(prisma, jwtService, configService);

    // Matching device + matching QR succeeds
    await expect(service.verifyGuestSessionToken(token, deviceId)).resolves.toMatchObject({
      sessionId: 'sess-1',
      tableId: 'tbl-1',
    });

    // Missing or mismatched device fails
    await expect(service.verifyGuestSessionToken(token, undefined)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(service.verifyGuestSessionToken(token, 'other-device')).rejects.toThrow(
      UnauthorizedException,
    );

    // Rotated QR token fails
    const rotatedPrisma = buildMockPrisma({
      sessionById: {
        id: 'sess-1',
        tableId: 'tbl-1',
        restaurantId: 'rest-1',
        status: SessionStatus.ACTIVE,
        table: {
          id: 'tbl-1',
          restaurantId: 'rest-1',
          qrToken: rotatedQrToken,
          isActive: true,
        },
      },
    }).prisma;
    const rotatedService = new SessionService(rotatedPrisma, jwtService, configService);
    await expect(rotatedService.verifyGuestSessionToken(token, deviceId)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rate limits repeated scans for the same IP and QR token', () => {
    const guard = new ScanRateLimitGuard();
    const setHeader = jest.fn();
    const qrToken = generateSecureQrToken();

    const ctx = {
      switchToHttp: () => ({
        getRequest: () => ({
          headers: {},
          ip: '127.0.0.1',
          body: { qrToken },
        }),
        getResponse: () => ({ setHeader }),
      }),
    } as unknown as ExecutionContext;

    for (let i = 0; i < 10; i++) {
      expect(guard.canActivate(ctx)).toBe(true);
    }

    expect(() => guard.canActivate(ctx)).toThrow(HttpException);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
  });
});
