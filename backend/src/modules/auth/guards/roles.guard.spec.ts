import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { RolesGuard } from './roles.guard';
import { AuthRequest } from '../interfaces/jwt-payload.interface';

function createMockContext(user?: AuthRequest['user']): ExecutionContext {
  const request: Partial<AuthRequest> = { user };
  return {
    getHandler: () => (() => undefined) as unknown as ReturnType<ExecutionContext['getHandler']>,
    getClass: () => class Dummy {} as unknown as ReturnType<ExecutionContext['getClass']>,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let reflector: Reflector;
  let guard: RolesGuard;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  it('allows public routes without a user', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(true);
    expect(guard.canActivate(createMockContext())).toBe(true);
  });

  it('allows any authenticated user when no @Roles metadata is set', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(undefined);
    expect(
      guard.canActivate(
        createMockContext({
          userId: 'u1',
          restaurantId: 'r1',
          role: UserRole.WAITER,
          email: null,
          name: 'Waiter',
        }),
      ),
    ).toBe(true);
  });

  it('rejects missing user with UnauthorizedException when roles are required', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce([UserRole.OWNER]);

    expect(() => guard.canActivate(createMockContext())).toThrow(UnauthorizedException);
  });

  it('allows matching role', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce([UserRole.OWNER, UserRole.MANAGER]);

    expect(
      guard.canActivate(
        createMockContext({
          userId: 'u1',
          restaurantId: 'r1',
          role: UserRole.MANAGER,
          email: 'm@example.com',
          name: 'Manager',
        }),
      ),
    ).toBe(true);
  });

  it('blocks disallowed role with ForbiddenException', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce([UserRole.OWNER, UserRole.MANAGER]);

    expect(() =>
      guard.canActivate(
        createMockContext({
          userId: 'u2',
          restaurantId: 'r1',
          role: UserRole.CLEANER,
          email: 'c@example.com',
          name: 'Cleaner',
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});
