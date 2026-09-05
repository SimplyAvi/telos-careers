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
- Typed provider boundaries with safe demo fallbacks and provenance metadata.
- Integration catalog with license cautions.
- API routes for matches, candidate intake and resumes, resume analysis, resources/events, CRM pipeline, employer review, market intelligence, integration status, and database status.
- Phase 7 recruiter operations and employer review dashboards with real demo actions for candidate review, shortlist, consent evidence, employer submission, interview scheduling, stage progression, follow-up tasks, and narrow employer decisions.
- Phase 8 workforce resource search with ZIP/location, radius, category, resource type, keyword, and provider filters; distinct training-program results; and an accessible map-like results view.
- Database configuration, migration discovery/checksum validation, safe dry-run status diagnostics, and an explicit Postgres repository seam.
- Behavior tests for matching, resume analysis, workflows, and integration fallbacks.

### Candidate and resume intake

In demo mode, a candidate can use the dashboard intake flow or its API boundary to:

1. Submit name, email, location or ZIP, target roles, skills, work preferences, and optional notes.
2. Paste text from a resume for rules-based analysis against the demo IT Support Specialist role.
3. Review detected skills, remove false positives, add missing skills, and save the reviewed profile.

The relevant routes are `POST /api/candidates`, `POST /api/resume-analysis`, and `POST /api/candidates/:candidateId/resume`. Resume text is stored only in the intended process-scoped demo repository and is not returned by the analysis response. Unknown candidate and job IDs return errors instead of falling back to demo records.

The first extraction boundary accepts text only. PDF and DOCX parsing is intentionally not enabled yet. `src/lib/resume-extraction.ts` defines the extractor interface for a future Apache Tika or equivalent adapter, with binary upload limits and private-content handling to be designed before enabling document uploads. When `DATABASE_URL` is configured, the existing repository boundary returns a clear unavailable response; it never presents demo persistence as live storage.

The Phase 6 role boundary, consent evidence rules, employer data projection, and future production auth provider seam are documented in [`docs/AUTHORIZATION.md`](docs/AUTHORIZATION.md). Demo personas are not production authentication and do not accept passwords.

### Workforce resource search and map

Candidate, recruiter, and admin demo views can search `GET /api/resources-events` by location or ZIP, radius, category (`all`, `resources`, `training`, or `events`), resource type, keyword, and provider/source. The dashboard uses this API for a responsive map-like visualization and result cards. It keeps `WorkforceResource`, `TrainingProgram`, and `CareerEvent` outputs separate so a training program is never presented as a generic support resource. Candidate target roles are shown as suggestions; the initial search is location-based, while an entered keyword applies explicit filtering.

The default path uses safe seeded records and the `Maps demo` static geocoder. The bounded demo geocoder recognizes `Chicago`, `Chicago, IL`, `60601`, and `Illinois`; unsupported demo locations return an honest empty state. Resource and training records carry provider provenance and `dataMode: "demo"`, while event results identify the demo event-calendar source; the UI labels the result set as demo data. A configured `DATABASE_URL` still fails closed at the repository boundary, so demo records cannot appear as live results. Employers do not receive this discovery surface through the API because their role boundary is limited to consent-backed candidate submissions.

Provider interfaces live in `src/lib/integrations.ts`. A future geocoder, map coordinate source, CareerOneStop adapter, or other approved provider can be added behind those interfaces and configured through deployment environment variables held in the secret store. No paid map SDK, API key, credential, or secret is required for local setup, and configuring a provider name alone does not claim that live data is being served.

### Phase 7 CRM flows

The recruiter operations console is available under the recruiter demo persona. Its queue supports review, shortlist, consent request and recording, consent-backed employer submission, interview scheduling, offer/placement progression, and follow-up task creation. Every consent record carries candidate actor, source, reason, employer/job context through the application, and canonical UTC timestamps. Unknown candidate, job, application, and contact IDs fail with clear API errors.

The employer console is a reduced projection of submitted applications for that employer's job orders. Employers can record interest or rejection with a reason and UTC audit timestamp, but cannot access resume text, email, private notes, unrelated candidates, or recruiter workflow records. Admin oversight remains aggregate-only and cannot use recruiter-private CRM actions.

Demo mode is process-scoped in-memory state and resets when the server process restarts. It is safe for product review, not live persistence, scheduling, payment processing, or production authentication. When `DATABASE_URL` is configured, all CRM reads and writes fail closed until a PostgreSQL repository adapter is implemented. Future live follow-ups include transactional repositories for the new CRM task and employer-review records, a reviewed authentication provider and tenant membership model, calendar scheduling, payment-provider reconciliation, and production audit retention.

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

## Integration roadmap

- BLS OEWS API for wage and employment data.
- O*NET Web Services for skills, tasks, and occupation models.
- CareerOneStop for American Job Centers and WIOA training resources.
- PostGIS for geolocated resource search.
- pgvector for semantic resume and job matching.
- Apache Tika or equivalent for resume document extraction.
- Stripe for payments, invoices, and payment plans.
- Calendar integration for one-on-one calls and event follow-ups.

## License posture

Prefer permissive open-source dependencies for the SaaS core.
AGPL, GPL, source-available, job-board scraping, and OpenStreetMap database obligations require explicit review before production integration.
