import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ActorType, SessionStatus, TableStatus } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { isValidQrTokenFormat } from '../tables/qr.service';
import { ScanSessionDto } from './dto/scan-session.dto';
import {
  AuthenticatedGuestSession,
  GuestSessionJwtPayload,
} from './interfaces/guest-session-payload.interface';

export const GUEST_SESSION_TTL_SECONDS = 6 * 60 * 60; // 6 hours

export function hashQrToken(qrToken: string): string {
  return createHash('sha256').update(qrToken).digest('hex').slice(0, 16);
}

export function hashDeviceId(deviceId: string): string {
  return createHash('sha256').update(deviceId.trim()).digest('hex').slice(0, 24);
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private getGuestSessionSecret(): string {
    const secret = this.configService.get<string>('GUEST_SESSION_SECRET')?.trim();
    if (!secret) {
      throw new Error('GUEST_SESSION_SECRET is not configured');
    }
    return secret;
  }

  async scanAndJoinOrCreate(dto: ScanSessionDto, headerDeviceId?: string) {
    const qrToken = dto.qrToken.trim();
    if (!isValidQrTokenFormat(qrToken)) {
      throw new NotFoundException({
        code: 'INVALID_QR_TOKEN',
        message: 'This QR code is invalid or no longer active.',
      });
    }

    const effectiveDeviceId = (dto.deviceId?.trim() || headerDeviceId?.trim() || '').slice(0, 128);
    const deviceHash = effectiveDeviceId ? hashDeviceId(effectiveDeviceId) : undefined;

    const txResult = await this.prisma.$transaction(async (tx) => {
      // Lock the table row so simultaneous scans at one table never create duplicate active sessions
      const lockedRows = await tx.$queryRaw<
        Array<{
          id: string;
          restaurant_id: string;
          floor_id: string;
          label: string;
          capacity: number;
          status: TableStatus;
          current_session_id: string | null;
          qr_token: string;
          is_active: boolean;
        }>
      >`
        SELECT id, restaurant_id, floor_id, label, capacity, status, current_session_id, qr_token, is_active
        FROM tables
        WHERE qr_token = ${qrToken}
        FOR UPDATE
      `;

      const tableRow = lockedRows[0];
      if (!tableRow || !tableRow.is_active) {
        throw new NotFoundException({
          code: 'INVALID_QR_TOKEN',
          message: 'This QR code is invalid or no longer active.',
        });
      }

      const [restaurant, floor] = await Promise.all([
        tx.restaurant.findUniqueOrThrow({
          where: { id: tableRow.restaurant_id },
          select: { id: true, name: true, slug: true, currency: true },
        }),
        tx.floor.findUniqueOrThrow({
          where: { id: tableRow.floor_id },
          select: { name: true },
        }),
      ]);

      // Check for an existing ACTIVE session for this table
      let activeSession = tableRow.current_session_id
        ? await tx.tableSession.findFirst({
            where: {
              id: tableRow.current_session_id,
              restaurantId: tableRow.restaurant_id,
              tableId: tableRow.id,
              status: SessionStatus.ACTIVE,
            },
          })
        : null;

      if (!activeSession) {
        activeSession = await tx.tableSession.findFirst({
          where: {
            restaurantId: tableRow.restaurant_id,
            tableId: tableRow.id,
            status: SessionStatus.ACTIVE,
          },
          orderBy: { startedAt: 'desc' },
        });
      }

      const now = new Date();

      if (activeSession) {
        // Guests scanning the same active table join the same shared session
        const updatedSession = await tx.tableSession.update({
          where: { id: activeSession.id },
          data: {
            lastActivityAt: now,
            ...(dto.guestCount !== undefined ? { guestCount: dto.guestCount } : {}),
          },
        });

        if (tableRow.current_session_id !== activeSession.id) {
          await tx.table.update({
            where: { id: tableRow.id },
            data: { currentSessionId: activeSession.id },
          });
        }

        return {
          joinedExisting: true,
          session: updatedSession,
          table: {
            id: tableRow.id,
            label: tableRow.label,
            capacity: tableRow.capacity,
            status: tableRow.status,
            floorName: floor.name,
            qrToken: tableRow.qr_token,
          },
          restaurant,
        };
      }

      // Reject opening a new session on a dirty / out-of-service table (SRMS-06 s7)
      if (
        tableRow.status === TableStatus.NEEDS_CLEANING ||
        tableRow.status === TableStatus.CLEANING_IN_PROGRESS ||
        tableRow.status === TableStatus.OUT_OF_SERVICE
      ) {
        throw new ConflictException({
          code: 'TABLE_UNAVAILABLE',
          message:
            'This table is currently being prepared. Please ask a staff member for assistance.',
        });
      }

      const createdSession = await tx.tableSession.create({
        data: {
          restaurantId: tableRow.restaurant_id,
          tableId: tableRow.id,
          status: SessionStatus.ACTIVE,
          openedBy: ActorType.CUSTOMER,
          guestCount: dto.guestCount ?? null,
          startedAt: now,
          lastActivityAt: now,
        },
      });

      const nextStatus =
        tableRow.status === TableStatus.AVAILABLE || tableRow.status === TableStatus.RESERVED
          ? TableStatus.OCCUPIED
          : tableRow.status;

      await tx.table.update({
        where: { id: tableRow.id },
        data: {
          currentSessionId: createdSession.id,
          ...(nextStatus !== tableRow.status ? { status: nextStatus, statusChangedAt: now } : {}),
        },
      });

      if (nextStatus !== tableRow.status) {
        await tx.tableStatusLog.create({
          data: {
            restaurantId: tableRow.restaurant_id,
            tableId: tableRow.id,
            fromStatus: tableRow.status,
            toStatus: nextStatus,
            reason: 'QR_SCAN',
            actorType: ActorType.CUSTOMER,
          },
        });
      }

      return {
        joinedExisting: false,
        session: createdSession,
        table: {
          id: tableRow.id,
          label: tableRow.label,
          capacity: tableRow.capacity,
          status: nextStatus,
          floorName: floor.name,
          qrToken: tableRow.qr_token,
        },
        restaurant,
      };
    });

    const payload: GuestSessionJwtPayload = {
      sub: txResult.session.id,
      sessionId: txResult.session.id,
      tableId: txResult.table.id,
      restaurantId: txResult.restaurant.id,
      qrTokenHash: hashQrToken(txResult.table.qrToken),
      ...(deviceHash ? { deviceHash } : {}),
      typ: 'guest_session',
    };

    const sessionToken = await this.jwtService.signAsync(payload, {
      secret: this.getGuestSessionSecret(),
      expiresIn: GUEST_SESSION_TTL_SECONDS,
    });

    return {
      sessionToken,
      expiresIn: GUEST_SESSION_TTL_SECONDS,
      joinedExisting: txResult.joinedExisting,
      session: {
        id: txResult.session.id,
        status: txResult.session.status,
        guestCount: txResult.session.guestCount,
        startedAt: txResult.session.startedAt,
        lastActivityAt: txResult.session.lastActivityAt,
      },
      table: {
        id: txResult.table.id,
        label: txResult.table.label,
        capacity: txResult.table.capacity,
        status: txResult.table.status,
        floorName: txResult.table.floorName,
      },
      restaurant: txResult.restaurant,
    };
  }

  async verifyGuestSessionToken(
    token: string,
    deviceId?: string,
  ): Promise<AuthenticatedGuestSession> {
    let payload: GuestSessionJwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<GuestSessionJwtPayload>(token, {
        secret: this.getGuestSessionSecret(),
      });
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_GUEST_SESSION',
        message: 'Session token is invalid or expired. Please scan your table QR again.',
      });
    }

    if (
      payload.typ !== 'guest_session' ||
      !payload.sessionId ||
      !payload.tableId ||
      !payload.restaurantId ||
      !payload.qrTokenHash
    ) {
      throw new UnauthorizedException({
        code: 'INVALID_GUEST_SESSION',
        message: 'Session token payload is invalid.',
      });
    }

    if (payload.deviceHash) {
      if (!deviceId || hashDeviceId(deviceId) !== payload.deviceHash) {
        throw new UnauthorizedException({
          code: 'DEVICE_MISMATCH',
          message: 'Session token is bound to a different device. Please scan the QR code again.',
        });
      }
    }

    const session = await this.prisma.tableSession.findUnique({
      where: { id: payload.sessionId },
      include: {
        table: {
          select: {
            id: true,
            restaurantId: true,
            qrToken: true,
            isActive: true,
          },
        },
      },
    });

    if (
      !session ||
      session.status !== SessionStatus.ACTIVE ||
      session.tableId !== payload.tableId ||
      session.restaurantId !== payload.restaurantId ||
      !session.table.isActive
    ) {
      throw new UnauthorizedException({
        code: 'SESSION_CLOSED',
        message: 'This table session is no longer active. Please scan the QR code again.',
      });
    }

    // Binding check: rotating the table QR immediately invalidates prior session tokens
    if (hashQrToken(session.table.qrToken) !== payload.qrTokenHash) {
      throw new UnauthorizedException({
        code: 'QR_TOKEN_ROTATED',
        message: 'This table QR code was refreshed. Please scan the updated QR card.',
      });
    }

    return {
      sessionId: session.id,
      tableId: session.tableId,
      restaurantId: session.restaurantId,
      qrTokenHash: payload.qrTokenHash,
      deviceHash: payload.deviceHash,
    };
  }

  async getCurrentSession(auth: AuthenticatedGuestSession) {
    const session = await this.prisma.tableSession.findFirst({
      where: {
        id: auth.sessionId,
        restaurantId: auth.restaurantId,
        tableId: auth.tableId,
        status: SessionStatus.ACTIVE,
      },
      include: {
        table: {
          include: {
            floor: { select: { name: true } },
          },
        },
        restaurant: {
          select: {
            id: true,
            name: true,
            slug: true,
            currency: true,
          },
        },
      },
    });

    if (!session) {
      throw new UnauthorizedException({
        code: 'SESSION_CLOSED',
        message: 'This table session is no longer active.',
      });
    }

    return {
      session: {
        id: session.id,
        status: session.status,
        guestCount: session.guestCount,
        startedAt: session.startedAt,
        lastActivityAt: session.lastActivityAt,
      },
      table: {
        id: session.table.id,
        label: session.table.label,
        capacity: session.table.capacity,
        status: session.table.status,
        floorName: session.table.floor.name,
      },
      restaurant: session.restaurant,
    };
  }

  async updateGuestCount(auth: AuthenticatedGuestSession, guestCount: number) {
    const updated = await this.prisma.tableSession.updateMany({
      where: {
        id: auth.sessionId,
        restaurantId: auth.restaurantId,
        tableId: auth.tableId,
        status: SessionStatus.ACTIVE,
      },
      data: {
        guestCount,
        lastActivityAt: new Date(),
      },
    });

    if (updated.count === 0) {
      throw new UnauthorizedException({
        code: 'SESSION_CLOSED',
        message: 'This table session is no longer active.',
      });
    }

    return this.getCurrentSession(auth);
  }
}
