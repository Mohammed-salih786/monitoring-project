import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { Role } from '@prisma/client';

export type AuthenticatedUser = { id: string; email: string; role: Role };
export type AuthenticatedRequest = Request & { user?: AuthenticatedUser; tokenId?: string; sessionId?: string };

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthenticatedUser => {
  return context.switchToHttp().getRequest<AuthenticatedRequest>().user!;
});
