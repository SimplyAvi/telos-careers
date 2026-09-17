import type { Application, AuthSession, AuthRole, CandidateProfile, JobOrder, JobPosting } from "@/types/domain";
import type { DemoRepositories } from "@/lib/repositories";
import { DEMO_PERSONA_COOKIE, DEMO_PERSONA_HEADER, LIVE_SESSION_HEADER } from "@/lib/auth-shared";

export { DEMO_PERSONA_HEADER } from "@/lib/auth-shared";
export { LIVE_SESSION_HEADER } from "@/lib/auth-shared";

export interface AuthProvider {
  getSession(request: Request, repositories: DemoRepositories): AuthSession | null;
}

export interface AccessDecision {
  allowed: boolean;
  code?: "authentication_required" | "candidate_ownership_required" | "role_required" | "authorized_submission_required";
  message?: string;
}

const roleLabels: Record<AuthRole, string> = {
  candidate: "Candidate",
  recruiter: "Recruiter",
  admin: "Admin",
  employer: "Employer",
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

function liveSessionFromHeader(request: Request, repositories: DemoRepositories): AuthSession | null {
  const sessionId = (request.headers.get(LIVE_SESSION_HEADER) ?? request.headers.get("x-telos-live-session"))?.trim();
  if (!sessionId) return null;
  const read = <T>(operation: () => T | undefined): T | undefined => repositories.authMode === "live" ? operation() : safeGet(operation);
  const session = read(() => repositories.authSessions.get(sessionId));
  if (!session || Date.parse(session.expiresAt) <= Date.now()) return null;
  const user = read(() => repositories.authUsers.get(session.userId));
  if (!user) return null;
  const membership = session.organizationId ? read(() => repositories.organizationMemberships.list().find((item) => item.organizationId === session.organizationId && item.userId === user.id && item.status === "active")) : undefined;
  if (session.organizationId && !membership) return null;
  return {
    mode: "provider",
    persona: "live-session",
    actor: {
      id: user.candidateId ?? user.id,
      displayName: user.displayName,
      role: session.role,
      ...(user.candidateId ? { candidateId: user.candidateId } : {}),
      ...(user.employerId ? { employerId: user.employerId } : {}),
      ...(user.recruiterId ? { recruiterId: user.recruiterId } : {}),
      userId: user.id,
      ...(session.organizationId ? { organizationId: session.organizationId } : {}),
      ...(membership?.role ?? session.organizationRole ? { organizationRole: membership?.role ?? session.organizationRole } : {}),
    },
  };
}

/** Production integration seam. A real provider should validate a session before returning an actor. */
export function getAuthSession(request: Request, repositories: DemoRepositories, provider: AuthProvider = demoAuthProvider): AuthSession | null {
  const liveSession = liveSessionFromHeader(request, repositories);
  if (repositories.authMode === "live") return liveSession;
  return liveSession ?? provider.getSession(request, repositories);
}

export function roleLabel(role: AuthRole): string {
  return roleLabels[role];
}

export function requireSession(session: AuthSession | null): AccessDecision {
  return session ? { allowed: true } : {
    allowed: false,
    code: "authentication_required",
    message: "Choose a valid demo persona to continue. Production authentication is not enabled in this environment.",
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

export function canReadCandidate(session: AuthSession | null, candidateId: string): AccessDecision {
  const authenticated = requireSession(session);
  if (!authenticated.allowed) return authenticated;
  if (["recruiter", "admin"].includes(session!.actor.role)) return { allowed: true };
  return requireCandidateOwnership(session, candidateId);
}

export function isRecruiterWorkflow(session: AuthSession | null): AccessDecision {
  return requireRole(session, ["recruiter", "admin"]);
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
  return Boolean(job.recruiterId && job.recruiterId === session.actor.recruiterId);
}

export function canRecruiterAccessJobOrder(session: AuthSession | null, order: JobOrder, repositories?: DemoRepositories): boolean {
  if (!session || session.actor.role !== "recruiter") return false;
  if (session.mode === "provider") return Boolean(session.actor.organizationId && order.organizationId && order.organizationId === session.actor.organizationId && recruiterAgencyMatches(session, order.recruiterId, repositories));
  if (order.organizationId && session.actor.organizationId) return order.organizationId === session.actor.organizationId;
  return Boolean(order.recruiterId && order.recruiterId === session.actor.recruiterId);
}

export function canRecruiterAccessApplication(session: AuthSession | null, application: Application, repositories: DemoRepositories): boolean {
  if (!session || session.actor.role !== "recruiter") return false;
  const job = repositories.jobs.get(application.jobId);
  if (session.mode === "provider") return Boolean(session.actor.organizationId && application.organizationId && job?.organizationId && application.organizationId === session.actor.organizationId && job.organizationId === session.actor.organizationId && application.organizationId === job.organizationId && recruiterAgencyMatches(session, application.ownerId, repositories) && recruiterAgencyMatches(session, job.recruiterId, repositories));
  if (application.organizationId && session.actor.organizationId && application.organizationId === session.actor.organizationId) return Boolean(job && (!job.organizationId || job.organizationId === session.actor.organizationId));
  return application.ownerId === session.actor.recruiterId || Boolean(job && canRecruiterAccessJob(session, job));
}

export function authErrorResponse(decision: AccessDecision): { status: 401 | 403; body: { error: string; code: string } } {
  return {
    status: decision.code === "authentication_required" ? 401 : 403,
    body: { error: decision.message ?? "Access denied", code: decision.code ?? "access_denied" },
  };
}
