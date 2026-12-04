import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT_KEY = 'rate-limit';
export type RateLimitOptions = { limit: number; ttlMs: number };
export const RateLimit = (limit: number, ttlMs = 60_000) => SetMetadata(RATE_LIMIT_KEY, { limit, ttlMs } satisfies RateLimitOptions);
