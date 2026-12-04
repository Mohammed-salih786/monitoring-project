import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RedisService } from './redis.service';
import { RedisRateLimitGuard } from './redis-rate-limit.guard';

@Global()
@Module({
  providers: [RedisService, RedisRateLimitGuard, { provide: APP_GUARD, useClass: RedisRateLimitGuard }],
  exports: [RedisService],
})
export class SecurityModule {}
