# Production deployment guide

This guide describes the boundary between the current demo-capable application and a production launch. The application must never be promoted by checking whether an environment variable is present alone. Readiness is the combination of configuration, an implemented adapter, and evidence from the deployment environment.

## Runtime configuration

Inject configuration at runtime from Automic Vault or the hosting provider's secret manager. Do not commit `.env` files, paste secrets into tickets, or print the environment during a deploy. [`.env.example`](../.env.example) contains only safe local defaults and variable names.

| Variable | Required | Purpose and current behavior |
| --- | --- | --- |
| `TELOS_RUNTIME_MODE` | Local optional; production required | `demo` is the safe local default. Set `production` only after the production gates below are satisfied. `APP_ENV=production`/`prod` and `NODE_ENV=production` are also production markers when no valid explicit mode selects demo. |
| `APP_BASE_URL` | Production required | HTTPS canonical application URL. Credentials, query parameters, and fragments are rejected. |
| `DATABASE_URL` | Production required | PostgreSQL connection string. It is redacted in diagnostics. A partial live adapter exists for accounts, organizations, candidate profiles, résumé records, résumé versions, résumé skill evidence, CRM workflows, consent-linked documents, payment workflows, and application packets when the runtime also has `psql` available. |
| `TELOS_TEST_DATABASE_URL` | Optional | Isolated PostgreSQL URL for migration validation. It is never used as application persistence. |
| `AUTH_PROVIDER` | Production required | Reviewed provider name. Built-in password sessions are described in `docs/AUTHORIZATION.md`; the persona header works only when `TELOS_ALLOW_DEMO_PERSONAS=1` outside production. |
| `SESSION_SECRET` or `AUTH_SESSION_SECRET` | Production required | Only for an external identity provider. Built-in password sessions use random tokens stored as digests and need no secret. Supply it from secret storage if used. |
| `BLS_API_KEY`, `BLS_API_URL`, `BLS_SERIES_ID`, `BLS_SERIES_OCCUPATION`, `BLS_SERIES_LOCATION` | Optional | BLS is live-capable only when its bounded endpoint and series mapping are complete. |
| `ONET_API_KEY`, `ONET_API_URL` | Optional | O*NET live-capable configuration. |
| `CAREERONESTOP_API_KEY`, `CAREERONESTOP_USER_ID`, `CAREERONESTOP_API_URL` | Optional | CareerOneStop live-capable configuration. |
| `MAPS_PROVIDER`, `MAPS_API_KEY`, `MAPS_API_URL` | Optional | Maps is live-capable only with a provider and endpoint. A public endpoint may omit the key. |
| `PROVIDER_TIMEOUT_MS` | Optional | Provider timeout from 100 to 30,000 ms; default is 5,000. Invalid values use the safe default and appear as a warning. |
| `PAYMENTS_PROVIDER`, `STRIPE_SECRET_KEY` | Future path | Configuration does not create a charge. Stripe client, reconciliation, and production payment controls are not implemented. |
| `SCHEDULING_PROVIDER`, `SCHEDULING_API_URL`, `SCHEDULING_API_KEY` | Future path | Configuration does not schedule an interview. The live scheduling client is not implemented. |
| `TELOS_ENABLE_LIVE_PROVIDERS` | Optional | Defaults to enabled; `false` prevents live provider construction and invocation, preserves demo fallback, and reports a disabled-by-feature-flag state. Missing credentials still select safe demo fallback. |
| `TELOS_ENABLE_PAYMENTS`, `TELOS_ENABLE_SCHEDULING`, `TELOS_ENABLE_DOCUMENTS` | Optional | Explicit feature flags reported by readiness. Payment and scheduling flags must remain off until their adapters are approved. |
| `TELOS_ENABLE_APPLICATION_PIPELINE` | Optional | Defaults to enabled in demo mode; `false` disables the assisted application API and Apply Hub. Configured database mode still fails closed for unsupported activity persistence, while packet and audit persistence is available when the required schema is ready. |

The status APIs report states such as `demo`, `configured`, `live-capable`, `missing-credentials`, `disabled`, `invalid`, and `unimplemented`. `live-capable` means the typed client can be selected after complete configuration and an enabled live-provider flag; it is not a guarantee that the remote service is available. Every response containing provider or discovery data carries its actual `dataMode` and fallback metadata.

## Status and health endpoints

- `GET /api/health` is public liveness. It returns only service name, safe build version, runtime mode, and a timestamp. It does not test providers or reveal configuration.
- `GET /api/readiness` is recruiter/admin-only and returns aggregate readiness for configuration, database/migrations, providers, auth, payments, scheduling, documents, and feature flags.
- `GET /api/health?detail=true` is the equivalent protected detailed view.
- `GET /api/database/status` and `GET /api/integrations/status` remain protected operational views. Database URLs, keys, tokens, and private query values are redacted or omitted.

Use `curl -fsS "$APP_BASE_URL/api/health"` as a load-balancer liveness probe. Use the detailed endpoint only from an authenticated operations check. A `demo` or `not-ready` result is an explicit release stop, not a reason to substitute seeded records.

## Database and migrations

1. Provision PostgreSQL 15+ with PostGIS 3+ and a least-privilege application role.
2. Validate the migration set and checksums in an isolated environment using `TELOS_TEST_DATABASE_URL` before any production change window.
3. Capture the migration plan and review pending migrations. The current application reports a no-network dry-run only; it does not apply migrations automatically or claim live migration evidence.
4. Apply migrations transactionally with an approved deployment process before enabling `DATABASE_URL` for application traffic.
5. The checked-in repository adapter covers identity, organization, candidate profile, résumé, résumé version, résumé skill-evidence, CRM workflows, consent-linked documents, payment workflows, and application packets. Workforce, event, training, and activity tables remain fail-closed until their repositories are implemented.
6. Take a provider-supported backup and record its restore point before applying migrations.
7. After deployment, verify the detailed readiness response reports the expected live adapter state and migration evidence. Missing migration evidence is a release stop even when the partial adapter can be selected.

Never use a production URL in CI or a shared developer shell. Never log the URL, connection string, SQL credentials, or candidate records.

## Provider setup

Provider credentials belong in Automic Vault or the deployment secret manager. Start with the minimum scopes and approved endpoints. Confirm terms, attribution, rate limits, retention, and incident contacts for each provider. Test the typed provider boundary with mocked responses in CI and a controlled smoke test in the deployment environment.

If a provider is missing, malformed, unavailable, times out, or returns an invalid payload, the application must either return a clearly labeled demo/fallback result or a safe error. It must not present fallback data as live.

## Authentication, payments, scheduling, and documents

- Review the built-in password sessions (or replace them with a reviewed identity provider), add email delivery, password reset and admin code enrollment, and run live requests as the restricted `telos_app` role with a request context so row-level security is enforced.
- Keep Stripe flags and credentials disabled. A future Stripe integration must add idempotency, webhook signature verification, reconciliation, refund/dispute handling, PCI scope review, and exact-plan tests before enabling charges.
- Keep scheduling disabled. A future adapter must protect calendar scopes, time zones, cancellation behavior, provider outages, and candidate/employer consent before creating events.
- All legal document templates are placeholders. Counsel must approve representation, employer placement, invoice, consent, signing, retention, and jurisdiction language. The current document workflow never claims legal advice, enforceability, or attorney approval from a demo review action.

## Monitoring and rollback

Monitor health probe success, readiness state changes, HTTP 5xx rates, latency, provider fallback counts, migration failures, authentication failures, payment webhook failures, and authorization denials. Structured operational logs must contain event names, safe codes, timestamps, and correlation IDs where available - never tokens, URLs with credentials, resume text, emails, notes, or legal document contents.

For rollback, stop the rollout, preserve the failing release identifier and safe logs, disable newly enabled feature flags, and restore the prior immutable application artifact. Do not roll back database migrations blindly. Follow the database vendor's backup/restore procedure and obtain an owner decision for any destructive schema reversal.

## Release smoke test

Run this checklist in a production-like environment with synthetic records only:

1. `GET /api/health` returns `200`, a safe version, and no secret-like values.
2. Unauthenticated access to `/api/readiness` is denied; recruiter/admin access returns aggregate-only readiness.
3. Candidate, recruiter, employer, and admin role checks still enforce their existing privacy boundaries.
4. Configured database mode reports `postgres-live-partial` only when the adapter can operate; unavailable or unimplemented tables fail closed and never fall back to demo data. Supported packet, document, and payment workflow records are durable when their schema is ready.
5. Provider success, timeout, malformed response, missing credential, and configured-but-unimplemented paths report honest live/demo states.
6. Payment actions remain non-charging workflow operations until a processor is approved; demo payment recording is demo-only. Document actions remain attorney-review workflow records and never claim signing or counsel approval.
7. Build, lint, typecheck, tests, and the production build pass with no live credentials.
8. Confirm monitoring alerts, rollback owner, backup point, release identifier, and incident contact before traffic is enabled.

The release is not production-ready while the detailed readiness response reports `not-ready`, `missing-credentials`, or `unimplemented` for a required production capability.
