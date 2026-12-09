# TrustVault security threats and protections

This list captures the main risks and controls for the application. Authentication, private uploads, authenticated view/download streaming, sharing, permission updates, revocation, and a hash-chained audit trail are implemented. Controls must still be verified against a dedicated PostgreSQL database; the presence of code or tests that were skipped is not proof that a security gate passes.

| Threat | Implemented protection and remaining limitation |
| --- | --- |
| Unauthorized access by guessing or changing a document ID (IDOR) | View/download check the authenticated user's owner or current active share in PostgreSQL for each request. Integration tests use separate accounts; run them with `TEST_DATABASE_URL` to verify. |
| A revoked user reuses a saved link | Document IDs are identifiers, not credentials; each new request reads active permission state. An already authorized/in-progress stream may finish, and received bytes cannot be recalled. |
| A VIEW-only user calls a download endpoint | The backend denies downloads unless the current share permission is DOWNLOAD. Frontend hiding is only a usability measure. |
| Password disclosure or credential stuffing | Argon2id hashing, generic login errors, and database-backed rate limits. Safe error logging omits exception messages and stacks; passwords are not stored in audit metadata. |
| Session theft or fixation | PostgreSQL-backed sessions, session ID regeneration on login, HttpOnly/SameSite cookies, Secure cookies in production, CSRF protection, and server-side invalidation at logout. |
| Cross-site request forgery | State-changing cookie-authenticated routes require a session-bound CSRF token. |
| Cross-site scripting | React escapes rendered values; streamed documents use restrictive response headers. |
| Malicious or oversized uploads | The server enforces a 10 MB limit, filename sanitization, extension/signature/structure checks, and safe stream headers. Antivirus scanning, quarantine, quotas, and upload rate limits remain future work. |
| Path traversal or public file exposure | Random storage keys under private storage, no static route, validated storage keys, symlink checks, and no storage paths in API responses. OS-level storage permissions still require deployment verification. |
| Audit record changes or deletion | Database triggers reject UPDATE/DELETE/TRUNCATE and the verifier checks a SHA-256 chain. A database owner can rewrite the entire chain; external checkpoints and a separate least-privilege runtime role remain necessary. |
| Admin misuse | Audit verification is administrator-only. A comprehensive admin-access and mutation policy still requires deployment-level review. |
| Database or storage failure | Security-critical audit failures fail closed. Backup/restore and operational recovery still require manual testing. |
| Unauthorized document deletion | The API requires authentication, a valid CSRF token, and current ownership. Deletion soft-deletes the document and revokes active shares in one database transaction, appends the related audit events, and removes the private blob after commit. If blob cleanup fails, the document remains unavailable and the leftover private file requires operator cleanup. |
| Stolen or over-shared audit data | Audit records are scoped to owners, admins, or the actor's own account events; responses omit IPs, hashes, and sensitive metadata. |

## Verification priorities

- **G1 — Unauthorized access:** automated integration tests try another user's document IDs and unauthenticated access; verify no metadata or bytes leak.
- **G2 — Immediate revocation:** automated integration tests establish access, revoke it, and retry with the same document ID; already-started streams remain a limitation.
- **G3 — VIEW versus DOWNLOAD:** automated integration tests verify VIEW cannot download and DOWNLOAD can use both endpoints.
- **G4 — Owner-only actions:** integration tests cover share creation, permission updates, revocation, and document deletion; non-owners are denied.
- **G5 — Audit integrity:** integration tests cover event recording, access scope, concurrent writes, and modified/deleted/reordered chain records. They require a disposable real PostgreSQL database.

Revocation cannot recover bytes already delivered to a recipient or erase copies they have made. Tests should verify that subsequent requests are denied, not claim that previously received data can be recalled.
