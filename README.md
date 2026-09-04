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
- Behavior tests for matching, resume analysis, workflows, and integration fallbacks.

## Development

```bash
npm install
npm run dev
```

Open http://localhost:3000.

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
