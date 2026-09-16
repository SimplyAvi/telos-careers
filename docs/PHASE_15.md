# Phase 15 demo account onboarding

Phase 15 addresses the onboarding gap found in the end-user walkthrough: a new visitor previously landed in a seeded candidate workspace, and the only account control switched among fixed personas. The new flow starts from the visible `Create demo account` action in the account-first shell.

## End-user walkthrough

1. Open `http://localhost:3000` in a fresh browser. The shell is marked Demo workspace and the account switcher is visible.
2. Select `Create demo account` and choose Candidate. Enter name, work email, location or ZIP, target roles, and work preferences. Submit the account before adding any resume content. The success path switches to a candidate persona and opens the candidate home; `Profile & resume` is the later resume upload or paste step.
3. Open `Create demo account` again and choose Employer. Enter company name, contact name, work email, hiring location, hiring need or job title, and optional notes. The employer home presents a hiring-need brief and consent-backed candidate review. It does not present workforce discovery, recruiter-private CRM data, unrelated candidates, resume text, private notes, or candidate email.
4. Open the flow again and choose Recruiter. Enter agency or recruiter name, work email, recruiting focus, target geography, connection needs, and optional notes. The recruiter command center presents the authorized CRM, application packet, interview, and follow-up path.
5. Open the account switcher. Seeded personas and created demo accounts are labeled separately. Switch among them to demonstrate that the selected role changes the home, navigation sections, and data boundary. Use Admin only as the seeded aggregate-oversight persona.
6. Refresh after each created account. While the demo process is running, the role-scoped persona remains resolvable. If a process reset removes an account, the recovery screen offers seeded demo choices instead of loading another role's data.

The follow-up demo video should show the role selection and required criteria for each role, explicitly say that accounts are demo-only and process-scoped, and show the candidate résumé step after account creation. It must not imply password authentication, email verification delivery, durable persistence, live candidate data, or external job submission.

## API and data boundary

- `POST /api/onboarding` validates the role-specific payload with the shared email validator, refuses duplicate demo email addresses, creates the typed role record and `DemoAccount`, and returns a scoped demo persona.
- `GET /api/onboarding` lists safe switcher fields only: display name, role, initials, source, and persona. It does not expose emails, notes, résumé text, or cross-role workflow records.
- Candidate accounts create an empty profile with target roles and work modes; resume analysis and reviewed resume saving happen later through the existing candidate-owned routes.
- Employer accounts create an employer record and a draft job need. Employer access continues to require an authorized submission tied to the employer's own job order.
- Recruiter accounts create a recruiter and agency record. Recruiter workflow routes continue to require the recruiter role and existing consent and ownership checks.
- Onboarding success is workspace-scoped for the created role and also emits a distinct Admin-safe aggregate event. Validation and duplicate-email failures are visible to the submitting workspace and also emit a separate Admin-safe aggregate event. Activity text is allowlisted and redacted; failure messages include safe next steps without raw inputs or private identifiers.
- Demo mode uses process-scoped records. When `DATABASE_URL` selects the partial live adapter, onboarding uses durable PostgreSQL records; if the adapter cannot operate, configured database mode returns an explicit unavailable response and never reads or writes demo accounts as live records.

## Validation

```bash
npm run check
```

Focused coverage is in `src/app/api/onboarding.test.ts` and `src/components/DemoOnboarding.test.tsx`; existing ProductShell, auth, activity, and data-boundary tests cover switching and session recovery behavior.
