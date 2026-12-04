# API

NestJS REST API. `GET /api/v1/health` is the liveness endpoint and `/api/docs` serves OpenAPI. Validation rejects unknown DTO fields. Email/password and verified Google sign-in, invitation acceptance, email invitation delivery, single-use password reset, refresh-token rotation, logout revocation, scoped employee directory, tasks, decimal work logs and server-timestamped timers are implemented. Attendance events, attendance verification, Admin overrides, shift schedules, leave requests and scoped manager reviews are also implemented. Analytics and exports are not implemented yet. No business endpoint should be added without server-side role and record-scope authorization.

Run from the repository root after installing dependencies and starting PostgreSQL:

```sh
npm run prisma:generate
npm run dev:api
```

The first Admin bootstrap reads `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` from the root `.env`, hashes the password with Argon2id, and serializes concurrent bootstrap attempts with a PostgreSQL advisory lock.

Set a unique `JWT_SECRET` of at least 32 characters. Configure SMTP to send invitation and password-reset links and set `GOOGLE_CLIENT_ID` for Google sign-in. Access tokens expire in 15 minutes; refresh tokens are stored only as SHA-256 hashes, single-use and rotated on refresh. Redis stores access-token revocations and sliding idle-session expiry. The API reads the current account role from PostgreSQL on every authenticated request.

Request throttling is shared through Redis. When deployed behind a trusted reverse proxy, set `TRUST_PROXY_HOPS` to the exact number of trusted proxy hops and keep the API inaccessible to direct untrusted clients.
