import type { Application, AuthSession, AuthRole, CandidateProfile, JobOrder, JobPosting } from "@/types/domain";
import type { DemoRepositories } from "@/lib/repositories";
import { DEMO_PERSONA_COOKIE, DEMO_PERSONA_HEADER } from "@/lib/auth-shared";
import { authenticateRequest } from "@/lib/sessions";
import { getRuntimeMode } from "@/lib/runtime-mode";

export { DEMO_PERSONA_HEADER } from "@/lib/auth-shared";

export interface AuthProvider {
  getSession(request: Request, repositories: DemoRepositories): AuthSession | null;
}

export interface AccessDecision {
  allowed: boolean;
  code?: "authentication_required" | "candidate_ownership_required" | "role_required" | "organization_role_required" | "authorized_submission_required";
  message?: string;
}

const roleLabels: Record<AuthRole, string> = {
  candidate: "Candidate",
  recruiter: "Recruiter",
  admin: "Platform admin",
  employer: "Employer",
  auditor: "Auditor",
  service: "Service",
};

function safeGet<T>(read: () => T | undefined): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function contextForPersona(persona: string, repositories: DemoRepositories) {
  const account = safeGet(() => repositories.demoAccounts.list().find((item) => item.persona === persona));
  const authAccountId = account?.authAccountId;
  const authAccount = authAccountId ? safeGet(() => repositories.authAccounts.get(authAccountId)) : undefined;
  const organizationId = authAccount?.organizationId;
  const userId = authAccount?.userId;
  const membership = organizationId && userId ? safeGet(() => repositories.organizationMemberships.list().find((item) => item.organizationId === organizationId && item.userId === userId && item.status === "active")) : undefined;
  return { userId: authAccount?.userId, organizationId: authAccount?.organizationId, organizationRole: membership?.role };
}

function candidateActor(candidate: CandidateProfile, repositories: DemoRepositories, persona: string): AuthSession {
  const context = contextForPersona(persona, repositories);
  return {
    mode: "demo",
    persona,
    actor: { id: candidate.id, displayName: candidate.name, role: "candidate", candidateId: candidate.id, ...context },
  };
}

function demoSessionForPersona(persona: string, repositories: DemoRepositories): AuthSession | null {
  if (persona === "candidate") {
    const candidate = safeGet(() => repositories.candidates.get("cand-demo"));
    return candidate ? candidateActor(candidate, repositories, persona) : null;
  }

  if (persona.startsWith("candidate:")) {
    const candidate = safeGet(() => repositories.candidates.get(persona.slice("candidate:".length)));
    return candidate ? candidateActor(candidate, repositories, persona) : null;
  }

  if (persona === "recruiter" || persona.startsWith("recruiter:")) {
    const recruiterId = persona.startsWith("recruiter:") ? persona.slice("recruiter:".length) : "rec-1";
    const recruiter = safeGet(() => repositories.recruiters.get(recruiterId));
    if (!recruiter && persona === "recruiter") return {
      mode: "demo",
      persona,
      actor: { id: "rec-1", displayName: "Avery Brooks", role: "recruiter", recruiterId: "rec-1", ...contextForPersona(persona, repositories) },
    };
    if (!recruiter) return null;
    const context = contextForPersona(persona, repositories);
    return {
      mode: "demo",
      persona,
      actor: { id: recruiter.id, displayName: recruiter.name, role: "recruiter", recruiterId: recruiter.id, ...context },
    };
  }

  if (persona === "admin") {
    return { mode: "demo", persona, actor: { id: "admin-demo", displayName: "Telos operations", role: "admin", userId: contextForPersona(persona, repositories).userId } };
  }

  if (persona === "employer" || persona.startsWith("employer:")) {
    const employerId = persona.startsWith("employer:") ? persona.slice("employer:".length) : "emp-1";
    const employer = safeGet(() => repositories.employers.get(employerId));
    if (!employer && persona === "employer") return {
      mode: "demo",
      persona,
      actor: { id: "emp-1", displayName: "Maya Patel", role: "employer", employerId: "emp-1", ...contextForPersona(persona, repositories) },
    };
    if (!employer) return null;
    const context = contextForPersona(persona, repositories);
    return {
      mode: "demo",
      persona,
      actor: { id: employer.id, displayName: employer.contactName, role: "employer", employerId: employer.id, ...context },
    };
  }

  return null;
}

/**
 * Demo-only session resolution. The header is a persona selector, not a
 * credential, and is intentionally replaceable by a production provider.
 */
export const demoAuthProvider: AuthProvider = {
  getSession(request, repositories) {
    const cookiePersona = request.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${DEMO_PERSONA_COOKIE}=([^;]*)`))?.[1];
    let decodedCookiePersona: string;
    try {
      decodedCookiePersona = cookiePersona ? decodeURIComponent(cookiePersona).trim() : "";
    } catch {
      decodedCookiePersona = "";
    }
    const requestedPersona = request.headers.get(DEMO_PERSONA_HEADER)?.trim() || decodedCookiePersona || "candidate";
    return demoSessionForPersona(requestedPersona, repositories);
  },
};

/**
 * The persona selector is a development fixture, not a credential. It is off unless
 * TELOS_ALLOW_DEMO_PERSONAS=1 and is refused outright in a production runtime.
 */
export function demoPersonasEnabled(environment: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return environment.TELOS_ALLOW_DEMO_PERSONAS === "1" && getRuntimeMode(environment) !== "production";
}

export interface ResolvedAuth {
  session: AuthSession;
  method: "session" | "api-key" | "demo-persona";
}

export function resolveAuth(request: Request, repositories: DemoRepositories, provider: AuthProvider = demoAuthProvider): ResolvedAuth | null {
  const authenticated = authenticateRequest(request, repositories);
  if (authenticated) return { session: authenticated.session, method: authenticated.source };
  if (repositories.authMode === "live" || !demoPersonasEnabled()) return null;
  const persona = provider.getSession(request, repositories);
  return persona ? { session: persona, method: "demo-persona" } : null;
}

/** Resolves the caller from a signed-in session cookie or a service API key. */
export function getAuthSession(request: Request, repositories: DemoRepositories, provider: AuthProvider = demoAuthProvider): AuthSession | null {
  return resolveAuth(request, repositories, provider)?.session ?? null;
}

export function roleLabel(role: AuthRole): string {
  return roleLabels[role];
}

export function requireSession(session: AuthSession | null): AccessDecision {
  return session ? { allowed: true } : {
    allowed: false,
    code: "authentication_required",
    message: "Sign in to continue.",
  };
}

export function requireRole(session: AuthSession | null, roles: AuthRole[]): AccessDecision {
  const authenticated = requireSession(session);
  if (!authenticated.allowed) return authenticated;
  return roles.includes(session!.actor.role) ? { allowed: true } : {
    allowed: false,
    code: "role_required",
    message: `This workspace requires ${roles.map(roleLabel).join(" or ")} access.`,
  };
}

/** Candidate profile and resume routes are deliberately self-owned, even in demo mode. */
export function requireCandidateOwnership(session: AuthSession | null, candidateId: string): AccessDecision {
  const authenticated = requireSession(session);
  if (!authenticated.allowed) return authenticated;
  return session!.actor.role === "candidate" && session!.actor.candidateId === candidateId ? { allowed: true } : {
    allowed: false,
    code: "candidate_ownership_required",
    message: "Only the signed-in candidate can access this profile or resume.",
  };
}

/** A recruiter reaches a candidate only through an application the recruiter's agency can access. */
export function recruiterVisibleCandidateIds(session: AuthSession | null, repositories: DemoRepositories): Set<string> {
  return new Set(repositories.applications.list().filter((application) => canRecruiterAccessApplication(session, application, repositories)).map((application) => application.candidateId));
}

/** Employers whose jobs sit on applications the recruiter can access. */
export function recruiterVisibleEmployerIds(session: AuthSession | null, repositories: DemoRepositories): Set<string> {
  const ids = repositories.applications.list().filter((application) => canRecruiterAccessApplication(session, application, repositories)).map((application) => repositories.jobs.get(application.jobId)?.employerId);
  return new Set(ids.filter((id): id is string => Boolean(id)));
}

export function canReadCandidate(session: AuthSession | null, candidateId: string, repositories: DemoRepositories): AccessDecision {
  const authenticated = requireSession(session);
  if (!authenticated.allowed) return authenticated;
  if (session!.actor.role === "recruiter") return recruiterVisibleCandidateIds(session, repositories).has(candidateId) ? { allowed: true } : {
    allowed: false,
    code: "candidate_ownership_required",
    message: "Recruiters can read only candidates on applications their agency can access.",
  };
  return requireCandidateOwnership(session, candidateId);
}

export function isRecruiterWorkflow(session: AuthSession | null): AccessDecision {
  return requireRole(session, ["recruiter", "admin"]);
}

/** Platform status (database, providers, readiness) for operators and monitoring, never for candidate or employer roles. */
export function canReadOperationalStatus(session: AuthSession | null): AccessDecision {
  return requireRole(session, ["recruiter", "admin", "service"]);
}

export function isRecruiterPrivateWorkflow(session: AuthSession | null): AccessDecision {
  return requireRole(session, ["recruiter"]);
}

export function hasAuthorizedSubmission(application: Application, repositories: DemoRepositories): boolean {
  const job = repositories.jobs.get(application.jobId);
  if (!job || !job.employerId || application.consentStatus !== "granted" || application.consentActor !== application.candidateId || !application.consentSource?.trim() || !application.consentReason?.trim() || !application.consentAt) return false;
  const submission = repositories.submissions.list().find((item) => item.applicationId === application.id && item.employerId === job.employerId);
  if (!submission || submission.status !== "submitted" || submission.consentAt !== application.consentAt) return false;
  const authorization = application.authorizedSubmission;
  return Boolean(
    authorization &&
      authorization.actor === application.candidateId &&
      authorization.consentSource === application.consentSource &&
      authorization.timestamp === application.consentAt &&
      authorization.reason.trim(),
  );
}

export function canEmployerAccessApplication(session: AuthSession | null, application: Application, repositories: DemoRepositories): AccessDecision {
  const authenticated = requireRole(session, ["employer"]);
  if (!authenticated.allowed) return authenticated;
  const job = repositories.jobs.get(application.jobId);
  if (!job || !job.employerId || job.employerId !== session!.actor.employerId) return {
    allowed: false,
    code: "authorized_submission_required",
    message: "This employer can only review applications for its own job orders.",
  };
  const authenticatedSession = session!;
  if (authenticatedSession.mode === "provider" && (!employerMatchesOrganization(authenticatedSession, job.employerId, repositories) || !authenticatedSession.actor.organizationId || !application.organizationId || !job.organizationId || application.organizationId !== job.organizationId)) return {
    allowed: false,
    code: "authorized_submission_required",
    message: "This application is outside the employer organization.",
  };
  return hasAuthorizedSubmission(application, repositories) ? { allowed: true } : {
    allowed: false,
    code: "authorized_submission_required",
    message: "Candidate details are available only after explicit authorized submission for this job.",
  };
}

function employerMatchesOrganization(session: AuthSession, employerId: string, repositories?: DemoRepositories): boolean {
  if (session.mode !== "provider") return true;
  const employer = repositories?.employers.get(employerId);
  return Boolean(session.actor.organizationId && employer?.organizationId && employer.organizationId === session.actor.organizationId);
}

export function canEmployerAccessEmployer(session: AuthSession | null, employerId: string, repositories: DemoRepositories): boolean {
  if (!session || session.actor.role !== "employer" || session.actor.employerId !== employerId) return false;
  return employerMatchesOrganization(session, employerId, repositories);
}

/** Demo seed records carry no organization id, so teammates in one agency are matched through the recruiter's agency. */
function sameDemoAgency(session: AuthSession, recruiterId: string | undefined, repositories?: DemoRepositories): boolean {
  if (!recruiterId || !session.actor.recruiterId) return false;
  const me = repositories?.recruiters.get(session.actor.recruiterId);
  const owner = repositories?.recruiters.get(recruiterId);
  return Boolean(me?.agencyId && owner?.agencyId && me.agencyId === owner.agencyId);
}

function recruiterAgencyMatches(session: AuthSession, recruiterId: string | undefined, repositories?: DemoRepositories): boolean {
  const actor = session.actor.recruiterId ? repositories?.recruiters.get(session.actor.recruiterId) : undefined;
  if (session.mode === "provider" && (!session.actor.organizationId || !actor?.organizationId || actor.organizationId !== session.actor.organizationId)) return false;
  if (!recruiterId) return true;
  if (!session.actor.recruiterId) return false;
  if (recruiterId === session.actor.recruiterId) return true;
  const owner = repositories?.recruiters.get(recruiterId);
  return Boolean(actor?.agencyId && owner?.agencyId && actor.agencyId === owner.agencyId && actor.organizationId && owner.organizationId === actor.organizationId);
}

export function canEmployerAccessJob(session: AuthSession | null, job: JobPosting, repositories?: DemoRepositories): boolean {
  if (!session || session.actor.role !== "employer" || !job.employerId || job.employerId !== session.actor.employerId) return false;
  if (session.mode === "provider") return Boolean(employerMatchesOrganization(session, job.employerId, repositories) && session.actor.organizationId && job.organizationId && job.organizationId === session.actor.organizationId);
  return !job.organizationId || !session.actor.organizationId || job.organizationId === session.actor.organizationId;
}

export function canEmployerAccessJobOrder(session: AuthSession | null, order: JobOrder, repositories?: DemoRepositories): boolean {
  if (!session || session.actor.role !== "employer" || order.employerId !== session.actor.employerId) return false;
  if (session.mode === "provider") return Boolean(employerMatchesOrganization(session, order.employerId, repositories) && session.actor.organizationId && order.organizationId && order.organizationId === session.actor.organizationId);
  return !order.organizationId || !session.actor.organizationId || order.organizationId === session.actor.organizationId;
}

export function canRecruiterAccessJob(session: AuthSession | null, job: JobPosting, repositories?: DemoRepositories): boolean {
  if (!session || session.actor.role !== "recruiter") return false;
  if (session.mode === "provider") return Boolean(session.actor.organizationId && job.organizationId && job.organizationId === session.actor.organizationId && recruiterAgencyMatches(session, job.recruiterId, repositories));
  if (job.organizationId && session.actor.organizationId) return job.organizationId === session.actor.organizationId;
  return Boolean(job.recruiterId && (job.recruiterId === session.actor.recruiterId || sameDemoAgency(session, job.recruiterId, repositories)));
}

export function canRecruiterAccessJobOrder(session: AuthSession | null, order: JobOrder, repositories?: DemoRepositories): boolean {
  if (!session || session.actor.role !== "recruiter") return false;
  if (session.mode === "provider") return Boolean(session.actor.organizationId && order.organizationId && order.organizationId === session.actor.organizationId && recruiterAgencyMatches(session, order.recruiterId, repositories));
  if (order.organizationId && session.actor.organizationId) return order.organizationId === session.actor.organizationId;
  return Boolean(order.recruiterId && (order.recruiterId === session.actor.recruiterId || sameDemoAgency(session, order.recruiterId, repositories)));
}

export function canRecruiterAccessApplication(session: AuthSession | null, application: Application, repositories: DemoRepositories): boolean {
  if (!session || session.actor.role !== "recruiter") return false;
  const job = repositories.jobs.get(application.jobId);
  if (session.mode === "provider") return Boolean(session.actor.organizationId && application.organizationId && job?.organizationId && application.organizationId === session.actor.organizationId && job.organizationId === session.actor.organizationId && application.organizationId === job.organizationId && recruiterAgencyMatches(session, application.ownerId, repositories) && recruiterAgencyMatches(session, job.recruiterId, repositories));
  if (application.organizationId && session.actor.organizationId && application.organizationId === session.actor.organizationId) return Boolean(job && (!job.organizationId || job.organizationId === session.actor.organizationId));
  return application.ownerId === session.actor.recruiterId || sameDemoAgency(session, application.ownerId, repositories) || Boolean(job && canRecruiterAccessJob(session, job, repositories));
}

export function authErrorResponse(decision: AccessDecision): { status: 401 | 403; body: { error: string; code: string } } {
  return {
    status: decision.code === "authentication_required" ? 401 : 403,
    body: { error: decision.message ?? "Access denied", code: decision.code ?? "access_denied" },
  };
}
