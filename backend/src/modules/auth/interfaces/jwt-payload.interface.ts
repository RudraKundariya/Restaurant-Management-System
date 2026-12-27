import { Request } from 'express';
import { UserRole } from '@prisma/client';

export interface AccessTokenPayload {
  sub: string;
  restaurantId: string;
  role: UserRole;
  type: 'access';
  iat?: number;
  exp?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  restaurantId: string;
  role: UserRole;
  jti: string;
  familyId: string;
  type: 'refresh';
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  userId: string;
  restaurantId: string;
  role: UserRole;
  email: string | null;
  name: string;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
  tenantId?: string;
}
