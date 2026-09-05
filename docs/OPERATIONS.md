# Operations runbook

## Before a release

- Review the current commit and build version.
- Run `npm ci --ignore-scripts` and `npm run check`.
- Validate environment configuration through `/api/readiness` with a recruiter or admin session.
- Confirm database migration checksums, backup/restore point, and rollback owner.
- Confirm provider scopes, rate limits, terms, and incident contacts.
- Verify demo-only labels remain visible for any fallback, payment, scheduling, or legal-document state.

## During a release

- Deploy the immutable artifact with secret references resolved by the deployment secret manager.
- Check public liveness first, then protected detailed readiness.
- Run the smoke checklist in `docs/DEPLOYMENT.md` with synthetic records.
- Enable feature flags only after the adapter and monitoring checks are green.

## Incident response

1. Identify the release version and time window from safe structured logs.
2. Check `/api/health`, then protected `/api/readiness`.
3. If a provider is failing, keep the explicit demo fallback or disable the feature. Do not silently relabel results.
4. If auth, database, payment, or legal-document safety is uncertain, disable the affected capability and escalate to the owner/counsel.
5. Roll back the application artifact if needed. Treat schema rollback as a separate reviewed operation.

Operational diagnostics must never include secrets, credentials, private URLs, candidate data, resume text, employer notes, or document contents.

## Activity and notification hub

The dashboard Activity and notifications hub is a user-facing explanation layer, not a replacement for durable operational monitoring. It shows recent and in-progress application events for the active role, with a status, safe message, and next action. Demo activity is process-scoped in memory and explicitly labeled; a configured database returns the fail-closed persistence boundary instead of showing seeded or in-memory data as live.

Events are emitted for resume analysis and matching, provider/resource searches, consent and submission transitions, payment and document workflows, employer review, validation failures, and readiness checks. User copy is intentionally non-technical. Technical codes and structured server diagnostics are separate, redacted, and bounded. Do not add raw provider responses, credentials, stack traces, resume text, private candidate details, or document contents to an event.

Before production use, implement an append-only durable event store and retention/deletion policy, add alert routing for failed and blocked events, establish correlation/trace IDs, define delivery and retry semantics, and verify tenant/privacy controls for aggregate admin oversight. Monitor event-store write failures separately from workflow failures so a notification outage cannot be mistaken for a successful operation.
