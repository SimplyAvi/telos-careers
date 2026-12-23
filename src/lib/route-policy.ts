import type { AuthRole, OrganizationRole } from "@/types/domain";

export interface RoutePolicy {
  /** Name recorded in the access audit log. */
  permission: string;
  /** No credential required; the handler must not return private data. */
  public?: true;
  /** Status routes that keep their own pre-guard answer (401 or 500) while the database is unavailable; they cannot authenticate anyone then. */
  answersWhenUnavailable?: true;
  /** Roles allowed to reach the handler. Finer row-level checks stay in the handler. */
  roles?: readonly AuthRole[];
  /** For organization roles (employer, recruiter): only these membership roles may proceed. */
  organizationRoles?: readonly OrganizationRole[];
}

const everyone = ["candidate", "recruiter", "employer", "admin"] as const;
const orgManagers = ["owner", "admin"] as const;

/**
 * Every API route and method must appear here. route-auth.test.ts walks src/app/api and
 * fails when a handler is missing, so a new route cannot ship without a decision.
 */
export const ROUTE_POLICIES: Readonly<Record<string, RoutePolicy>> = {
  "GET /api/health": { permission: "health.read", public: true },
  "GET /api/readiness": { permission: "readiness.read", roles: ["recruiter", "admin", "service"], answersWhenUnavailable: true },
  "GET /api/database/status": { permission: "database.status.read", roles: ["recruiter", "admin", "service"], answersWhenUnavailable: true },
  "GET /api/integrations/status": { permission: "integrations.status.read", roles: ["recruiter", "admin", "service"] },

  "GET /api/session": { permission: "session.read", public: true },
  "POST /api/session": { permission: "session.sign-in", public: true },
  "DELETE /api/session": { permission: "session.sign-out", roles: [...everyone, "auditor"] },
  "POST /api/onboarding": { permission: "account.sign-up", public: true },
  "GET /api/onboarding": { permission: "account.read-own", roles: ["candidate", "recruiter", "employer"] },
  "GET /api/verification": { permission: "verification.read", roles: ["candidate", "recruiter", "employer"] },
  "POST /api/verification": { permission: "verification.request", roles: ["candidate", "recruiter", "employer"] },
  "POST /api/organizations": { permission: "organization.create", roles: ["recruiter", "employer"] },
  "POST /api/invitations": { permission: "organization.invite", roles: ["recruiter", "employer"], organizationRoles: orgManagers },

  "GET /api/activity": { permission: "activity.read", roles: everyone },
  "POST /api/activity": { permission: "activity.write", roles: everyone },

  "POST /api/candidates": { permission: "candidate.profile.write", roles: ["candidate"] },
  "POST /api/candidates/[candidateId]/resume": { permission: "candidate.resume.write", roles: ["candidate"] },
  "POST /api/resume-analysis": { permission: "candidate.resume.analyze", roles: ["candidate"] },
  "GET /api/matches": { permission: "candidate.matches.read", roles: ["candidate", "recruiter"] },
  "POST /api/match-resume": { permission: "candidate.resume.match", roles: ["candidate", "recruiter", "admin"] },
  "GET /api/market-intelligence": { permission: "market.read", roles: ["candidate", "recruiter", "admin"] },
  "GET /api/resources-events": { permission: "resources.read", roles: ["candidate", "recruiter", "admin"] },
  "POST /api/resources-events": { permission: "resources.write", roles: ["candidate", "recruiter"] },
  "GET /api/applications": { permission: "applications.read", roles: ["candidate", "recruiter", "admin"] },
  "POST /api/applications": { permission: "applications.write", roles: ["candidate", "recruiter"] },

  "GET /api/crm-pipeline": { permission: "crm.read", roles: ["recruiter", "admin"] },
  "POST /api/crm-pipeline": { permission: "crm.write", roles: ["recruiter"] },
  "GET /api/finance-documents": { permission: "finance.read", roles: ["candidate", "recruiter", "employer", "admin"] },
  "POST /api/finance-documents": { permission: "finance.write", roles: ["recruiter"], organizationRoles: orgManagers },

  "GET /api/employer-candidates": { permission: "employer.submissions.read", roles: ["employer"] },
  "POST /api/employer-candidates": { permission: "employer.submissions.review", roles: ["employer"] },
  "GET /api/employer-job-postings": { permission: "employer.postings.read", roles: ["employer"] },
  "POST /api/employer-job-postings": { permission: "employer.postings.write", roles: ["employer"], organizationRoles: orgManagers },
  "PATCH /api/employer-job-postings": { permission: "employer.postings.write", roles: ["employer"], organizationRoles: orgManagers },

  "GET /api/audit": { permission: "audit.read", roles: ["auditor"] },
};

export function policyFor(key: string): RoutePolicy {
  const policy = ROUTE_POLICIES[key];
  if (!policy) throw new Error(`No route policy is registered for ${key}`);
  return policy;
}
