import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthRequest, AuthenticatedUser } from '../interfaces/jwt-payload.interface';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser | undefined => {
    const request = ctx.switchToHttp().getRequest<AuthRequest>();
    return request.user;
  },
);
