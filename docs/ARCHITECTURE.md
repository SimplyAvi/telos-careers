# Telos Careers Architecture

## System shape

Telos Careers starts as a modular monolith.
The modules are separated by data model and application boundary, but they can live in one deployable application until scale requires service extraction.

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

## High-level architecture

```mermaid
flowchart TD
    A[Candidate app] --> B[API]
    C[Employer portal] --> B
    D[Recruiter admin] --> B
    B --> E[PostgreSQL]
    E --> F[PostGIS]
    E --> G[pgvector]
    B --> H[Background workers]
    H --> I[Resume processing]
    H --> J[Job and resource imports]
    H --> K[Matching refresh]
    B --> L[Payments]
    B --> M[Scheduling]
    B --> N[Documents]
```

## Resume processing

```mermaid
sequenceDiagram
    participant User
    participant App
    participant API
    participant Worker
    participant DB
    User->>App: Upload resume and target role
    App->>API: Submit resume metadata
    API->>DB: Create resume record
    API->>Worker: Queue parsing job
    Worker->>Worker: Extract text, skills, titles, education
    Worker->>DB: Save structured profile
    Worker->>Worker: Score against jobs
    Worker->>DB: Save score explanations and gaps
```

## Matching model

The matching engine currently uses explainable rules for trust and auditability.
Semantic matching for transferable skills and non-obvious career moves is a planned extension.
The starter analyzer uses explicit whole-term matching and narrow negation rules; punctuation-heavy skill syntax is supported for common forms such as C++, C#, .NET, and Node.js, while uncommon syntax remains a development-gap candidate for review.

## Data sources

- BLS OEWS for wage and employment data.
- O*NET for occupation skill models.
- CareerOneStop for workforce centers and training resources.
- Employer job orders and approved job feeds.
- Event sources such as workforce calendars and public career events, only where terms permit.

## MVP implementation boundaries

The first deployable surface is a Next.js modular monolith. Typed records live in `src/types/domain.ts`; pure matching, resume analysis, and workflow rules live in `src/lib/`. Demo fixtures in `src/data/` make the UI and API usable without credentials. API route handlers expose the same domain outputs at `/api/matches`, `/api/resume-analysis`, `/api/resources-events`, `/api/crm-pipeline`, and `/api/integrations/status`.

```mermaid
flowchart LR
    UI[Dashboard] --> API[Route handlers]
    API --> Domain[Typed domain models]
    Domain --> Rules[Matching, resume, CRM and event rules]
    Rules --> Demo[Demo fixtures]
    Rules -. future adapter .-> BLS[BLS/OEWS]
    Rules -. future adapter .-> ONET[O*NET]
    Rules -. future adapter .-> COS[CareerOneStop]
    Rules -. provider boundary .-> Maps[Maps/geocoding]
```

Provider interfaces and workforce-resource fixtures expose source metadata; supported demo providers return safe demo results when environment variables are absent, and unsupported demo queries return no result. Expected runtime configuration names are `BLS_API_KEY`, `ONET_API_KEY`, `CAREERONESTOP_API_KEY`, and `MAPS_PROVIDER`; values belong in the deployment secret store, never in the repository.

Legal records are status and terms-summary schemas only. Representation and employer placement templates must be reviewed by counsel before use. Payment records model invoices, guarantee windows, and plans without embedding payment credentials.

## Build order and licensing posture

1. Persist the current typed records behind a database repository and add authentication/audit logging.
2. Add provider adapters one at a time with contract tests, rate limits, attribution, and terms review.
3. Add document extraction and semantic search behind isolated interfaces only after data retention and consent policy are approved.
4. Add scheduling, payment, and legal-document vendors behind the same boundary pattern.

Runtime dependencies remain limited to the existing permissive/open ecosystem. External services are integration boundaries rather than bundled SDKs. PostGIS, pgvector, Apache Tika, and payment/map vendors require a deployment-specific license and terms review before adoption; no new copyleft or source-available runtime dependency is introduced by this MVP.

## Security notes

- Candidate data is sensitive.
- Employers should only see candidates submitted with consent.
- Recruiter notes should remain internal unless explicitly shared.
- AI rankings must be explainable and audited.
- Protected-class data must not drive match scoring.
