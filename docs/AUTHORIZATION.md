# Authentication and authorization

Telos signs people in with an email and password, keeps a server-side session, checks every API route against a role policy, and records every allow or deny in a tamper-evident audit log. Everything runs locally and simulated: no email is sent and nothing is deployed.

## Sign-in and sessions

- Passwords need at least 12 characters and are stored only as salted `scrypt` hashes (`src/lib/credentials.ts`). An unknown email costs the same work as a wrong password, and both return the same message.
- After 5 wrong passwords an account is locked for 15 minutes (HTTP 423).
- A session is a random 32-byte token in an HttpOnly, SameSite=Lax cookie (`telos_session`, Secure on https). The server stores only the token's SHA-256 digest. Sessions last 8 hours, end on sign-out, and the user's role and organization membership are re-read on every request.
- Cookie-authenticated writes must come from the same host (`Origin` check), which blocks cross-site form posts.
- Service accounts use a bearer API key (`telos_svc_...`, stored as a SHA-256 digest). They cannot sign in with a password and are limited to health and status routes.
- The old persona header and cookie are honored only when `TELOS_ALLOW_DEMO_PERSONAS=1` and the runtime is not production. The test setup turns it on for legacy unit tests; no deployed path does.

## Roles

| Role | Can see or do | Cannot |
| --- | --- | --- |
| Candidate | Own profile, resume, matches, applications, consent | Other candidates, CRM, finance, audit |
| Recruiter owner | Agency CRM, applications, finance documents, invite teammates | Other agencies, employer-only data |
| Recruiter member | Agency CRM and applications | Finance writes, inviting teammates |
| Employer owner | Own postings, consented submissions, invite teammates | Resume text, email, other employers |
| Employer member | Consented submissions, postings read only | Creating postings, inviting teammates |
| Platform admin | Aggregate health and readiness | Any candidate, recruiter or employer record, the audit log |
| Auditor | Access audit log, read only | Business records, changes of any kind |
| Service | Health and status through an API key | Everything else; no browser sign-in |

The registry in `src/lib/route-policy.ts` names the allowed roles (and, for some writes, organization roles) for every route. `guarded()` in `src/lib/route-guard.ts` wraps every handler, and a test fails if a route has no policy or answers an anonymous request with anything but 401 (except the explicit public routes: health, sign-in, sign-up).

## Access audit log

Every allow and deny writes an `AccessAuditRecord` with the actor, role, route, permission, reason and time. Records are hash-chained (each includes the hash of the one before), so editing or deleting one breaks `verifyAccessAudit`. Passwords, tokens and request bodies are never recorded. `GET /api/audit` and the auditor workspace are the only readers.

## Row-level security

`db/migrations/006_credentials_audit_row_security.sql` enables PostgreSQL row-level security on tenant, identity, finance and reference tables. Policies read `telos.role`, `telos.user_id`, `telos.org_id`, `telos.org_role`, `telos.candidate_id`, `telos.employer_id` and `telos.recruiter_id`, set per transaction. The application connects as the non-owner role `telos_app`; the `access_audit` table is append-only (trigger plus revoked update and delete). `src/lib/rls.pglite.test.ts` applies migrations 001 to 006 in PGlite (free WebAssembly Postgres) and checks each role's reads and writes. `PsqlPostgresStore` can be given a context (`rowSecurityOptions`) that sets the role and settings on each connection; the request path still relies on the route guard and per-row checks until that context is passed from the session.

## Data rules that still apply

- Candidate profile and resume routes are self-owned. Admins do not read them.
- Employers see only submitted applications with granted consent and an `authorizedSubmission` record, in a reduced projection without resume text, notes or email.
- Unknown candidate, job and application IDs return 404. Configured database mode stays fail-closed and never shows demo data as live data.

## Not built yet

Email delivery and invitation acceptance (members are seeded), password reset, multi-factor sign-in, and passing the request context into every Postgres statement. Before launch, have counsel review the candidate and employer data minimization policy.
