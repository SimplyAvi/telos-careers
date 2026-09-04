# Telos Careers

Telos Careers is a career-navigation, resume-intelligence, local workforce-resource, networking, recruiting CRM, and placement-tracking platform.

## What this starter includes

- Candidate profile demo.
- Resume-to-job matching logic.
- Explainable job-fit scoring.
- Transparent rules-based resume analysis for skills, gaps, and rewrite guidance.
- Local workforce resources and event RSVP/follow-up workflow logic.
- Recruiting CRM pipeline, consent, placement, invoice, and payment-status models.
- Typed provider boundaries with safe demo fallbacks and provenance metadata.
- Integration catalog with license cautions.
- API routes for matches, resume analysis, resources/events, CRM pipeline, market intelligence, and integration status.
- Database configuration, migration discovery/checksum validation, safe dry-run status diagnostics, and an explicit Postgres repository seam.
- Behavior tests for matching, resume analysis, workflows, and integration fallbacks.

## Development

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### Database modes

Local development defaults to demo mode. The app uses process-scoped in-memory repositories, and the dashboard labels that persistence as demo-only. No database is required for the default workflow.

To configure the future PostgreSQL deployment, provide `DATABASE_URL` through the environment or deployment secret storage. Do not commit its value. The application reports that a database is configured, but Phase 4 intentionally keeps live repository writes blocked until the PostgreSQL adapter is implemented.

Set `TELOS_TEST_DATABASE_URL` through environment or deployment secret storage to opt into the optional live migration validation test. The test is skipped with an explicit message when it is absent. The checked-in migration contract can always be validated without a network connection through the dry-run migration status endpoint at `/api/database/status`.

The follow-up path for live migration validation is to implement a PostgreSQL `MigrationAdapter` and repositories against the contracts in `src/lib/migrations.ts`, then run the optional test against an isolated PostgreSQL 15+ / PostGIS 3+ database before enabling live writes.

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
