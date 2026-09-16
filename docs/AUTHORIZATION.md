# Authentication and authorization foundation

Phase 6 adds a deliberately narrow boundary for role-aware demo behavior. It is an authorization foundation, not a production identity system.

## Demo session boundary

Protected route handlers resolve a typed `AuthSession` through `src/lib/auth.ts`. The default local persona is the seeded candidate. A request may select one of the named demo personas with the `x-telos-demo-persona` header:

- `candidate` or `candidate:<candidate-id>` - self-owned candidate profile and resume access.
- `candidate:<candidate-id>` can also identify a process-scoped account created through `POST /api/onboarding`.
- `recruiter` - recruiter CRM and candidate workflow access.
- `recruiter:<recruiter-id>` identifies a created recruiter workspace and remains limited to the recruiter-owned workflow boundary.
- `admin` - operational oversight with aggregate workflow health only; recruiter-private records and actions require the recruiter role.
- `employer` - the seeded employer review surface.
- `employer:<employer-id>` identifies a created employer workspace and remains limited to that employer's own job orders and authorized submissions.

The browser role cockpit stores the active demo persona in local storage and labels every switch as **Demo only**. Persona selection is not a credential, session token, or proof of identity. No passwords are accepted, stored, hashed, or implied to be production-ready.

## Access rules

- Candidate profile, resume analysis, resume writes, and resume saves require candidate-role ownership of the requested candidate ID.
- Recruiters can use private CRM workflow endpoints. Admins can read aggregate pipeline health, but cannot read recruiter-private queue records or perform recruiter actions. Recruiter job, job-order, application, interview, follow-up, and employer-review access is scoped to the recruiter agency organization when organization ownership exists, with recruiter-owned demo records as the fallback. Pipeline transitions continue to enforce explicit candidate consent and canonical UTC audit timestamps.
- Employers can create, list, and update their own organization hiring needs through `GET|POST|PATCH /api/employer-job-postings`. That route requires employer role plus active organization membership and returns only the employer organization's job postings and paired job orders.
- Employer access is restricted to applications for that employer's job order with submitted status, granted candidate consent, matching consent actor/source/reason/timestamp, and an explicit `authorizedSubmission` evidence record. Employer responses use a reduced projection and do not include private resume text, notes, or email.
- Employer review actions are limited to interest or rejection for an authorized submitted application. Each action is stored with the employer actor, application and employer context, reason, and canonical UTC timestamp.
- Unknown candidate, job, and application IDs return clear 404 responses. An invalid persona or wrong role returns a 401/403 response without falling back to another persona.
- Configured database mode remains fail-closed. The auth layer does not turn the unimplemented PostgreSQL adapter into demo persistence or expose seeded data as live data.
- Demo account onboarding stores only process-scoped records when the repository backend is in demo mode. The account list endpoint returns display name, role, source, initials, and persona for safe demo switching; it does not return email, notes, resume data, recruiter data, or employer candidate projections.

## Production provider seam

`AuthProvider` is the provider interface. A future provider should validate an external session and return the same typed `AuthSession`; route-level authorization checks can remain unchanged. Phase 16 adds provider-neutral `AuthUser`, `AuthAccount`, `AuthSessionRecord`, `Organization`, `OrganizationMembership`, `OrganizationInvitation`, `VerificationRequest`, and `AuthEvent` records plus repository seams. The demo provider can then be replaced through dependency wiring without adding password storage to this application.

Candidates use individual accounts. Employer and recruiter sign-up creates an organization owner membership, and additional teammates use expiring invitation records with explicit `owner`, `admin`, or `member` roles. Membership checks are server-side and additive to existing employer job-order and recruiter workflow checks; an organization does not grant broad candidate visibility. Admin oversight remains aggregate-first and excludes identity email, invitation targets, organization names, and private workflow scope.

The demo path uses a simulated verification state and in-memory records. `GET|POST /api/verification` exposes readiness without sending email. `POST /api/invitations` exposes simulated or not-configured delivery without storing an invitation token. `GET|POST /api/session` is a demo recovery seam. A live auth provider, secure session transport, email delivery provider, and live migration runner are still required before production sign-in can be enabled.

Before production launch, replace the demo provider with a reviewed authentication provider, add secure session transport and rotation, enforce provider-backed tenant and employer membership, audit access decisions, and review the candidate/employer data minimization policy with counsel.
