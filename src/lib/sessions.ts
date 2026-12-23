import type { AuthActor, AuthRole, AuthSession, AuthSessionRecord, AuthUser, OrganizationMembership } from "@/types/domain";
import type { DemoRepositories } from "@/lib/repositories";
import { digestToken, matchTotp, newOpaqueToken, totpCode, totpStep, verifyPassword } from "@/lib/credentials";
import { recordAuthEvent, normalizeIdentityEmail } from "@/lib/account-service";

export const SESSION_COOKIE = "telos_session";
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const MAX_FAILED_SIGN_INS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
const SERVICE_KEY_PREFIX = "telos_svc";
const SESSION_TOKEN_PREFIX = "telos_sess";

export type SignInFailure = { ok: false; code: "invalid_credentials" | "account_locked" | "one_time_code_required" | "one_time_code_invalid"; status: 401 | 423; retryAfterSeconds?: number; demoCode?: string };
export type SignInSuccess = { ok: true; token: string; session: AuthSession; expiresAt: string };

/** Session secrets are only ever held by the browser; the store keeps the SHA-256 digest as the record id. */
function sessionRecordId(token: string): string {
  return digestToken(token);
}

function activeMemberships(repositories: DemoRepositories, userId: string): OrganizationMembership[] {
  return repositories.organizationMemberships.list().filter((item) => item.userId === userId && item.status === "active");
}

function actorFor(repositories: DemoRepositories, user: AuthUser, role: AuthRole, membership?: OrganizationMembership): AuthActor {
  const base = { displayName: user.displayName, role, userId: user.id } as const;
  if (role === "candidate") return { ...base, id: user.candidateId ?? user.id, ...(user.candidateId ? { candidateId: user.candidateId } : {}) };
  if (role === "employer" && membership) {
    const employer = repositories.employers.list().find((item) => item.organizationId === membership.organizationId);
    return { ...base, id: user.employerId ?? employer?.id ?? user.id, ...(user.employerId ?? employer?.id ? { employerId: user.employerId ?? employer?.id } : {}), organizationId: membership.organizationId, organizationRole: membership.role };
  }
  if (role === "recruiter" && membership) {
    const recruiterId = user.recruiterId ?? repositories.recruiters.list().find((item) => item.organizationId === membership.organizationId)?.id;
    return { ...base, id: recruiterId ?? user.id, ...(recruiterId ? { recruiterId } : {}), organizationId: membership.organizationId, organizationRole: membership.role };
  }
  return { ...base, id: user.id };
}

/** Role is derived from stored facts (platform role, candidate link, active membership), never from the request. */
export function resolveRole(repositories: DemoRepositories, user: AuthUser, organizationId?: string): { role: AuthRole; membership?: OrganizationMembership } | undefined {
  if (user.platformRole) return { role: user.platformRole };
  if (user.candidateId) return { role: "candidate" };
  const memberships = activeMemberships(repositories, user.id);
  const membership = organizationId ? memberships.find((item) => item.organizationId === organizationId) : memberships[0];
  const organization = membership ? repositories.organizations.get(membership.organizationId) : undefined;
  if (!membership || !organization) return undefined;
  return { role: organization.type, membership };
}

function sessionFor(repositories: DemoRepositories, user: AuthUser, role: AuthRole, membership: OrganizationMembership | undefined, persona: string): AuthSession {
  /** In-memory demo data predates organization ids, so its checks stay lenient; a live store enforces them strictly. */
  return { mode: repositories.authMode === "live" ? "provider" : "demo", persona, actor: actorFor(repositories, user, role, membership) };
}

/**
 * `exposeDemoCode` simulates delivery of the admin one-time code for local runs by returning it to the caller;
 * a production runtime never sets it and the code comes from the admin's authenticator.
 */
export async function signIn(repositories: DemoRepositories, input: { email: string; password: string; code?: string }, options: { exposeDemoCode?: boolean } = {}): Promise<SignInFailure | SignInSuccess> {
  const email = normalizeIdentityEmail(input.email);
  const found = repositories.authUsers.list().find((item) => normalizeIdentityEmail(item.email) === email);
  const lockedFailure = (user: AuthUser, nowMs: number): SignInFailure | undefined => {
    if (!user.lockedUntil || Date.parse(user.lockedUntil) <= nowMs) return undefined;
    recordAuthEvent(repositories, { type: "sign-in-locked", userId: user.id, outcome: "blocked", metadata: { reason: "account_locked" } });
    return { ok: false, code: "account_locked", status: 423, retryAfterSeconds: Math.ceil((Date.parse(user.lockedUntil) - nowMs) / 1000) };
  };
  const earlyLock = found ? lockedFailure(found, Date.now()) : undefined;
  if (earlyLock) return earlyLock;
  const passwordOk = await verifyPassword(input.password, found?.passwordHash);
  // Parallel guesses all pass the check above, so the record is re-read after the slow hash before counting or locking.
  const user = found ? (repositories.authUsers.get(found.id) ?? found) : undefined;
  const nowMs = Date.now();
  const lateLock = user ? lockedFailure(user, nowMs) : undefined;
  if (lateLock) return lateLock;
  const resolved = user && passwordOk && user.platformRole !== "service" ? resolveRole(repositories, user) : undefined;
  const fail = (code: "invalid_credentials" | "one_time_code_invalid" = "invalid_credentials", demoCode?: string): SignInFailure => {
    if (user) {
      const failures = (user.failedSignIns ?? 0) + 1;
      const locked = failures >= MAX_FAILED_SIGN_INS;
      repositories.authUsers.save({ ...user, failedSignIns: locked ? 0 : failures, ...(locked ? { lockedUntil: new Date(nowMs + LOCKOUT_MS).toISOString() } : {}), updatedAt: new Date(nowMs).toISOString() });
    }
    recordAuthEvent(repositories, { type: "sign-in", ...(user ? { userId: user.id } : {}), outcome: "failed", metadata: { reason: code } });
    return { ok: false, code, status: 401, ...(demoCode ? { demoCode } : {}) };
  };
  if (!user || !passwordOk || !resolved) return fail();
  let totpLastStep = user.totpLastStep;
  if (resolved.role === "admin") {
    // Platform admins need a second factor; an admin without an enrolled secret cannot sign in.
    if (!user.totpSecret) return fail();
    // The demo shows only a code the server would accept now: the current step, or the next one once the current one is spent.
    const demoStep = Math.max(totpStep(nowMs), (user.totpLastStep ?? -1) + 1);
    const demoCode = options.exposeDemoCode && demoStep <= totpStep(nowMs) + 1 ? totpCode(user.totpSecret, demoStep) : undefined;
    if (!input.code) return { ok: false, code: "one_time_code_required", status: 401, ...(demoCode ? { demoCode } : {}) };
    const step = matchTotp(user.totpSecret, input.code, nowMs);
    // The password was already proven, so a distinct message reveals nothing new; the failure still counts toward the lockout.
    if (step === undefined || (user.totpLastStep !== undefined && step <= user.totpLastStep)) return fail("one_time_code_invalid", demoCode);
    totpLastStep = step;
  }
  repositories.authUsers.save({ ...user, failedSignIns: 0, ...(totpLastStep !== undefined ? { totpLastStep } : {}), updatedAt: new Date(nowMs).toISOString() });
  return issueSession(repositories, user, resolved.role, resolved.membership);
}

/** Creates a session for a user whose identity was just proven (password check or account creation). */
export function issueSession(repositories: DemoRepositories, user: AuthUser, role: AuthRole, membership?: OrganizationMembership): SignInSuccess {
  const token = newOpaqueToken(SESSION_TOKEN_PREFIX);
  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + SESSION_TTL_MS).toISOString();
  const record: AuthSessionRecord = {
    id: sessionRecordId(token), userId: user.id, role, mode: repositories.authMode === "live" ? "provider" : "demo", createdAt, expiresAt,
    ...(membership ? { organizationId: membership.organizationId, organizationRole: membership.role } : {}),
  };
  repositories.authSessions.save(record);
  recordAuthEvent(repositories, { type: "sign-in", userId: user.id, ...(record.organizationId ? { organizationId: record.organizationId } : {}), outcome: "success", metadata: { role } });
  return { ok: true, token, expiresAt, session: sessionFor(repositories, user, role, membership, "session") };
}

export function signOut(repositories: DemoRepositories, token: string | undefined): void {
  if (!token) return;
  const record = repositories.authSessions.get(sessionRecordId(token));
  if (!record) return;
  repositories.authSessions.save({ ...record, expiresAt: new Date(Date.now() - 1000).toISOString() });
  recordAuthEvent(repositories, { type: "sign-out", userId: record.userId, outcome: "success", metadata: { role: record.role } });
}

function readCookie(request: Request, name: string): string | undefined {
  const raw = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw.slice(name.length + 1));
  } catch {
    return undefined;
  }
}

export function sessionTokenFromRequest(request: Request): string | undefined {
  return readCookie(request, SESSION_COOKIE);
}

export type CredentialSource = "session" | "api-key";

export function authenticateRequest(request: Request, repositories: DemoRepositories): { session: AuthSession; source: CredentialSource } | null {
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (bearer?.startsWith(`${SERVICE_KEY_PREFIX}_`)) {
    const digest = digestToken(bearer);
    const user = repositories.authUsers.list().find((item) => item.platformRole === "service" && item.apiKeyHash === digest);
    return user ? { session: sessionFor(repositories, user, "service", undefined, "api-key"), source: "api-key" } : null;
  }
  const token = sessionTokenFromRequest(request);
  if (!token?.startsWith(`${SESSION_TOKEN_PREFIX}_`)) return null;
  const record = repositories.authSessions.get(sessionRecordId(token));
  if (!record || Date.parse(record.expiresAt) <= Date.now()) return null;
  const user = repositories.authUsers.get(record.userId);
  if (!user) return null;
  const resolved = resolveRole(repositories, user, record.organizationId);
  // Role and membership are re-read on every request, so removing a member or changing a role takes effect at once.
  if (!resolved || resolved.role !== record.role) return null;
  return { session: sessionFor(repositories, user, resolved.role, resolved.membership, "session"), source: "session" };
}

export function createServiceAccount(repositories: DemoRepositories, input: { id: string; displayName: string; email: string }): { user: AuthUser; apiKey: string } {
  const apiKey = newOpaqueToken(SERVICE_KEY_PREFIX);
  const at = new Date().toISOString();
  const user: AuthUser = { id: input.id, displayName: input.displayName, email: input.email, emailVerificationStatus: "verified", credentialMode: "provider-managed", platformRole: "service", apiKeyHash: digestToken(apiKey), createdAt: at, updatedAt: at };
  repositories.authUsers.save(user);
  return { user, apiKey };
}

export function sessionCookie(token: string, expiresAt: string, secure: boolean): string {
  const maxAge = Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export function clearedSessionCookie(secure: boolean): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function isSecureContext(request: Request): boolean {
  return new URL(request.url).protocol === "https:" || process.env.NODE_ENV === "production";
}
