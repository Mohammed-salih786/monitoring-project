# Flask API

Python 3.12 Flask REST API backed by MongoDB Atlas. `GET /api/v1/health` checks the database connection, and `/api/docs` serves the OpenAPI document. Collections and indexes are created on first API request; no business documents are seeded.

From the repository root, install Python dependencies and start the API:

```sh
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r apps/api/requirements.txt
npm run dev:api
```

Set `MONGODB_URI` and `MONGODB_DB` for your Atlas cluster. Configure Atlas Network Access and use a least-privilege database user. Redis provides shared rate limits, access-token revocation, and idle session state. Local development can use the process-local memory fallback when `APP_ENV=development` and Redis is unavailable; this fallback resets sessions and limits when the API restarts. Set `APP_ENV=production` in deployments, where Redis is required. The first Admin bootstrap reads `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` from the root `.env`; `npm run bootstrap:admin` refuses a second Admin and stores only an Argon2id password hash. Remove these variables after bootstrap. No default account is created.

Set a unique `JWT_SECRET` of at least 32 characters. Configure SMTP to send invitation and password-reset links and set `GOOGLE_CLIENT_ID` for Google sign-in. Access tokens expire in 15 minutes; refresh tokens are stored only as SHA-256 hashes, single-use and rotated on refresh. MongoDB stores money and hours as BSON `Decimal128` values. Audit records are insert-only in API routes; production Atlas credentials should lack update/delete permission on that collection.

Request throttling and session revocation use Redis. When deployed behind a trusted reverse proxy, configure trusted proxy handling and keep the API inaccessible to direct untrusted clients.
