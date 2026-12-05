# Workplace

Employee daily work, hours, value and attendance monitoring. The web app uses Next.js; the REST API uses Python Flask with MongoDB Atlas. No sample business records are created.

## Local setup

1. Install Node.js 22+, Python 3.12+, and Docker Compose.
2. Copy `.env.example` to `.env`, set `MONGODB_URI` and `MONGODB_DB` for your Atlas cluster, and replace secret placeholders. Allow the API host in Atlas Network Access and configure a least-privilege database user.
3. Run `docker compose up -d` from the repository root to start the Flask API, Redis, and MinIO. MongoDB runs in Atlas.
4. Run `npm install`, create/activate a Python virtual environment, and install `apps/api/requirements.txt`.
5. Start the UI with `npm run dev:web`. If running the API outside Docker, start Redis and MinIO with `docker compose up -d redis minio`, then run `npm run dev:api` in another terminal. The UI is at `http://localhost:3000`; API health is at `http://localhost:4000/api/v1/health`; OpenAPI is at `http://localhost:4000/api/docs`.

## First Admin

Set `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` temporarily in `.env`. The password must be at least 12 characters. Run `npm run bootstrap:admin` once, then remove those three values from `.env`. The command refuses to create an Admin if one already exists and stores only an Argon2id password hash. There is no built-in password or default Admin.

## Data and security invariants

- No sample, dummy, mock or seeded business records.
- Work value is explicitly entered. It is never derived from hours or reference rates.
- Money and hours are BSON `Decimal128` values; do not convert them to floating point for calculations.
- Timestamps are stored with timezone and the default business timezone is `Asia/Kolkata`.
- API authorization scopes directory queries by role and assigned team; new business queries must follow that pattern.
- Audit records are insert-only through application routes; configure Atlas API credentials with insert/read but no update/delete permissions on the audit collection in production.

## Implementation status

Implemented in this build: empty-state dashboard shell, employee self-registration with a fixed Employee role, CLI-only initial Admin bootstrap, scoped employee directory, task and work-log APIs, server-timestamped timers, attendance check-in/out and verification, configurable shifts, leave request and review APIs, and attendance/leave screens. Dashboard KPIs remain blank until analytics queries are implemented; no totals are fabricated.

Still required for the full requested platform: leave quotas and calendar, analytics and currency-aware totals, filtered async CSV/XLSX/PDF exports, BullMQ workflows, in-app/Slack/WhatsApp notifications, richer settings and directory editing, reports and audit log screens, OAuth deployment configuration, and end-to-end Atlas-backed verification. S3/MinIO is provisioned locally but file upload flows are not implemented. Configure Atlas and Redis, then install the Flask dependencies before running the API.
