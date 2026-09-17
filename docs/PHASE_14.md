# Phase 14 assisted application pipeline

Telos Careers now includes an account-scoped Apply Hub for preparing job applications. A packet combines the selected candidate profile summary, reviewed resume evidence, skills, preferences, salary target when present, match rationale, and attachment metadata. Packets move through `draft`, `ready_for_review`, `approved_by_candidate`, `submitted`, `failed`, and `cancelled` states.

## Candidate control

Candidates review and approve each packet before a submission can be recorded. Selected batch approval is explicit: the UI shows the count and destination list, and the API requires the candidate-owned packet IDs. Recruiters can prepare packets and request approval, but cannot approve or submit for a candidate. Employers do not have access to the Apply Hub or unrelated packet records. Admin access is aggregate-only.

Approval writes consent evidence with the candidate actor, approval source, reason, and canonical UTC timestamp. The append-only application audit record captures packet version, cover-letter version, destination, actor role, action, submission status, retryability, and failure reason when applicable.

## Cover letters

The demo generator is deterministic and grounded in reviewed candidate skills, resume skill evidence, job requirements, and match rationale. It does not invent experience, credentials, employment history, references, legal status, salary, or availability. Candidates can edit, save, and regenerate versions. Live provider generation is not enabled by this phase.

## Destination support model

The destination readiness panel distinguishes:

- `demo`: the internal Telos demo board can record a labeled demo submission after candidate approval.
- `supported_api`: an official external API contract is a placeholder until an approved provider and credentials are configured.
- `assisted_form_fill`: Telos returns a field map and checklist; the user controls the browser, protected steps, and final submit.
- `needs_user_login`: Telos does not store credentials or sign in for the user.
- `unsupported`: the packet is a reference for the employer's official process and no submission is claimed.

CAPTCHA, anti-bot, login-wall scraping, terms violations, credential storage, and uncontrolled browser submission are explicitly out of scope. External paths remain `ready_to_submit` and never become `submitted` without an official supported path succeeding.

The API surface is `GET/POST /api/applications`. It is feature-flagged with `TELOS_ENABLE_APPLICATION_PIPELINE`, enabled in demo mode by default, and respects the existing configured-database fail-closed boundary. In demo mode, packet, audit, and activity records are process-scoped and labeled as demo state. When the live PostgreSQL schema is ready, packet, cover-letter, and audit records are durable workflow records; activity events remain outside the partial adapter.

## Production follow-ups

Production work still requires a reviewed authentication provider, transactional migration application and evidence, official job-board API agreements, provider allowlisting, rate limits, consent retention policy, and a browser-assistance design that preserves user control. Destination attempts and activity events remain outside the partial live adapter. No job-board password, private key, token, or real candidate data belongs in this repository.
