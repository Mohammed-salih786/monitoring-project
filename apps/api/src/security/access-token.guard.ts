import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from './redis.service';
import type { AuthenticatedRequest } from './authenticated-user';
import type { Role } from '@prisma/client';

type Claims = { sub: string; sid: string; jti: string; exp: number };
const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) throw new UnauthorizedException('Authentication required');
    const [header, payload, signature, extra] = token.split('.');
    if (!header || !payload || !signature || extra) throw new UnauthorizedException('Invalid access token');
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
    const expected = b64url(createHmac('sha256', secret).update(`${header}.${payload}`).digest());
    const left = Buffer.from(signature);
    const right = Buffer.from(expected);
    if (left.length !== right.length || !timingSafeEqual(left, right)) throw new UnauthorizedException('Invalid access token');
    let claims: Claims;
    try {
      const decodedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as { alg?: string; typ?: string };
      if (decodedHeader.alg !== 'HS256' || decodedHeader.typ !== 'JWT') throw new Error('Unsupported token header');
      claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Claims;
    }
    catch { throw new UnauthorizedException('Invalid access token'); }
    if (!claims.sub || !claims.sid || !claims.jti || claims.exp <= Math.floor(Date.now() / 1000)) throw new UnauthorizedException('Expired access token');
    if (await this.redis.client.exists(`revoked:${claims.jti}`)) throw new UnauthorizedException('Session revoked');
    const idleKey = `idle:${claims.sid}`;
    if (!await this.redis.client.exists(idleKey)) throw new UnauthorizedException('Session expired due to inactivity');
    const session = await this.prisma.refreshSession.findFirst({ where: { id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: new Date() } }, include: { user: { select: { id: true, email: true, role: true, active: true } } } });
    const user = session?.user;
    if (!user?.active) throw new UnauthorizedException('Account is unavailable');
    const idleMinutes = Math.min(480, Math.max(5, Number(process.env.IDLE_TIMEOUT_MINUTES ?? 30) || 30));
    await this.redis.client.expire(idleKey, idleMinutes * 60);
    request.user = { id: user.id, email: user.email, role: user.role as Role };
    request.tokenId = claims.jti;
    request.sessionId = claims.sid;
    const allowed = this.reflector.getAllAndOverride<Role[]>('allowed-roles', [context.getHandler(), context.getClass()]);
    return !allowed || allowed.includes(user.role);
  }
}
