import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AuthRequest } from '../../auth/interfaces/jwt-payload.interface';
import { TenantGuard } from './tenant.guard';

function createMockContext(request: Partial<AuthRequest>): ExecutionContext {
  return {
    getHandler: () => (() => undefined) as unknown as ReturnType<ExecutionContext['getHandler']>,
    getClass: () => class Dummy {} as unknown as ReturnType<ExecutionContext['getClass']>,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('TenantGuard', () => {
  let reflector: Reflector;
  let guard: TenantGuard;

  const user = {
    userId: 'user-1',
    restaurantId: 'rest-a',
    role: UserRole.OWNER,
    email: 'owner@a.test',
    name: 'Owner A',
  };

  beforeEach(() => {
    reflector = new Reflector();
    guard = new TenantGuard(reflector);
  });

  it('allows public routes without a user', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(true);
    expect(createMockContext({})).toBeDefined();
    expect(guard.canActivate(createMockContext({}))).toBe(true);
  });

  it('rejects unauthenticated requests on non-public routes', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(false);
    expect(() => guard.canActivate(createMockContext({ headers: {} }))).toThrow(
      UnauthorizedException,
    );
  });

  it('attaches tenantId from verified user when no override is passed', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(false);
    const req: Partial<AuthRequest> = { user, headers: {}, params: {}, query: {}, body: {} };
    expect(guard.canActivate(createMockContext(req))).toBe(true);
    expect(req.tenantId).toBe('rest-a');
  });

  it('allows matching x-restaurant-id header', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(false);
    const req: Partial<AuthRequest> = {
      user,
      headers: { 'x-restaurant-id': 'rest-a' },
      params: {},
      query: {},
      body: {},
    };
    expect(guard.canActivate(createMockContext(req))).toBe(true);
    expect(req.tenantId).toBe('rest-a');
  });

  it('blocks mismatched x-restaurant-id header with ForbiddenException', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(false);
    const req: Partial<AuthRequest> = {
      user,
      headers: { 'x-restaurant-id': 'rest-b' },
      params: {},
      query: {},
      body: {},
    };
    expect(() => guard.canActivate(createMockContext(req))).toThrow(ForbiddenException);
  });

  it('blocks mismatched restaurantId query or body with ForbiddenException', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);

    expect(() =>
      guard.canActivate(
        createMockContext({ user, headers: {}, params: {}, query: { restaurantId: 'rest-b' } }),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        createMockContext({
          user,
          headers: {},
          params: {},
          query: {},
          body: { restaurantId: 'rest-b' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});
