# Phase 16 production-shaped authentication and organization accounts

Phase 16 is the identity and tenancy foundation for a future production auth provider. It intentionally keeps the local demo useful and honest while giving future provider and database adapters stable typed seams.

## Transition fix

The end-user reproduction was: create a demo account from the shell, then observe the shell remain on `Switching to your candidate workspace` even though a fresh navigation resolved the new `candidate:<id>` persona.

- Trigger: onboarding calls `setDemoPersona` and `router.refresh()` after creating a new account.
- Masking condition: the server role remains unchanged for candidate-to-candidate onboarding, so the previous role-change effect never runs.
- Visible symptom: the client `switchingTo` state remains set until a full navigation, hiding the ready workspace.

The shell now wraps refresh in a React transition and clears the switching state when that refresh completes. The regression test covers the same-role candidate onboarding path and verifies that no manual navigation is needed.

The immediate sprint hardening extends that regression to same-role candidate, employer, and recruiter account creation. The initiating trigger remains account creation setting a new demo persona and refreshing the App Router payload. The masking condition is same-role onboarding where the server role does not change, so route-level role changes cannot clear the transition for the client. The visible symptom was the stale workspace-switching panel hiding a ready workspace until a manual navigation. The touched onboarding dialog also resets role-specific form values when the account type changes and reports accessible loading and retryable failure copy when the demo server cannot be reached.

## Domain records

`src/types/domain.ts` defines the following records:

- `AuthUser` is the provider-neutral identity with normalized email, verification status, and a credential mode. No password or raw token field exists.
- `AuthAccount` links a user to an individual candidate account or an organization account.
- `AuthSessionRecord` is the durable-session seam for provider-backed sessions and organization role selection.
- `Organization` supports `employer` and `recruiter` types. `OrganizationMembership` supports `owner`, `admin`, and `member` roles.
- `OrganizationInvitation` is an expiring, status-tracked invitation with simulated, provider, or not-configured delivery. It stores no invitation secret.
- `VerificationRequest` is an expiring request record. In demo mode it reports simulated delivery; without a provider it reports not-configured.
- `AuthEvent` is a safe, aggregate-capable record for sign-up, organization, invitation, session, and verification events.

The in-memory demo repository seeds identity records for its fixed personas. Created candidate accounts link to the candidate profile; created employer and recruiter accounts link to an organization owner membership. The existing `DemoAccount` remains only the browser persona-switcher projection.

## API boundaries

- `POST /api/onboarding` and `POST /api/accounts` create the role-specific candidate, employer, or recruiter path.
- `POST /api/organizations` requires an employer or recruiter session and creates an owner organization of the matching type.
- `GET|POST|PATCH /api/employer-job-postings` requires employer organization membership and persists paired organization-owned job posting and job-order records. It supports draft, active, paused, and archived status controls without publishing to an external job board.
- `POST /api/invitations` requires an owner or admin membership and validates organization, email, role, duplicate pending invitations, active membership conflicts, and cross-organization access. Failed identity, invitation, and membership attempts write safe auth events without retaining submitted email addresses or other raw invalid input.
- `GET|POST /api/session` reports demo session state or recovers a valid demo persona. Production recovery returns a clear provider/database readiness response.
- `GET|POST /api/verification` reports verification readiness and creates a simulated request in demo mode. It never sends email without a configured provider.

All routes use the existing server-side role checks. Organization context is additive: employer hiring-need management is scoped to the employer organization, employer candidate review still requires the employer's own job order and authorized candidate submission, recruiter CRM access is scoped to agency organization ownership where present, and candidates remain self-owned.

## Live-mode readiness

The current runtime supports a useful open-source/local demo path and a partial PostgreSQL persistence slice. When `DATABASE_URL` is valid and `psql` is available in the runtime, the repository factory selects `postgres-live-partial` for provider-neutral account records, organizations, memberships, invitations, verification requests, auth events, candidate profiles, résumé records, résumé versions, résumé skill evidence, organization-owned employer hiring needs, and the first recruiter CRM workflow records: applications, submissions, interviews, placements, follow-up tasks, and employer reviews. Generic activity events are not yet part of the live slice, so employer hiring-need, recruiter CRM, and employer review writes persist their primary records and intentionally skip that optional activity write in live mode. The recruiter CRM read includes finance records only when those live repositories are available; an unsupported live finance repository returns the standard explicit unavailable response instead of silently returning incomplete data. If the adapter cannot operate, configured database mode returns an explicit unavailable response and never falls back to demo records.

Production deployment still requires all of the following before enabling live sign-in:

1. A reviewed auth provider adapter that validates secure sessions, rotates session material, and returns the existing `AuthSession` contract.
2. A transactional migration application process and live evidence that the checked-in migrations have been applied.
3. A verified email provider for verification and invitation delivery, with allowlisted templates and retry/audit behavior.
4. Provider-backed organization membership checks at every protected route, plus retention and access-review policy for auth events.
5. Repository coverage for application packet, activity, payment, document, workforce-resource, event, training, and remaining finance tables before those surfaces can use live data.

Until those are implemented, production auth mode remains provider-required. Environment values belong in Automic Vault or the deployment secret manager, injected at runtime. No secrets, credentials, connection strings, raw tokens, or private user data belong in this repository.

Configured database mode must still fail closed for any unavailable table or runtime dependency. Auth users, accounts, sessions, organizations, memberships, invitations, verification requests, auth events, candidate profiles, résumé records, employer hiring needs, and the implemented recruiter CRM records cannot read from or write to the demo store when a database URL is present. The current tests assert this boundary and cover the live repository slice with a deterministic in-memory PostgreSQL store.
