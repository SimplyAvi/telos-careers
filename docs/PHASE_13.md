# Phase 13 account-first experience

## Browser reproduction and diagnosis

Reproduced against the local demo at `http://127.0.0.1:3000` before the redesign:

- The entry page rendered activity, intake, resources, profile, matches, and internal cards as one long scroll. The only role switcher was below the hero.
- The email input had `type="email"`, but there was no shared inline validation message. The API schema rejected `not-an-email` with HTTP 400, while the browser could stop submission before the application showed its own message.
- Working path: the seeded `candidate` persona resolved to `cand-demo` and loaded the candidate workspace.
- Failing path: setting `telos-demo-persona` to `candidate:missing-candidate` in localStorage and the cookie, then refreshing, caused `getAuthSession` to return `null` because the process-scoped repository had no matching candidate. The visible result was the dead-end message, `This demo session is not recognized. No private workspace data is available.`

The trigger is a stale custom candidate persona. The masking condition is a process restart or any missing candidate record. The symptom is a null server session with no recovery action. Phase 13 renders an explicit recovery page with safe persona selection and reloads into a seeded demo account.

## Product structure

The page now uses an account-first shell with a persistent demo account switcher, visible demo label, responsive workspace navigation, and one focused section at a time. Candidate sections are Home, Profile & resume, Jobs & matches, Network, Resources & map, and Documents. Recruiter, employer, and admin sections are role-specific and are not rendered into another role's navigation.

Demo personas are previews, not production authentication. Demo writes and activity remain process-scoped. Configured database mode continues to fail closed, employer views continue to require consent-backed submissions, and admin views remain aggregate-only.

## Follow-up

Production sign-in, email verification delivery, durable sessions, and durable account persistence still require an approved authentication provider and live repository implementation. No password or credential is collected by the demo flow.
