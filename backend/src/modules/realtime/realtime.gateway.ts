import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { UserRole } from '@prisma/client';
import type { Server, Socket } from 'socket.io';
import type { AccessTokenPayload } from '../auth/interfaces/jwt-payload.interface';
import { SessionService } from '../session/session.service';

export function getRestaurantRoom(restaurantId: string): string {
  return `restaurant:${restaurantId}`;
}

export function getRestaurantMenuRoom(restaurantId: string): string {
  return `restaurant:${restaurantId}:menu`;
}

export function getManagersRoom(restaurantId: string): string {
  return `restaurant:${restaurantId}:managers`;
}

export function getSessionRoom(sessionId: string): string {
  return `session:${sessionId}`;
}

function parseAllowedOrigins(): string[] {
  const raw = process.env.CORS_ORIGINS?.trim();
  if (!raw) {
    return ['http://localhost:3000', 'http://localhost:5173'];
  }
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

@WebSocketGateway({
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const allowed = parseAllowedOrigins();
      callback(null, allowed.includes(origin) || allowed.includes('*'));
    },
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly sessionService: SessionService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const auth = (client.handshake.auth ?? {}) as {
        kind?: string;
        token?: string;
        deviceId?: string;
      };
      const authHeader = client.handshake.headers.authorization;
      const bearer =
        typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
          ? authHeader.slice(7).trim()
          : '';
      const token = (auth.token?.trim() || bearer).trim();
      const kind = auth.kind === 'staff' ? 'staff' : 'guest';

      if (!token) {
        client.emit('auth.error', { code: 'TOKEN_REQUIRED', message: 'Authentication required' });
        client.disconnect(true);
        return;
      }

      if (kind === 'guest') {
        const headerDevice = client.handshake.headers['x-device-id'];
        const deviceId =
          auth.deviceId?.trim() || (typeof headerDevice === 'string' ? headerDevice.trim() : '');
        const session = await this.sessionService.verifyGuestSessionToken(token, deviceId);
        const room = getSessionRoom(session.sessionId);
        const menuRoom = getRestaurantMenuRoom(session.restaurantId);
        await client.join([room, menuRoom]);
        client.data.kind = 'guest';
        client.data.sessionId = session.sessionId;
        client.data.tableId = session.tableId;
        client.data.restaurantId = session.restaurantId;
        client.emit('connection.ready', {
          kind: 'guest',
          sessionId: session.sessionId,
          tableId: session.tableId,
          room,
          rooms: [room, menuRoom],
        });
        return;
      }

      // Staff handshake -> joins restaurant room (and managers room for Owner/Manager)
      const secret = this.configService.get<string>('JWT_ACCESS_SECRET')?.trim();
      if (!secret) {
        throw new Error('JWT_ACCESS_SECRET not configured');
      }
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token, { secret });
      if (!payload.restaurantId || !payload.sub || !payload.role) {
        throw new Error('Invalid staff token');
      }

      const rooms = [
        getRestaurantRoom(payload.restaurantId),
        getRestaurantMenuRoom(payload.restaurantId),
      ];
      if (payload.role === UserRole.OWNER || payload.role === UserRole.MANAGER) {
        rooms.push(getManagersRoom(payload.restaurantId));
      }
      await client.join(rooms);
      client.data.kind = 'staff';
      client.data.userId = payload.sub;
      client.data.restaurantId = payload.restaurantId;
      client.data.role = payload.role;
      client.emit('connection.ready', {
        kind: 'staff',
        restaurantId: payload.restaurantId,
        role: payload.role,
        rooms,
      });
    } catch (err) {
      this.logger.debug(
        `Rejected socket ${client.id}: ${err instanceof Error ? err.message : String(err)}`,
      );
      client.emit('auth.error', {
        code: 'INVALID_TOKEN',
        message: 'Socket authentication failed',
      });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug(`Socket disconnected: ${client.id}`);
  }

  @SubscribeMessage('ping')
  handlePing() {
    return { event: 'pong', timestamp: Date.now() };
  }

  emitToSession(sessionId: string, event: string, payload: unknown): void {
    if (!this.server) return;
    this.server.to(getSessionRoom(sessionId)).emit(event, payload);
  }

  emitToRestaurant(restaurantId: string, event: string, payload: unknown): void {
    if (!this.server) return;
    this.server.to(getRestaurantRoom(restaurantId)).emit(event, payload);
  }

  emitToRestaurantMenu(restaurantId: string, event: string, payload: unknown): void {
    if (!this.server) return;
    this.server.to(getRestaurantMenuRoom(restaurantId)).emit(event, payload);
  }

  emitToManagers(restaurantId: string, event: string, payload: unknown): void {
    if (!this.server) return;
    this.server.to(getManagersRoom(restaurantId)).emit(event, payload);
  }
}
