import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthService } from '../auth.service';
import { AuthRequest } from '../interfaces/jwt-payload.interface';
import { JwtAuthGuard } from './jwt-auth.guard';

function createMockContext(request: Partial<AuthRequest>): ExecutionContext {
  return {
    getHandler: () => (() => undefined) as unknown as ReturnType<ExecutionContext['getHandler']>,
    getClass: () => class Dummy {} as unknown as ReturnType<ExecutionContext['getClass']>,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard', () => {
  let reflector: Reflector;
  let authService: { verifyAccessToken: jest.Mock };
  let prisma: { user: { findUnique: jest.Mock } };
  let guard: JwtAuthGuard;

  beforeEach(() => {
    reflector = new Reflector();
    authService = { verifyAccessToken: jest.fn() };
    prisma = { user: { findUnique: jest.fn() } };
    guard = new JwtAuthGuard(
      reflector,
      authService as unknown as AuthService,
      prisma as unknown as PrismaService,
    );
  });

  it('allows routes decorated with @Public()', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(true);
    await expect(guard.canActivate(createMockContext({ headers: {} }))).resolves.toBe(true);
    expect(authService.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('rejects requests without Authorization Bearer header', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(false);
    await expect(guard.canActivate(createMockContext({ headers: {} }))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects malformed empty Bearer token', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(false);
    await expect(
      guard.canActivate(createMockContext({ headers: { authorization: 'Bearer   ' } })),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('attaches verified user from database to request', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(false);
    authService.verifyAccessToken.mockResolvedValueOnce({
      sub: 'user-1',
      restaurantId: 'rest-1',
      role: UserRole.MANAGER,
      type: 'access',
    });
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      restaurantId: 'rest-1',
      role: UserRole.MANAGER,
      email: 'manager@test.in',
      name: 'Manager',
      isActive: true,
    });

    const req: Partial<AuthRequest> = { headers: { authorization: 'Bearer valid-token' } };
    await expect(guard.canActivate(createMockContext(req))).resolves.toBe(true);
    expect(req.user).toEqual({
      userId: 'user-1',
      restaurantId: 'rest-1',
      role: UserRole.MANAGER,
      email: 'manager@test.in',
      name: 'Manager',
    });
  });

  it('rejects inactive users or mismatched role/restaurant claims', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    authService.verifyAccessToken.mockResolvedValueOnce({
      sub: 'user-1',
      restaurantId: 'rest-1',
      role: UserRole.OWNER,
      type: 'access',
    });
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      restaurantId: 'rest-1',
      role: UserRole.WAITER, // demoted since token was issued
      email: 'u@test.in',
      name: 'User',
      isActive: true,
    });

    await expect(
      guard.canActivate(createMockContext({ headers: { authorization: 'Bearer stale-token' } })),
    ).rejects.toThrow(UnauthorizedException);
  });
});
