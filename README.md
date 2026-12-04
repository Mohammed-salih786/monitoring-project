# Workplace

Employee daily work, hours, value and attendance monitoring. The first implementation phase establishes the application shell, API foundation, PostgreSQL model and local infrastructure. No sample business records are created.

## Local setup

1. Install Node.js 22+ and Docker Compose.
2. Copy `.env.example` to `.env` and replace the required secret placeholders with unique random values. Set `DATABASE_URL` to the same PostgreSQL credentials.
3. Run `docker compose up -d` from the repository root to start PostgreSQL, Redis and MinIO.
4. Run `npm install`, then `npm run prisma:generate` and `npm run prisma:migrate`.
5. Start the UI with `npm run dev:web` and the API with `npm run dev:api` in separate terminals. The UI is at `http://localhost:3000`; API health is at `http://localhost:4000/api/v1/health`; OpenAPI is at `http://localhost:4000/api/docs`.

## First Admin

Set `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` temporarily in `.env`. The password must be at least 12 characters. Run `npm run bootstrap:admin` once, then remove those three values from `.env`. The command refuses to create an Admin if one already exists and stores only an Argon2id password hash. There is no built-in password or default Admin.

## Data and security invariants

- No sample, dummy, mock or seeded business records.
- Work value is explicitly entered. It is never derived from hours or reference rates.
- Money and hours are PostgreSQL `DECIMAL` values; do not convert them to JavaScript floating-point values for calculations.
- Timestamps are stored with timezone and the default business timezone is `Asia/Kolkata`.
- API authorization scopes directory queries by role and assigned team; new business queries must follow that pattern.
- Audit rows are protected from update and delete by a database trigger in the initial migration.

## Implementation status

Implemented in this build: empty-state dashboard shell, invite-only authentication, scoped employee directory, task and work-log APIs, server-timestamped timers, attendance check-in/out and verification, configurable shifts, leave request and review APIs, and attendance/leave screens. Dashboard KPIs remain blank until analytics queries are implemented; no totals are fabricated.

Still required for the full requested platform: leave quotas and calendar, analytics and currency-aware totals, filtered async CSV/XLSX/PDF exports, BullMQ workflows, in-app/Slack/WhatsApp notifications, richer settings and directory editing, reports and audit log screens, OAuth deployment configuration, and end-to-end database-backed verification. S3/MinIO is provisioned locally but file upload flows are not implemented. The API and Prisma schema require dependency-backed compilation and migration validation before production use.
