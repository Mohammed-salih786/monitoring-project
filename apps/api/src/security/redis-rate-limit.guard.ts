import { CanActivate, ExecutionContext, Injectable, TooManyRequestsException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { RATE_LIMIT_KEY, type RateLimitOptions } from './rate-limit.decorator';
import { RedisService } from './redis.service';

const INCREMENT_SCRIPT = `
local value = redis.call('INCR', KEYS[1])
if value == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return value
`;

@Injectable()
export class RedisRateLimitGuard implements CanActivate {
  constructor(private readonly redis: RedisService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [context.getHandler(), context.getClass()]) ?? { limit: 60, ttlMs: 60_000 };
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const route = `${request.method}:${request.baseUrl}${request.route?.path ?? request.path}`;
    const bucket = Math.floor(Date.now() / options.ttlMs);
    const clientIp = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    const key = `rate:${clientIp}:${route}:${bucket}`;
    const seconds = Math.max(1, Math.ceil(options.ttlMs / 1000));
    const count = Number(await this.redis.client.eval(INCREMENT_SCRIPT, 1, key, String(seconds)));
    const remaining = Math.max(0, options.limit - count);
    response.setHeader('X-RateLimit-Limit', options.limit);
    response.setHeader('X-RateLimit-Remaining', remaining);
    if (count > options.limit) {
      response.setHeader('Retry-After', seconds);
      throw new TooManyRequestsException('Too many requests');
    }
    return true;
  }
}
