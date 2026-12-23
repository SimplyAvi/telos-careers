# Telos Careers

Telos Careers is a career-navigation, resume-intelligence, local workforce-resource, networking, recruiting CRM, and placement-tracking platform.

## What this starter includes

- Candidate profile demo.
- Candidate/resume intake flow at the dashboard with validation, demo repository persistence, and explicit demo-mode labeling.
- Resume-to-job matching logic.
- Explainable job-fit scoring.
- Transparent rules-based resume analysis for skills, gaps, and rewrite guidance.
- Local workforce resources and event RSVP/follow-up workflow logic.
- Recruiting CRM pipeline, consent, placement, invoice, and payment-status models.
- Typed provider registry with safe demo fallbacks, readiness diagnostics, timeout normalization, and provenance metadata.
- Integration catalog with license cautions.
- API routes for matches, candidate intake and resumes, resume analysis, resources/events, CRM pipeline, employer hiring needs and review, market intelligence, integration status, and database status.
- Phase 7 recruiter operations and employer review dashboards with real demo actions for candidate review, shortlist, consent evidence, employer submission, interview scheduling, stage progression, follow-up tasks, and narrow employer decisions.
- Phase 10 payment and document workflow foundations with exact-cent demo payment recording, provider readiness diagnostics, consent-backed visibility, and attorney-review placeholders.
- Phase 8 workforce resource search with ZIP/location, radius, category, resource type, keyword, and provider filters; distinct training-program results; and an accessible map-like results view.
- Database configuration, migration discovery/checksum validation, safe dry-run status diagnostics, and an explicit Postgres repository seam.
- Behavior tests for matching, resume analysis, workflows, and integration fallbacks.
- Production readiness, safe public health, protected detailed readiness, environment validation, CI gates, and deployment runbooks are documented in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) and [`docs/OPERATIONS.md`](docs/OPERATIONS.md).
- Activity and notification hub for safe user-visible operation events, in-progress states, provider fallbacks, validation errors, and actionable next steps.

### Demo account onboarding

New visitors choose `Create one` on the sign-in page to create an account with their own password (12 characters or more). Candidate, employer, and recruiter account creation is intentionally separate from resume work:

- Candidates provide name, email, location or ZIP, target roles, and work preferences. After the account is created, the candidate workspace guides them to add and review resume text, inspect matches, build application packets, and review activity.
- Employers provide company name, contact name, work email, hiring location, and a hiring need or job title. Their workspace starts with a job-intake brief and consent-backed candidate review. Employer views do not expose unrelated candidate or recruiter data.
- Recruiters provide an agency or recruiter name, work email, recruiting focus, target geography, and connection needs. Their command center is scoped to recruiter workflows such as shortlist, consent, packets, interviews, and follow-up.
- People sign in with an email and password. Seeded local accounts (candidate, recruiter owner and member, employer owner and member, admin, auditor) share the passphrase shown on the sign-in page in non-production runs. Admin and auditor are not self-service account types.

`POST /api/onboarding` creates role-scoped records through the demo repository seam or the partial live PostgreSQL adapter selected by `DATABASE_URL`, and `GET /api/onboarding` returns only the signed-in caller's own account summary. The new account is signed in at once through an HttpOnly session cookie. Email validation is shared between UI and API. Successful and failed onboarding emits allowlisted activity notifications. Demo accounts survive refresh while the process is running; after a process reset the sign-in page asks the person to sign in again. Configured database mode returns an explicit unavailable response when the live adapter cannot operate and never presents demo records as live persistence.

For the follow-up demo video, exercise the three creation paths in order: create a candidate and show account creation before resume upload, create an employer and show the hiring-need workspace plus consent-backed review boundary, then create a recruiter and show the scoped command center. Use the account menu to sign out and sign in as a seeded account. Do not present demo data as real submissions or durable storage. See [`docs/PHASE_15.md`](docs/PHASE_15.md) for the walkthrough and boundary notes.

### Candidate and resume intake

In demo mode, a candidate can use the dashboard intake flow or its API boundary to:

1. Submit name, email, location or ZIP, target roles, skills, work preferences, and optional notes.
2. Paste text from a resume for rules-based analysis against the demo IT Support Specialist role.
3. Review detected skills, remove false positives, add missing skills, and save the reviewed profile.

The relevant routes are `POST /api/candidates`, `POST /api/resume-analysis`, and `POST /api/candidates/:candidateId/resume`. Resume text is stored only in the intended demo repository or, when `DATABASE_URL` selects the partial live adapter, in PostgreSQL résumé records with version and skill-evidence history. Resume text is not returned by the analysis response. Unknown candidate and job IDs return errors instead of falling back to demo records.

The first extraction boundary accepts text only. The UI supports pasted text and small `.txt` or `.md` uploads; PDF and DOCX parsing is intentionally not enabled yet. `src/lib/resume-extraction.ts` defines the extractor interface for a future Apache Tika or equivalent adapter, with binary upload limits and private-content handling to be designed before enabling document uploads. The live résumé slice does not persist original files or object-storage references.

The Phase 6 role boundary, consent evidence rules, employer data projection, and future production auth provider seam are documented in [`docs/AUTHORIZATION.md`](docs/AUTHORIZATION.md). Sign-in, sessions, route policies, the access audit log and row-level security are described there.

### Workforce resource search and map

Candidate, recruiter, and admin demo views can search `GET /api/resources-events` by location or ZIP, radius, category (`all`, `resources`, `training`, or `events`), resource type, keyword, and provider/source. The dashboard uses this API for a responsive map-like visualization and result cards. It keeps `WorkforceResource`, `TrainingProgram`, and `CareerEvent` outputs separate so a training program is never presented as a generic support resource. Candidate target roles are shown as suggestions; the initial search is location-based, while an entered keyword applies explicit filtering.

The default path uses safe seeded records and the `Maps demo` static geocoder. The bounded demo geocoder recognizes `Chicago`, `Chicago, IL`, `60601`, and `Illinois`; unsupported demo locations return an honest empty state. Resource and training records carry provider provenance and `dataMode: "demo"`, while event results identify the demo event-calendar source; the UI labels the result set as demo data. A configured `DATABASE_URL` still fails closed at the repository boundary, so demo records cannot appear as live results. Employers do not receive this discovery surface through the API because their role boundary is limited to consent-backed candidate submissions.

Provider interfaces, the Phase 9 registry, live client shells, safe fallback wrapper, and redacted readiness diagnostics live in `src/lib/integrations.ts`. API responses include `dataMode`, per-provider `providerReadiness`, `retrievedAt`, and a bounded `fallbackReasons` object. Readiness means the required credentials or configuration, an explicitly enabled endpoint, and the live-provider feature flag are available; it does not guarantee provider availability. Timeouts, HTTP errors, network errors, and incomplete payloads fall back to demo data with a public-safe reason. No provider request runs in CI without a mocked fetch implementation.

### Provider configuration and live paths

Local development requires no provider credentials. Demo mode remains active when these values are absent, incomplete, or whitespace-only:

| Provider | Environment variables | Live-capable behavior |
| --- | --- | --- |
| BLS OEWS | `BLS_API_KEY` (optional), `BLS_API_URL`, `BLS_SERIES_ID`, `BLS_SERIES_OCCUPATION`, `BLS_SERIES_LOCATION` | Posts a bounded request only when the configured series mapping matches the requested occupation and location, then parses the official timeseries response. |
| O*NET Web Services | `ONET_API_KEY`, `ONET_API_URL` | Requires both the runtime key and endpoint. |
| CareerOneStop | `CAREERONESTOP_API_KEY`, `CAREERONESTOP_USER_ID`, `CAREERONESTOP_API_URL` | Requires all three values for resource and training requests. |
| Maps/geocoding | `MAPS_PROVIDER`, optional `MAPS_API_KEY`, `MAPS_API_URL` | Requires provider name and endpoint; a public endpoint may omit the key. |

`PROVIDER_TIMEOUT_MS` optionally bounds provider requests from 100 to 30,000 milliseconds and defaults to 5,000. `PAYMENTS_PROVIDER` and `SCHEDULING_PROVIDER` remain typed, demo-only status boundaries. Payment APIs expose readiness, provider mode, live-client state, demo-only state, and a bounded fallback reason. A configured `PAYMENTS_PROVIDER` value does not enable live charges. A future Stripe adapter must implement the typed boundary in `src/lib/integrations.ts` and be tested with mocked responses before production rollout. No Stripe credentials are required in CI.

Only recruiter, admin and service sessions can call `GET /api/integrations/status`, which reports configuration, credential readiness, endpoint presence, live capability, and active data mode without returning environment values or URLs. Candidate market/resource responses expose only candidate-safe provider metadata. Employer access remains denied for market intelligence and workforce discovery routes.

Put values in Automic Vault or the deployment secret manager and inject them at runtime. Never commit, log, echo, test-fixture, or paste API keys, tokens, passwords, private URLs, or real candidate data. Tests use mocked provider responses and do not require live credentials.

### Phase 7 CRM flows

The recruiter operations console is available to signed-in recruiter accounts. Its queue supports review, shortlist, consent request and recording, consent-backed employer submission, interview scheduling, offer/placement progression, and follow-up task creation. Every consent record carries candidate actor, source, reason, employer/job context through the application, and canonical UTC timestamps. Unknown candidate, job, application, and contact IDs fail with clear API errors.

The employer console is a reduced projection of submitted applications for that employer's job orders. Employers can record interest or rejection with a reason and UTC audit timestamp, but cannot access resume text, email, private notes, unrelated candidates, or recruiter workflow records. Admin oversight remains aggregate-only and cannot use recruiter-private CRM actions.

Demo mode is process-scoped in-memory state and resets when the server process restarts. It is safe for product review, not scheduling, payment processing, or production authentication. When `DATABASE_URL` is configured, employer hiring needs and the implemented recruiter CRM, consent, document, payment-workflow, and application-packet records use the partial PostgreSQL adapter when its schema and runtime checks pass; unsupported live records fail closed and never fall back to demo data. Generic activity events are not yet persisted in live mode, so those workflow writes intentionally preserve the primary record without an activity-event row. Remaining live follow-ups include calendar scheduling, payment-provider reconciliation, and production audit retention.

### Phase 10 payments and documents

The recruiter workspace uses `GET` and `POST /api/finance-documents` for payment readiness, invoice/payment-plan status, demo payment initiation or recording, document generation, and workflow review. Payment recording matches the selected installment in exact cents, keeps canonical UTC timestamps, and never calls Stripe. Demo payment records are process-scoped and explicitly say that no processor charge was created.

Documents are typed workflow records for candidate submission consent, employer service agreements, placement/invoice agreements, and attorney-review checklists. They include version, generated timestamp, signer role, candidate/employer/job/application/placement/invoice links, and attorney-review flags. Templates are placeholders only, require attorney review, and make no legal-advice or enforceability claim. Recruiters can see internal workflow records, employers see only records tied to consent-backed submissions for their employer, candidates see only their submission-consent record, and admin responses are aggregate readiness only.

The PostgreSQL adapter now persists the payment/document workflow records when the live schema is ready, but production limitations remain deliberate: Stripe or any other processor, payment reconciliation, counsel-approved templates, document signing, and production audit retention are not implemented. Payment entries are non-charging workflow records only. Keep all provider values in Automic Vault or deployment secret storage; never add credentials, real candidate data, or legal templates to the repository.

## Development

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### Database modes

Local development defaults to demo mode with process-scoped in-memory repositories. The database configuration, migration contract, secret-handling rules, and optional live validation path are documented in [`db/README.md`](db/README.md).

## Validation

```bash
npm run check
```

This runs typecheck, lint, tests, and production build.
GitHub Actions runs the same check on pull requests and pushes to `main`.

`GET /api/health` is a public, non-secret liveness probe. Recruiter/admin-only `GET /api/readiness` reports aggregate production readiness and never returns credentials or private workflow data. Demo mode is the safe local default; see the deployment guide before configuring production variables.

### Phase 12 activity and notifications

The dashboard includes an Activity and notifications hub for every signed-in role. It groups recent workflow events into all, recent, warnings, failures, and in-progress views, and every item includes a plain-language next action. Resume analysis, matching, workforce/provider searches, consent-backed submissions, CRM transitions, payment/document workflows, employer review, validation errors, and readiness checks emit events when they start, wait, succeed, degrade, fail, or become blocked. Existing inline form loading, success, and error states remain the immediate feedback for the action that is on screen.

`GET /api/activity` lists authorized events and `POST /api/activity` records a safe client-reported operation update. `/api/notifications` is an equivalent compatibility path. Candidate, employer, and recruiter events are role- and scope-filtered. Admins receive aggregate events marked for oversight, not private workspace records. Event messages and metadata are redacted before storage; user-facing events never contain credentials, secret-like values, raw provider payloads, resume text, private candidate details, or stack traces. See [`docs/OPERATIONS.md`](docs/OPERATIONS.md) for the operational logging boundary and production follow-ups.

Activity storage is intentionally process-scoped in demo mode and is labeled as demo activity in the UI. Configured database mode fails closed rather than presenting in-memory events as durable live records; PostgreSQL activity persistence remains outside the partial adapter scope.

### Phase 13 account-first navigation

The demo opens in an account-first career-network shell. The header keeps an account menu with the signed-in person, role, organization role and `Sign out` while the sidebar exposes only the sections allowed for the current role. Candidate navigation includes Home, Profile & resume, Jobs & matches, Apply Hub, Network, Resources & map, and Documents. Recruiters get CRM and Apply Hub workflow sections, employers get consent-backed candidate review, admins get aggregate readiness oversight (and sign in with a one-time code), and auditors get a read-only access audit log.

Candidate profile creation uses the same shared email validator in the browser and `POST /api/candidates`. Invalid addresses receive an inline accessible error and a 400 API response. The demo account picker and session-recovery page are explicit that personas are not production authentication and that demo state is process-scoped. If a custom candidate persona is missing after refresh or process restart, the user gets a clear account-selection recovery path instead of a crash-like dead end. Production authentication, email verification delivery, durable sessions, and account persistence remain follow-up work behind the existing provider and repository boundaries. See [`docs/PHASE_13.md`](docs/PHASE_13.md) for reproduction evidence and diagnosis.

### Phase 14 assisted application pipeline

The account-first shell now includes an Apply Hub for candidates and recruiters. Candidates can select a matched role, build a one-click application packet from their reviewed profile and resume evidence, edit or regenerate a deterministic cover-letter suggestion, approve the packet, and review its audit trail. Recruiters can prepare packets in authorized candidate/job contexts and request candidate approval. Employers cannot access unrelated packets, and admins receive aggregate application readiness only.

Candidate approval is required before any packet can become submitted, and edits to the packet or cover letter invalidate prior approval. Batch preparation is supported, but batch approval requires an explicit candidate-owned selection with a visible count and destination list. The live PostgreSQL adapter persists packet, cover-letter, and audit records when configured; demo records remain process-scoped and are labeled as demo state.

Destination readiness distinguishes the internal demo board, an unconfigured official external API, assisted company-site form-fill, login-required user-controlled flows, and unsupported destinations. External destinations remain ready-to-submit unless an official supported path succeeds. Telos never stores job-board passwords, bypasses CAPTCHA or anti-bot controls, scrapes behind login walls, violates site terms, or makes an uncontrolled browser submission. Assisted form-fill returns a reviewable field map and checklist so the user owns the browser and final submit.

Cover-letter generation is deterministic demo guidance grounded in reviewed skills, resume evidence, job requirements, and match rationale. It does not invent experience, credentials, employment history, references, legal status, salary, or availability. Live provider generation is disabled until an approved provider and credentials are configured. See [`docs/PHASE_14.md`](docs/PHASE_14.md) for the support model and production follow-ups.

### Phase 15 real demo account onboarding

Phase 15 adds real process-scoped account records for candidates, employers, and recruiters. Phase 17 adds a partial live PostgreSQL adapter for provider-neutral account records, organizations, memberships, invitations, verification requests, auth events, candidate profiles, résumé records, résumé versions, résumé skill evidence, employer hiring needs, recruiter CRM workflow records, consent-linked documents, payment workflows, and application packets. The onboarding route creates demo personas in demo mode and durable live records in configured live mode; live sign-in, secure session delivery, and email delivery remain provider-required. Candidate resume intake remains a later step, and employer/recruiter account creation never grants cross-role access. The auth boundary accepts created demo personas only when their backing record exists, so stale or unknown IDs recover through the session-recovery screen. See [`docs/PHASE_16.md`](docs/PHASE_16.md) for the live-slice limitations and organization access rules.

Behavior coverage lives in `src/app/api/onboarding.test.ts` and `src/components/DemoOnboarding.test.tsx`. Run `npm run check` before sharing the demo or opening a PR.

### Phase 16 production-shaped auth and organization accounts

Phase 16 adds provider-neutral identity records without pretending that a provider or live database exists. `AuthUser`, `AuthAccount`, `AuthSessionRecord`, `Organization`, `OrganizationMembership`, `OrganizationInvitation`, `VerificationRequest`, and `AuthEvent` are typed domain records with repository seams. Candidate accounts are individual accounts linked to a candidate profile. Employer and recruiter sign-up creates an organization, an owner membership, and the existing role-scoped workspace record.

- Candidate accounts keep profile ownership individual and private. Employer and recruiter organizations use explicit `owner`, `admin`, and `member` roles; teammate invitations validate organization access, email, duplicate pending invites, and existing membership.
- Demo mode uses process-scoped repositories, scrypt-hashed passwords, server-side sessions and simulated verification delivery. It never stores plain passwords, raw session or verification tokens, or job-board credentials. Sign-up is clearly labeled as a demo, while the account foundation panel explains the production-shaped records being exercised.
- `POST /api/accounts` is the production-shaped alias for the existing role-specific onboarding contract. `POST /api/organizations` creates an additional employer/recruiter organization for the signed-in owner, `POST /api/invitations` creates a safe simulated or not-configured invitation record, `GET|POST|DELETE /api/session` reads, starts and ends a password session, and `GET|POST /api/verification` reports or requests verification readiness without sending email when no provider is configured.
- Live mode remains fail-closed. A configured database selects the partial live adapter only when the required schema and runtime connectivity checks succeed; otherwise it returns an explicit unavailable response. A configured auth provider is reported as provider-required until live sign-in is wired, and no path falls back to demo state.
- Admin activity remains aggregate-only. User email, organization names, invitation targets, candidate details, and persona IDs are not returned in admin activity projections. Employer and recruiter memberships do not widen existing candidate, job-order, consent, or submission authorization.

See [`docs/PHASE_16.md`](docs/PHASE_16.md) for the account model, invitation and verification lifecycle, transition-fix diagnosis, and production deployment checklist.

## Integration roadmap

- BLS OEWS API, O*NET Web Services, CareerOneStop, and maps/geocoding now have live-capable shells behind the Phase 9 registry; tests mock all external calls.
- Demo fixtures remain the fallback for missing credentials, disabled endpoints, timeouts, outages, and invalid payloads.
- PostGIS for geolocated resource search.
- pgvector for semantic resume and job matching.
- Apache Tika or equivalent for resume document extraction.
- Stripe for payments, invoices, payment plans, and provider reconciliation after the typed boundary is approved and configured.
- Calendar integration for one-on-one calls and event follow-ups.

## License posture

Prefer permissive open-source dependencies for the SaaS core.
AGPL, GPL, source-available, job-board scraping, and OpenStreetMap database obligations require explicit review before production integration.
