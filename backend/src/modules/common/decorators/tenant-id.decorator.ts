import { createParamDecorator, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { AuthRequest } from '../../auth/interfaces/jwt-payload.interface';

export const TenantId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const request = ctx.switchToHttp().getRequest<AuthRequest>();
  const tenantId = request.tenantId ?? request.user?.restaurantId;

  if (!tenantId) {
    throw new ForbiddenException({
      code: 'TENANT_CONTEXT_MISSING',
      message: 'Restaurant context is required for this request',
    });
  }

  return tenantId;
});
