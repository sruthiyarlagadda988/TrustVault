# TrustVault architecture

This document records the current application boundaries and implemented authentication, private document access, and document sharing scope.

## Components and trust boundaries

- **React frontend:** provides account forms, a recent-activity dashboard, owner sharing controls, My Documents, Shared With Me, and Audit Trail pages. It uses API data for user experience but is not an authorization boundary.
- **Express API:** validates request input, verifies credentials, enforces session, CSRF, and per-request document permissions, streams private files, and records security audit events.
- **PostgreSQL:** stores users, document metadata, current sharing grants, server-side sessions, audit events, and login-rate-limit counters. Schema changes are versioned under `backend/migrations/`.
- **Private file storage:** uploaded bytes are stored under `backend/storage/`, outside the frontend/public directory. Express does not mount this directory as static content.

## Authentication

Registration validates full name, normalized email, password, and confirmation on the server. Passwords are hashed with Argon2id before insertion. Email uniqueness is enforced by PostgreSQL, and public API responses contain only the user's public profile fields.

Login verifies the stored password hash. Unknown emails receive a dummy Argon2id hash operation to reduce response-time differences. Incorrect and unknown credentials return the same response. Successful login regenerates the session ID and returns a new CSRF token.

Express sessions use the PostgreSQL `sessions` table through `connect-pg-simple`; the application does not use Express's in-memory session store. Cookies are HttpOnly, SameSite=Lax, Secure in production, and expire after eight hours. Logout deletes the server-side session and appends its audit event in one PostgreSQL transaction.

Cookie-authenticated state-changing endpoints require a session-bound CSRF token from `GET /api/auth/csrf`, sent in the `X-CSRF-Token` header. The frontend stores this token only in application memory and never receives the session secret.

Login attempts are limited in PostgreSQL to five attempts per account/IP pair and 50 attempts per IP in a 15-minute window. Keys are HMAC fingerprints derived with the server session secret; raw email addresses and IPs are not stored in the limiter table. `TRUST_PROXY_HOPS` must match the trusted deployment topology for client IP tracking and Secure-cookie detection.

## Authentication endpoints

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/auth/csrf`

`GET /api/auth/me` checks the current session and active account in PostgreSQL. Frontend route protection is only a usability layer; protected API operations must enforce authorization themselves.

## Sharing and authorization

- `POST /api/documents/:documentId/share` accepts a normalized registered-user email and a `VIEW` or `DOWNLOAD` permission. It derives the owner from the authenticated session and rejects self-sharing, unknown recipients, and duplicate active grants.
- `GET /api/documents/:documentId/shares` exposes sharing history only to the document owner. `GET /api/documents/shared-with-me` returns only active shares for the authenticated recipient.
- `PATCH /api/shares/:shareId/permission` updates an active grant only for its document owner. `DELETE /api/shares/:shareId` revokes access by setting revocation metadata; it never deletes the grant history. A repeated or non-owner revoke is rejected and does not append another success event.
- Create, permission-update, and revoke operations use database transactions. Revocation locks the active share row with `FOR UPDATE`, then changes its status and appends exactly one `DOCUMENT_ACCESS_REVOKED` audit event containing the share ID. A successful state change and its audit event commit together; failed operations roll back both.
- `getAuthorizedDocument` remains the single view/download authorization service. The route first verifies an active authenticated user; the service then queries current document ownership and active grant state in PostgreSQL for every request. VIEW permits view only; DOWNLOAD permits view and download. Recipients cannot share or modify grants because all management operations verify ownership.

## Database relationships

- A user may own many documents; each document has one owner.
- A document may have multiple share grants; each grant targets one registered user and one document and contains a permission (`VIEW` or `DOWNLOAD`).
- Each share records its document owner as well as recipient; a composite foreign key ensures the stored owner matches the document owner. Revoked grants remain as history.
- A user may have many server-side sessions.
- Login-rate-limit counters are keyed by scoped HMAC fingerprints and expire through periodic cleanup.
- Audit events retain actor and target identifiers without cascading away when related users or documents are removed.
- The audit chain state row serializes event appends.

## Audit trail

The existing `audit_events` table is extended in migration `005_audit_trail_enhancements.sql`; the application does not create a second audit table. It records registration outcomes, successful and failed or rate-limited logins, logout, upload, view, download, share creation, permission changes, revocation, unauthorized document access, and unauthorized share-management attempts. Records include an actor when known, action, applicable document/share identifiers, timestamp, client IP, and tightly allow-listed metadata. Passwords, session secrets, tokens, request bodies, and document contents are rejected by the audit writer.

The audit service is the only application writer. It serializes appends by locking the single `audit_chain_state` row, then writes the event and updates the chain head in one database transaction. State-changing operations append their event in the same transaction as the change; streamed document access first checks authorization, opens the private file, and commits its audit event before sending bytes. If a security-critical audit write fails, the operation fails rather than silently proceeding.

The dashboard requests the newest page of events visible to the signed-in user through the same scoped `GET /api/audit` endpoint as the Audit Trail page. It does not have a separate, broader activity API or bypass audit visibility rules.

Each event is hashed with SHA-256 over a canonical representation of its sequence, ID, timestamp, actor, action, target, document/share IDs, IP, metadata, previous hash, and hash version. The first new-format event links to the hash of the previous event, including older version-1 records. `GET /api/audit` returns validated, paginated records in chronological order, scoped to administrators, document owners, or a user's own account activity. It omits IP addresses and hashes and exposes only selected safe metadata. The frontend Audit Trail page provides filters and pagination without mutation controls. `GET /api/audit/verify` is administrator-only and reads a repeatable-read, read-only snapshot.

Verification recalculates each event hash and checks every previous-hash link in sequence order, then compares the last event to `audit_chain_state`. It detects altered records, missing middle links, reordered sequences, and tail deletion while the independent chain state remains intact. A database trigger rejects row UPDATE/DELETE and TRUNCATE, and PUBLIC is denied those table privileges. Production should also use a least-privilege runtime database role distinct from the migration/table-owner role.

These controls provide tamper evidence, not absolute tamper resistance. A sufficiently privileged database administrator could disable triggers and rewrite all events and the chain state consistently. Independently controlled, periodic chain-head checkpoints are needed to detect that class of rewrite. Verification describes the database's current state and cannot prove that a privileged attacker did not replace the entire history without an external checkpoint.

## Document handling

`POST /api/documents/upload` requires an active authenticated session and the session-bound CSRF token. Multer streams one file at a time to the private storage directory with a random UUID `.blob` filename; the user's filename is kept only as sanitized metadata. The server caps uploads at 10 MB and accepts PDF, DOC, DOCX, and UTF-8 TXT only after checking the filename extension and actual content. The declared browser MIME type is not trusted.

The document row and its `DOCUMENT_UPLOAD` hash-chain audit event are written in one PostgreSQL transaction. If validation or the database transaction fails after a file is stored, the uploaded file is removed. `GET /api/documents/my-documents` scopes its query to the owner ID from the authenticated session.

`GET /api/documents/:documentId/view` and `/download` call `getAuthorizedDocument` for every request. It queries the document and current, non-revoked share grant in PostgreSQL; no authorization decision is cached. Owners may view and download. An active VIEW grant permits viewing only; DOWNLOAD permits both. Requests without an owner or active grant receive not-found, while a VIEW-only download attempt receives 403. Old document IDs and application routes do not bypass this check.

After authorization, the API validates the internal UUID storage key, rejects path traversal and symlink targets, opens the file from private storage, and checks its size against database metadata. It then appends one `DOCUMENT_VIEW` or `DOCUMENT_DOWNLOAD` hash-chain event before streaming the bytes. View responses use inline disposition; downloads use attachment disposition. Both set no-store caching, nosniff, sandbox, and no-frame headers. The API does not reveal the storage path or produce public/signed URLs.

Revocation and authorization are ordered by PostgreSQL's committed state. A request that checks the grant after a revocation commits sees the inactive row and is denied; repeated requests through an old document ID or route are also denied. A request whose authorization query began before the revoke committed can already be in progress and may finish streaming. The server does not promise to interrupt a stream already in progress, and content already received or saved cannot be recalled.

The migration `004_document_sharing.sql` extends the existing grants table with owner identity and update timestamps, backfills existing grants, and adds matching-owner, no-self-share, history, and lookup constraints/indexes. The original partial unique index continues to prevent duplicate active grants while allowing a new grant after revocation.

Content signature checks are not a malware scanner: production should add antivirus/sandbox scanning and define quarantine handling before accepting untrusted files at scale. Production should also add per-user storage quotas and upload rate limits.

## Testing and deployment notes

Jest/Supertest authentication, document, and sharing integration tests use a dedicated real PostgreSQL database configured by `TEST_DATABASE_URL`; they are skipped when that variable is absent. They do not use mock users or an in-memory database. Unit, validation, and unauthenticated-route checks can run without PostgreSQL. Sharing tests exercise owner-only revocation, VIEW/DOWNLOAD enforcement, duplicate and concurrent revocation handling, audit events, and retained history.

Production deployment still needs TLS, a narrowly configured trusted proxy, secret management, backups, a least-privilege runtime database role, and external audit-chain checkpoints.
