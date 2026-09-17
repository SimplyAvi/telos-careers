# Telos Careers Architecture

## System shape

Telos Careers starts as a modular monolith. The modules are separated by data model and application boundary, but they can live in one deployable application until scale requires service extraction.

## Core modules

1. Identity and access.
2. Candidate profiles.
3. Resume intelligence.
4. Job ingestion.
5. Matching engine.
6. Local workforce resource map.
7. Events and networking.
8. Recruiter CRM.
9. Employer job orders.
10. Candidate representation and consent.
11. Placement and invoicing.
12. Analytics.
13. User-visible activity and notifications.

## High-level architecture

```mermaid
flowchart TD
    A[Candidate app] --> B[API]
    C[Employer portal] --> B
    D[Recruiter admin] --> B
    B --> E[Repository boundary]
    E --> F[Demo/in-memory by default]
    E -. configured partial adapter .-> G[PostgreSQL adapter]
    G --> H[PostGIS]
    G --> I[pgvector]
    B --> J[Background workers]
    J --> K[Resume processing]
    J --> L[Job and resource imports]
    J --> M[Matching refresh]
    B --> N[Payments]
    B --> O[Scheduling]
    B --> P[Documents]
```

## Resume processing

```mermaid
sequenceDiagram
    participant User
    participant App
    participant API
    participant Repository
    User->>App: Paste resume text
    App->>API: Submit text and candidate ID
    API->>API: Extract skills and analyze against a job
    API->>API: Rank jobs using candidate profile and resume skills
    API-->>App: Return analysis and ranked matches
    User->>App: Review, remove, or add skills
    App->>API: Save reviewed text and skills
    API->>Repository: Save resume and merged candidate skills
    API-->>App: Return corrected analysis and ranked matches
```

## Matching model

The matching engine currently uses explainable rules for trust and auditability. Semantic matching for transferable skills and non-obvious career moves is a planned extension. The starter analyzer uses explicit whole-term matching and narrow negation rules; punctuation-heavy skill syntax is supported for common forms such as C++, C#, .NET, and Node.js, while uncommon syntax remains a development-gap candidate for review.

## Data sources

- BLS OEWS for wage and employment data.
- O*NET for occupation skill models.
- CareerOneStop for workforce centers and training resources.
- Employer job orders and approved job feeds.
- Event sources such as workforce calendars and public career events, only where terms permit.

## MVP implementation boundaries

The first deployable surface is a Next.js modular monolith. Typed records live in `src/types/domain.ts`; pure matching, resume analysis, and workflow rules live in `src/lib/`. Demo fixtures in `src/data/` make the UI and API usable without credentials. API route handlers expose outputs at `/api/matches`, `/api/candidates`, `/api/candidates/:candidateId/resume`, `/api/resume-analysis`, `/api/resources-events`, `/api/crm-pipeline`, `/api/finance-documents`, `/api/employer-candidates`, `/api/market-intelligence`, `/api/integrations/status`, and `/api/database/status`.

```mermaid
flowchart LR
    UI[Dashboard] --> API[Route handlers]
    API --> Domain[Typed domain models]
    Domain --> Rules[Matching, resume, CRM and event rules]
    Rules --> Demo[Demo fixtures]
    Rules -. registry provider boundary .-> BLS[BLS/OEWS]
    Rules -. registry provider boundary .-> ONET[O*NET]
    Rules -. registry provider boundary .-> COS[CareerOneStop]
    Rules -. registry provider boundary .-> Maps[Maps/geocoding]
```

Provider interfaces, the provider registry, live client shells, and safe fallbacks live in `src/lib/integrations.ts`. The registry covers BLS OEWS wage/labor data, O*NET occupation skills, CareerOneStop resources/training, and maps/geocoding. A provider selection has separate credential/configuration readiness and active `dataMode`; a configured credential or provider name alone does not claim live data. Live calls use built-in `fetch`, bounded abort timeouts, narrow response validation, and public-safe error normalization. Missing credentials, disabled endpoints, outages, timeouts, and invalid responses use the typed demo provider and include an explicit fallback reason. The bounded demo geocoder recognizes `Chicago`, `Chicago, IL`, `60601`, and `Illinois`. Resource discovery keeps `WorkforceResource`, `TrainingProgram`, and `CareerEvent` typed separately while sharing a provider-neutral `GeoPoint` and haversine radius search. The dashboard calls `GET /api/resources-events` with validated location, radius, category, type, keyword, and provider filters; candidate target roles are suggestions for the initial location search, not an implicit keyword filter. Resource and training records carry provenance directly, while event responses identify the demo event-calendar source. Runtime configuration names and setup are documented in the README; values belong in the deployment secret store, never in the repository. Tests inject mocked fetch implementations and never call external services.

## Persistence application boundary

The domain types are intentionally persistence-ready without coupling the MVP to a database. `PersistenceMetadata` and `Persisted<T>` define the fields a database mapper owns, while `Repository<T>` in `src/lib/repositories.ts` is the storage seam. `InMemoryRepository` validates stable IDs, and `getDemoRepositories()` in `src/lib/demo-store.ts` provides process-scoped local API state seeded by `src/data/seed.ts`. `createRepositoryBackend()` in `src/lib/repository-factory.ts` selects demo repositories when no database URL is configured and a fail-closed PostgreSQL placeholder otherwise. A future production adapter can implement the same interface without changing route contracts or pure rules. The baseline table and index contract is in `db/migrations/001_initial.sql`; Phase 10 adds payment-record and workflow-document contracts in `db/migrations/002_phase10_finance_documents.sql`. Setup guidance is in `db/README.md`.

```mermaid
flowchart TD
    R[Route handler] --> S[Domain service]
    S --> Repo[Repository interface]
    Repo --> Demo[Process-scoped demo repository]
    Repo -. production adapter .-> DB[(PostgreSQL + PostGIS)]
    S --> Provider[Typed provider boundary]
    Provider --> Fallback[Safe demo fallback + provenance]
    S --> Audit[Consent, status, and outcome evidence]
```

The route layer validates POST payloads with Zod contracts, validates GET query parameters at each route boundary, calls domain services, and returns structured records with `dataMode` and source metadata. It does not expose provider credentials or claim that a configured placeholder is live. In demo mode, POST routes mutate the process-scoped in-memory repository so a local GET can observe the result. When a database URL is configured, routes without live repository coverage fail closed with a 503; the partial live adapter handles its documented account, onboarding, candidate-profile, résumé, CRM, consent-linked document, payment-workflow, and application-packet slices.

## MVP API surface

Phase 12 adds `/api/activity` and the equivalent `/api/notifications` route. `ApplicationEvent` records in `src/types/domain.ts` use canonical UTC timestamps, operation/status/severity, actor and safe scope IDs, user-facing copy, technical codes, retryability, and next actions. `src/lib/observability.ts` owns redaction, event recording, transition tracking, structured diagnostics, and role-scoped visibility. The in-memory repository is the demo seam only; configured database mode returns the existing unavailable boundary and never serves demo activity as live persistence.

| Route | Behavior | Guardrail |
| --- | --- | --- |
| `/api/matches` | Rank a candidate against all jobs or `jobId` | Explainable rules and demo source |
| `/api/candidates` | Validate and create a candidate intake profile | Demo persistence is process-scoped; the partial live adapter persists supported candidate profiles |
| `/api/candidates/:candidateId/resume` | Save text resume and reviewed skills, then return analysis and ranked matches | Unknown IDs fail; candidate skills are merged deterministically; the partial live adapter persists résumé history and evidence |
| `/api/resume-analysis` | Analyze submitted text and return ranked matches for a selected candidate and job | Text-only boundary, no resume echo, truthful rewrite guidance |
| `/api/resources-events` | Search resources, training programs, and events by location/ZIP, radius, category, type, keyword, and provider | Validated filters, registry-selected providers, geocoder/provider fallback, bounded radius, distinct typed outputs, readiness metadata, and demo/live provenance |
| `/api/resources-events` `POST` | Record RSVP or create follow-up work items | Validated event actions, demo repository response |
| `/api/crm-pipeline` | Return recruiter queue, job orders, interviews, tasks, placements, invoices, payment plans, and audit projections; admin receives aggregate health only | Recruiter role for private records |
| `/api/crm-pipeline` `POST` | Review, shortlist, request/record consent, submit, schedule interviews, advance stages, and create follow-ups | Candidate consent and canonical UTC audit fields are required for submission |
| `/api/applications` | Prepare, review, approve, and submit assisted application packets; return destination readiness and role-scoped audit records | Candidate approval is required for submission; recruiter access requires an authorized candidate/job context; external destinations remain user-controlled; feature-flagged and fail-closed when live packet persistence is unavailable |
| `/api/finance-documents` | Return payment readiness, invoices, payment plans, payment records, and role-filtered workflow documents; admin receives aggregate readiness only | Non-charging payment workflow state, demo-only payment recording, consent-backed visibility, and attorney-review placeholders |
| `/api/finance-documents` `POST` | Initiate or record demo payments, generate workflow-document status records, and record workflow review | Exact-cent installments, canonical UTC timestamps, role access, and no processor charge |
| `/api/employer-candidates` | Return employer-scoped candidate review projections | Employer role, job ownership, submitted status, and consent evidence are required |
| `/api/employer-candidates` `POST` | Record employer interest or rejection | Narrow employer action with actor, reason, application context, and UTC audit timestamp |
| `/api/market-intelligence` | Return labor, occupation skills, and training data | Registry-selected BLS/O*NET/CareerOneStop providers, candidate-safe readiness metadata, fallback reasons, and live/demo provenance |
| `/api/integrations/status` | Report provider and database configuration/readiness status | Recruiter/admin only; credentials and private URLs are redacted, and configured does not imply live |
| `/api/database/status` | Report database mode, persistence readiness, migration checksums/counts, and live-validation configuration | Redacted diagnostics and no-network dry-run |
| `/api/activity` and `/api/notifications` | List authorized user-visible operation events or record a safe client update | Role/scope filtering, redacted copy, aggregate-only admin visibility, and demo persistence labeling |

## Workflow boundaries

- Candidate submission requires explicit consent status, source, actor, reason, and timestamp. The only authorized skipped transition is `review` to `submitted`, and its audit timestamp must be valid and no later than the transition timestamp.
- Event workflow records RSVP, check-in-ready attendee tags, follow-up work items, employer leads, candidate referrals, and measurable interview or placement outcomes.
- Recruiter workflow summarizes each application stage and its next action. Interview, offer, placement, invoice, and payment-plan records remain separate so each can later be audited and persisted independently.
- Phase 7 adds application follow-up tasks and employer-review decisions as separate records. The demo repository persists them for the process lifetime; the partial PostgreSQL adapter preserves their actor, context, reason, and canonical UTC timestamps where supported.
- Legal records are status and terms-summary schemas, not enforceable documents. Representation and employer placement agreements carry `attorneyReviewRequired` and review notes. Fee terms include payer, percentage or flat basis, currency, and guarantee period.
- Payment-plan schedules preserve exact cent amounts on each installment; monthly due dates retain the preferred day and clamp to the target month’s last day when needed, so January 31 becomes February 28 or 29 and then March 31.
- Geolocation uses a provider-neutral `GeoPoint` and haversine radius search. OSM-compatible, Mapbox, and Google-style providers fit behind `MapsProvider`; no paid SDK is bundled.

## Build order and licensing posture

1. Replace the process-scoped demo store with a PostgreSQL adapter, migrations, authentication, tenant isolation, and append-only audit logging.
2. Add provider adapters one at a time with contract tests, rate limits, attribution, freshness fields, and terms review.
3. Add document extraction and semantic search behind isolated interfaces only after data retention and consent policy are approved.
4. Add scheduling, payment, and legal-document vendors behind the same boundary pattern.

Runtime dependencies remain limited to the existing permissive/open ecosystem. External services are integration boundaries rather than bundled SDKs. PostGIS, pgvector, Apache Tika, and payment/map vendors require a deployment-specific license and terms review before adoption; no new copyleft or source-available runtime dependency is introduced by this MVP.

## Security notes

- Candidate data is sensitive.
- Employers should only see candidates submitted with consent.
- Recruiter notes should remain internal unless explicitly shared.
- AI rankings must be explainable and audited.
- Protected-class data must not drive match scoring.
