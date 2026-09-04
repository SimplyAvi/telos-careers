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

The matching engine combines explainable rules with semantic matching.
Rules support trust and auditability.
Semantic matching supports transferable skills and non-obvious career moves.

## Data sources

- BLS OEWS for wage and employment data.
- O*NET for occupation skill models.
- CareerOneStop for workforce centers and training resources.
- Employer job orders and approved job feeds.
- Event sources such as workforce calendars and public career events, only where terms permit.

## Security notes

- Candidate data is sensitive.
- Employers should only see candidates submitted with consent.
- Recruiter notes should remain internal unless explicitly shared.
- AI rankings must be explainable and audited.
- Protected-class data must not drive match scoring.
