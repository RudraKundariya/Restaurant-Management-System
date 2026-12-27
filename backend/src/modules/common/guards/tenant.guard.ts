import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../auth/decorators/public.decorator';
import { AuthRequest } from '../../auth/interfaces/jwt-payload.interface';

/**
 * Enforces tenant isolation on every authenticated route:
 * - Attaches `request.tenantId` strictly from the verified JWT/DB user (`user.restaurantId`).
 * - Rejects with 403 CROSS_TENANT_ACCESS if any client-supplied restaurantId
 *   (header `x-restaurant-id`, route param, query param, or body field) differs.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthRequest>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Authentication required',
      });
    }

    const userTenantId = user.restaurantId;

    const candidates: Array<{ source: string; value: unknown }> = [
      { source: 'x-restaurant-id header', value: request.headers['x-restaurant-id'] },
      { source: 'restaurantId param', value: request.params?.restaurantId },
      { source: 'restaurantId query', value: request.query?.restaurantId },
      {
        source: 'restaurantId body',
        value:
          request.body && typeof request.body === 'object'
            ? (request.body as Record<string, unknown>).restaurantId
            : undefined,
      },
    ];

    for (const candidate of candidates) {
      if (candidate.value === undefined || candidate.value === null || candidate.value === '') {
        continue;
      }

      if (typeof candidate.value !== 'string' || candidate.value.trim() !== userTenantId) {
        throw new ForbiddenException({
          code: 'CROSS_TENANT_ACCESS',
          message: `Access denied: ${candidate.source} does not match your restaurant`,
        });
      }
    }

    request.tenantId = userTenantId;
    return true;
  }
}
