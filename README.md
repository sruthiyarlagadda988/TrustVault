# TrustVault

TrustVault is a secure document-sharing application for the Snovasys Fresher Hiring Challenge 2026 – Recruitment II. It lets users store documents privately and share them with registered users using controlled permissions.

The application includes secure registration and login, PostgreSQL-backed sessions, CSRF protection, login throttling, private document uploads, owner-only document management, authenticated document view/download streaming, owner-controlled sharing with VIEW and DOWNLOAD permissions, immediate revocation for subsequent requests, and a tamper-evident audit trail. The dashboard shows recent authorized activity, and the Audit Trail page provides scoped history and administrator-only chain verification.

This is a challenge project, not a production-ready deployment. See [Current limitations](#current-limitations) for remaining operational and security-hardening work.

## Technology stack

- Frontend: React, Vite, and React Router
- Backend: Node.js, Express, and PostgreSQL
- Password hashing: Argon2id
- Authentication: PostgreSQL-backed Express sessions and CSRF tokens
- Database driver and migrations: `pg` and a migration runner included in this repository
- Tests: Jest, Supertest, and Playwright browser tests

## Project layout

- `frontend/` contains the React application and Vite development-server configuration.
- `backend/src/` contains the Express app, environment configuration, PostgreSQL pool and migrations, middleware, and server entry point.
- `backend/migrations/` contains versioned PostgreSQL schema migrations.
- `backend/test/` contains Jest unit and API integration tests.
- `backend/src/controllers/`, `routes/`, `services/`, `validators/`, and `middleware/` keep authentication code separated by responsibility.
- `backend/storage/` contains private upload files and is ignored by Git; it is not served by Express.
- `docs/` contains the architecture notes.

## Prerequisites

- Node.js 20.19 or newer (Node.js 24 LTS is recommended)
- npm
- PostgreSQL 14 or newer, running locally or reachable from your machine

The PostgreSQL command-line tools (`psql`, `createdb`) are convenient but not required if you create the database using another PostgreSQL administration tool.

## Installation

Open a terminal in the `TrustVault` directory and install each application separately:

```powershell
cd backend
npm ci
cd ..\frontend
npm ci
```

## Environment variables

Create a backend environment file from the example:

```powershell
cd backend
Copy-Item .env.example .env
```

Edit `backend/.env` for your local PostgreSQL user, password, and database. Generate a unique session secret instead of using the example value:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Set that output as `SESSION_SECRET` in `backend/.env`. Do not commit `.env` or use the example secret outside local setup. The example database URL is only a placeholder.

Available backend variables:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Runtime environment (`development` or `production`) |
| `PORT` | Express listening port (default `3000`) |
| `TRUST_PROXY_HOPS` | Number of trusted reverse-proxy hops; keep `0` unless the API is only reachable through a trusted proxy |
| `FRONTEND_ORIGIN` | Exact allowed browser origin for CORS (local default in `.env.example`) |
| `DATABASE_URL` | PostgreSQL connection URL |
| `SESSION_SECRET` | Secret for signing server-side sessions and keyed login-rate-limit fingerprints; at least 32 characters |

## Database setup

Create a PostgreSQL database and application role using your preferred PostgreSQL administration tool. For example, from a PostgreSQL shell as an administrator:

```sql
CREATE ROLE trustvault_app LOGIN PASSWORD 'replace-with-a-local-password';
CREATE DATABASE trustvault OWNER trustvault_app;
```

Use the new role and database in `DATABASE_URL`, for example:

```text
postgresql://trustvault_app:your-local-password@localhost:5432/trustvault
```

Run the versioned schema migrations from the backend directory:

```powershell
npm run db:migrate
```

The migration runner creates a migration history table, applies unapplied SQL migrations transactionally, and rejects edits to a migration that has already been applied. The migrations create users, document metadata, shares, server-side sessions, audit events, login-rate-limit counters, and supporting indexes. Document bytes are kept in private storage rather than PostgreSQL. Passwords are stored only as Argon2id hashes.

Run migrations before starting the API:

```powershell
cd backend
npm run db:migrate
```

## Development

Run the backend and frontend in separate terminals.

Backend:

```powershell
cd backend
npm run dev
```

Frontend:

```powershell
cd frontend
npm run dev
```

The frontend is served by Vite (normally at `http://localhost:5173`). The API is served at `http://localhost:3000`; check `GET /api/health` to verify the API and PostgreSQL connection.
During development, Vite forwards `/api` requests to the backend at `http://localhost:3000`.

Authentication endpoints:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/auth/csrf` (creates or returns the session-bound CSRF token required for state-changing requests)
- `POST /api/documents/upload` (authenticated, CSRF-protected multipart upload; form field `document`)
- `GET /api/documents/my-documents` (returns only metadata owned by the authenticated account)
- `DELETE /api/documents/:documentId` (owner-only soft delete; retains document and audit history)
- `GET /api/documents/:documentId/view` (streams after a fresh owner or active VIEW/DOWNLOAD permission check)
- `GET /api/documents/:documentId/download` (streams as an attachment after a fresh owner or active DOWNLOAD permission check)
- `POST /api/documents/:documentId/share` (owner shares with a registered account by email using VIEW or DOWNLOAD)
- `GET /api/documents/:documentId/shares` (owner-only sharing history, including revoked records)
- `GET /api/documents/shared-with-me` (lists active shares for the signed-in recipient)
- `PATCH /api/shares/:shareId/permission` (owner changes an active share's permission)
- `DELETE /api/shares/:shareId` (owner revokes access without deleting sharing history)
- `GET /api/audit` (authenticated, owner/account-scoped, paginated audit events)
- `GET /api/audit/verify` (administrator-only full-chain integrity verification)

Uploads accept PDF, DOC, DOCX, and UTF-8 TXT files up to 10 MB. The server checks the filename extension and file contents, assigns a random `.blob` storage name, and records the document and its `DOCUMENT_UPLOAD` audit event in one database transaction. View and download requests stream through the API only after querying current ownership and active share state; no permanent links or public storage URLs are created. Every successful stream adds one hash-chain audit event. Sharing, permission updates, and revocation also append audit events in the same transaction as the successful change.

The document owner can share only with another active registered user. VIEW allows in-browser viewing but not download; DOWNLOAD allows both. Recipients cannot share the document or change permissions. A permission change or revocation is applied in PostgreSQL and checked on each subsequent document request; revoked share rows remain in the owner's history. Successful revocations append one `DOCUMENT_ACCESS_REVOKED` audit event. A request already authorized before revocation commits may finish streaming, and bytes already delivered cannot be recalled.

Document deletion is owner-only and requires the current CSRF token. The API marks the document `DELETED`, revokes any active shares, and appends the related audit events in one PostgreSQL transaction. New access is blocked immediately, active listings no longer show it, and its row and share history remain for audit. The private blob is unlinked after commit. If physical cleanup fails, the API reports `DOCUMENT_STORAGE_CLEANUP_FAILED`; the document remains unavailable and the leftover private file requires operator cleanup. Streams already opened before deletion may finish, and an open file can prevent unlinking on some platforms.

Passwords must be 6–128 characters. Login limits are stored in PostgreSQL: five attempts per account/IP pair and 50 attempts per IP in a 15-minute window. When deploying behind a reverse proxy, set `TRUST_PROXY_HOPS` to the actual trusted hop count and prevent direct public access to the API.

Other useful backend commands:

```powershell
npm start
npm test
npm run db:migrate
```

Open **Audit trail** in the frontend to review authorized account and document events. Owners can filter by document and action. Administrators can run a read-only integrity check of the complete chain. The API has no audit edit or delete endpoints.

`npm test` runs Jest tests with Supertest. Unit, validation, password, file-format, and private-storage tests run without PostgreSQL. Authentication, document, sharing, and audit integration tests—including unauthenticated denials that must be audited—use a real database and are skipped unless `TEST_DATABASE_URL` is set. Use a dedicated test database, apply migrations to it, then run:

```powershell
$env:TEST_DATABASE_URL = 'postgresql://trustvault_app:your-local-password@localhost:5432/trustvault_test'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npm run db:migrate
npm test
```

The health endpoint test stubs its PostgreSQL query; use the running API's `GET /api/health` endpoint to check a real database connection.

Frontend checks:

```powershell
npm run build
npm run lint
```

Browser end-to-end checks use two real browser sessions, the real backend, and PostgreSQL. Install Chromium once after installing frontend dependencies:

```powershell
Set-Location 'E:\SNOVASYS_Second Round\TrustVault\frontend'
npx playwright install chromium
```

Run the browser journey only against a dedicated, disposable PostgreSQL test database. Apply migrations before starting the E2E suite; Playwright refuses to start without `TEST_DATABASE_URL` and ensures `DATABASE_URL` points to that same database:

```powershell
$env:TEST_DATABASE_URL = 'postgresql://trustvault_app:replace-with-test-password@localhost:5432/trustvault_e2e'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
Set-Location 'E:\SNOVASYS_Second Round\TrustVault\backend'
npm run db:migrate
Set-Location 'E:\SNOVASYS_Second Round\TrustVault\frontend'
npm run test:e2e
```

The Playwright run launches the local API and Vite server, creates two separate accounts, and exercises registration, login/logout, upload/listing, sharing, view/download permissions, permission updates, revocation, audit visibility, owner-only deletion, and access denial after revocation/deletion. It does not mock authentication or authorization. The suite leaves data in its disposable test database; do not use a production or valuable database.

## Security verification

The Jest/Supertest suite covers the main security gates with real PostgreSQL integration tests: document access isolation, permission enforcement, revocation, owner-only share management, audit visibility and integrity, login/session behavior, CSRF, uploads, and private storage. Unit tests cover password hashing, input validation, storage-key validation, and safe error logging.

Run database-backed security tests only against a dedicated, disposable PostgreSQL test database. Do not point these commands at production or a database containing data you need to keep:

```powershell
Set-Location 'E:\SNOVASYS_Second Round\TrustVault\backend'
$env:TEST_DATABASE_URL = 'postgresql://trustvault_app:replace-with-test-password@localhost:5432/trustvault_test'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npm run db:migrate
npm test
```

The integration suites are conditionally skipped when `TEST_DATABASE_URL` is unset. A passing Jest run in that state verifies only the tests that ran; it does not establish G1–G5. Confirm the test output shows the PostgreSQL suites passed and were not skipped. The audit tampering tests temporarily disable the append-only trigger in the dedicated test database, so use a test role that owns that database.

Run frontend checks separately:

```powershell
Set-Location 'E:\SNOVASYS_Second Round\TrustVault\frontend'
npm run lint
npm run build
```

Current automated coverage is in `backend/test/document.integration.test.js` (G1/G3 and owner-only deletion), `backend/test/sharing.integration.test.js` (G2/G3/G4), and `backend/test/audit.integration.test.js` (G5 and audit-event coverage). `backend/test/auth.integration.test.js` covers login, session invalidation, and login throttling. These are integration tests, not mocked authorization checks.

## Current limitations

- PostgreSQL integration tests require a separately provisioned test database; they do not use mock users or an in-memory database. A passing test run without `TEST_DATABASE_URL` means the integration suites were skipped, not verified.
- Audit events use a SHA-256 hash chain with a serialized append point and database triggers that reject ordinary UPDATE, DELETE, and TRUNCATE operations. This is tamper-evident, not absolute protection: a database owner or administrator able to disable triggers and rewrite both records and chain state can recompute the chain. For stronger detection, run the app with a least-privilege role separate from the migration/table-owner role and periodically store chain-head checkpoints in an independently controlled system.
- Audit verification checks the entire chain from the database's first retained row through the stored chain head. It cannot detect removal of the entire database history if an attacker can also replace the chain state and any external checkpoints are absent.
- Upload checks supported signatures and document structure, but it does not perform antivirus scanning, content disarm/reconstruction, or sandbox inspection. Do not treat file-type checks as malware scanning.
- Per-user storage quotas and upload rate limits are not configured. Add these and monitor private-storage capacity before production use.
- Deletion is a soft delete in PostgreSQL followed by physical blob cleanup. If the post-commit filesystem unlink fails, the document is already unavailable but its blob remains in private storage and needs operator cleanup. No background cleanup/retry worker currently exists.
- `backend/storage/` is private by application routing and is ignored by Git. Production must also restrict operating-system and backup access to this directory.
- Authentication events are appended to the existing hash chain in PostgreSQL. External checkpoints and database privilege hardening are still needed to detect a privileged database administrator rewriting the entire chain.
- Production deployment, TLS, backups, secret management, and security testing still need to be configured and verified.

## Manually test a private upload

1. Start PostgreSQL, configure `backend/.env`, and run `npm run db:migrate` from `backend/`.
2. Start the API (`npm run dev` in `backend/`) and frontend (`npm run dev` in `frontend/`).
3. Register or sign in, open **My Documents**, choose a PDF, DOC, DOCX, or TXT file under 10 MB, and select **Upload privately**.
4. Confirm the document appears with **Owner access**. Use **View** or **Download** to request it through the authenticated API.
5. Register a second account. From **My Documents**, select **Share**, enter the second account's email, choose VIEW or DOWNLOAD, and submit. Sign in as the recipient and open **Shared with me**. VIEW recipients can open but not download; DOWNLOAD recipients can do both.
6. As the owner, return to **My Documents → Share** to change the permission or revoke access. After revocation, the recipient's next request to the view or download API is denied; already downloaded or viewed copies cannot be recalled.
7. Open **Audit trail** to inspect authorized events. An administrator can select **Verify audit chain**; a valid result means the stored records and chain state are consistent at verification time, not that a privileged administrator could not rewrite the entire database.
