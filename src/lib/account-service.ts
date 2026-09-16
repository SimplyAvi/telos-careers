import { randomUUID } from "node:crypto";
import { getRuntimeConfigStatus } from "@/lib/runtime-config";
import { isValidEmail } from "@/lib/validation";
import type {
  AccountType,
  AuthAccount,
  AuthEvent,
  AuthRole,
  AuthSession,
  AuthSessionRecord,
  AuthUser,
  Organization,
  OrganizationInvitation,
  OrganizationMembership,
  OrganizationRole,
  OrganizationType,
  VerificationRequest,
} from "@/types/domain";
import type { DemoRepositories } from "@/lib/repositories";

export interface AccountServiceError {
  code: "invalid_email" | "duplicate_email" | "organization_not_found" | "organization_access_denied" | "duplicate_invitation" | "member_exists" | "provider_not_configured";
  message: string;
  status: 400 | 403 | 404 | 409 | 503;
}

export interface IdentityResult {
  user: AuthUser;
  authAccount: AuthAccount;
  session: AuthSessionRecord;
  verification: VerificationRequest;
  organization?: Organization;
  membership?: OrganizationMembership;
}

export interface IdentityInput {
  displayName: string;
  email: string;
  type: AccountType;
  role: Exclude<AuthRole, "admin">;
  candidateId?: string;
  employerId?: string;
  recruiterId?: string;
  organization?: {
    type: OrganizationType;
    name: string;
    hiringIntent?: string;
    recruitingFocus?: string;
    geography?: string;
  };
  mode: "demo" | "provider";
}

function suffix(): string {
  return randomUUID().replaceAll("-", "").slice(0, 24);
}

function now(): string {
  return new Date().toISOString();
}

export function normalizeIdentityEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function identityEmailTaken(repositories: DemoRepositories, email: string): boolean {
  const normalized = normalizeIdentityEmail(email);
  return repositories.authUsers.list().some((user) => normalizeIdentityEmail(user.email) === normalized);
}

export function recordAuthEvent(repositories: DemoRepositories, input: Omit<AuthEvent, "id" | "occurredAt">): AuthEvent {
  const record: AuthEvent = { ...input, id: `auth-event-${suffix()}`, occurredAt: now() };
  repositories.authEvents.save(record);
  return record;
}

export function provisionIdentity(repositories: DemoRepositories, input: IdentityInput): IdentityResult | AccountServiceError {
  const email = normalizeIdentityEmail(input.email);
  if (!isValidEmail(email)) {
    recordAuthEvent(repositories, {
      type: input.organization ? "organization-created" : "sign-up",
      outcome: "failed",
      metadata: { reason: "invalid_email", validation: "email", accountType: input.type, organizationType: input.organization?.type ?? "candidate" },
    });
    return { code: "invalid_email", message: "Enter a valid email address.", status: 400 };
  }
  if (identityEmailTaken(repositories, email)) {
    recordAuthEvent(repositories, {
      type: input.organization ? "organization-created" : "sign-up",
      outcome: "failed",
      metadata: { reason: "duplicate_email", accountType: input.type, organizationType: input.organization?.type ?? "candidate" },
    });
    return { code: "duplicate_email", message: "That email is already linked to a Telos account.", status: 409 };
  }
  const createdAt = now();
  const userId = `user-${suffix()}`;
  const user: AuthUser = {
    id: userId,
    displayName: input.displayName,
    email,
    emailVerificationStatus: input.mode === "demo" ? "pending" : "not-configured",
    credentialMode: input.mode === "demo" ? "demo-placeholder" : "provider-managed",
    ...(input.candidateId ? { candidateId: input.candidateId } : {}),
    ...(input.employerId ? { employerId: input.employerId } : {}),
    ...(input.recruiterId ? { recruiterId: input.recruiterId } : {}),
    createdAt,
    updatedAt: createdAt,
  };
  repositories.authUsers.save(user);

  let organization: Organization | undefined;
  let membership: OrganizationMembership | undefined;
  let organizationId: string | undefined;
  if (input.organization) {
    organizationId = `org-${suffix()}`;
    organization = {
      id: organizationId,
      type: input.organization.type,
      name: input.organization.name,
      ownerUserId: userId,
      ...(input.organization.hiringIntent ? { hiringIntent: input.organization.hiringIntent } : {}),
      ...(input.organization.recruitingFocus ? { recruitingFocus: input.organization.recruitingFocus } : {}),
      ...(input.organization.geography ? { geography: input.organization.geography } : {}),
      createdAt,
      updatedAt: createdAt,
    };
    repositories.organizations.save(organization);
    membership = { id: `membership-${suffix()}`, organizationId, userId, role: "owner", status: "active", createdAt };
    repositories.organizationMemberships.save(membership);
  }

  const authAccount: AuthAccount = {
    id: `auth-account-${suffix()}`,
    userId,
    type: input.type,
    provider: input.mode === "demo" ? "demo" : "provider-required",
    ...(organizationId ? { organizationId } : {}),
    createdAt,
  };
  repositories.authAccounts.save(authAccount);
  const session: AuthSessionRecord = { id: `session-${suffix()}`, userId, ...(organizationId ? { organizationId } : {}), role: input.role, ...(membership ? { organizationRole: membership.role } : {}), mode: input.mode === "demo" ? "demo" : "provider", createdAt, expiresAt: new Date(Date.parse(createdAt) + 30 * 24 * 60 * 60 * 1000).toISOString() };
  repositories.authSessions.save(session);
  const verification: VerificationRequest = {
    id: `verification-${suffix()}`,
    userId,
    email,
    status: input.mode === "demo" ? "pending" : "not-configured",
    delivery: input.mode === "demo" ? "simulated" : "not-configured",
    requestedAt: createdAt,
    expiresAt: new Date(Date.parse(createdAt) + 24 * 60 * 60 * 1000).toISOString(),
  };
  repositories.verificationRequests.save(verification);
  recordAuthEvent(repositories, { type: input.organization ? "organization-created" : "sign-up", userId, ...(organizationId ? { organizationId } : {}), outcome: "success", metadata: { accountType: input.type, organizationType: input.organization?.type ?? "candidate", verification: verification.status } });
  recordAuthEvent(repositories, { type: "verification-requested", userId, outcome: verification.status === "not-configured" ? "not-configured" : "success", metadata: { delivery: verification.delivery, status: verification.status } });
  return { user, authAccount, session, verification, ...(organization ? { organization } : {}), ...(membership ? { membership } : {}) };
}

export function createOrganizationInvitation(repositories: DemoRepositories, input: { organizationId: string; email: string; role: Exclude<OrganizationRole, "owner">; invitedByUserId: string; mode: "demo" | "provider" }): OrganizationInvitation | AccountServiceError {
  const email = normalizeIdentityEmail(input.email);
  if (!isValidEmail(email)) {
    recordAuthEvent(repositories, { type: "invitation-created", userId: input.invitedByUserId, organizationId: input.organizationId, outcome: "failed", metadata: { reason: "invalid_email", validation: "email", action: "invitation-created", role: input.role } });
    return { code: "invalid_email", message: "Enter a valid invitation email address.", status: 400 };
  }
  if (!repositories.organizations.get(input.organizationId)) {
    recordAuthEvent(repositories, { type: "access-denied", userId: input.invitedByUserId, organizationId: input.organizationId, outcome: "failed", metadata: { reason: "organization_not_found", action: "invitation-created", role: input.role } });
    return { code: "organization_not_found", message: "That organization could not be found.", status: 404 };
  }
  const inviterMembership = repositories.organizationMemberships.list().find((membership) => membership.organizationId === input.organizationId && membership.userId === input.invitedByUserId && membership.status === "active");
  if (!inviterMembership || !["owner", "admin"].includes(inviterMembership.role)) {
    recordAuthEvent(repositories, { type: "access-denied", userId: input.invitedByUserId, organizationId: input.organizationId, outcome: "failed", metadata: { reason: "membership_required", action: "invitation-created", role: input.role } });
    return { code: "organization_access_denied", message: "Only organization owners and admins can invite teammates.", status: 403 };
  }
  if (repositories.organizationInvitations.list().some((invitation) => invitation.organizationId === input.organizationId && invitation.email === email && invitation.status === "pending")) {
    recordAuthEvent(repositories, { type: "invitation-created", userId: input.invitedByUserId, organizationId: input.organizationId, outcome: "failed", metadata: { reason: "duplicate_invitation", role: input.role } });
    return { code: "duplicate_invitation", message: "A pending invitation already exists for that email.", status: 409 };
  }
  const invitedUser = repositories.authUsers.list().find((user) => normalizeIdentityEmail(user.email) === email);
  if (invitedUser && repositories.organizationMemberships.list().some((membership) => membership.organizationId === input.organizationId && membership.userId === invitedUser.id && membership.status === "active")) {
    recordAuthEvent(repositories, { type: "invitation-created", userId: input.invitedByUserId, organizationId: input.organizationId, outcome: "failed", metadata: { reason: "member_exists", role: input.role } });
    return { code: "member_exists", message: "That user is already an active organization member.", status: 409 };
  }
  const createdAt = now();
  const invitation: OrganizationInvitation = { id: `invitation-${suffix()}`, organizationId: input.organizationId, email, role: input.role, invitedByUserId: input.invitedByUserId, status: "pending", delivery: input.mode === "demo" ? "simulated" : "not-configured", createdAt, expiresAt: new Date(Date.parse(createdAt) + 7 * 24 * 60 * 60 * 1000).toISOString() };
  repositories.organizationInvitations.save(invitation);
  recordAuthEvent(repositories, { type: "invitation-created", userId: input.invitedByUserId, organizationId: input.organizationId, outcome: invitation.delivery === "not-configured" ? "not-configured" : "success", metadata: { role: invitation.role, delivery: invitation.delivery } });
  return invitation;
}

export function createOrganizationForUser(repositories: DemoRepositories, input: { userId: string; type: OrganizationType; name: string; hiringIntent?: string; recruitingFocus?: string; geography?: string; mode: "demo" | "provider" }): { organization: Organization; membership: OrganizationMembership; authAccount: AuthAccount } | AccountServiceError {
  const user = repositories.authUsers.get(input.userId);
  if (!user) return { code: "organization_access_denied", message: "The signed-in account could not be resolved.", status: 403 };
  const createdAt = now();
  const organization: Organization = { id: `org-${suffix()}`, type: input.type, name: input.name, ownerUserId: input.userId, ...(input.hiringIntent ? { hiringIntent: input.hiringIntent } : {}), ...(input.recruitingFocus ? { recruitingFocus: input.recruitingFocus } : {}), ...(input.geography ? { geography: input.geography } : {}), createdAt, updatedAt: createdAt };
  const membership: OrganizationMembership = { id: `membership-${suffix()}`, organizationId: organization.id, userId: input.userId, role: "owner", status: "active", createdAt };
  const authAccount: AuthAccount = { id: `auth-account-${suffix()}`, userId: input.userId, type: "organization", organizationId: organization.id, provider: input.mode === "demo" ? "demo" : "provider-required", createdAt };
  repositories.organizations.save(organization);
  repositories.organizationMemberships.save(membership);
  repositories.authAccounts.save(authAccount);
  recordAuthEvent(repositories, { type: "organization-created", userId: input.userId, organizationId: organization.id, outcome: input.mode === "demo" ? "success" : "not-configured", metadata: { organizationType: input.type, role: membership.role } });
  return { organization, membership, authAccount };
}

export function requestVerification(repositories: DemoRepositories, userId: string, mode: "demo" | "provider"): VerificationRequest | AccountServiceError {
  const user = repositories.authUsers.get(userId);
  if (!user) return { code: "organization_access_denied", message: "The signed-in account could not be resolved.", status: 403 };
  const requestedAt = now();
  const verification: VerificationRequest = { id: `verification-${suffix()}`, userId, email: user.email, status: mode === "demo" ? "pending" : "not-configured", delivery: mode === "demo" ? "simulated" : "not-configured", requestedAt, expiresAt: new Date(Date.parse(requestedAt) + 24 * 60 * 60 * 1000).toISOString() };
  repositories.verificationRequests.save(verification);
  repositories.authUsers.save({ ...user, emailVerificationStatus: verification.status, updatedAt: requestedAt });
  recordAuthEvent(repositories, { type: "verification-requested", userId, outcome: verification.status === "not-configured" ? "not-configured" : "success", metadata: { delivery: verification.delivery, status: verification.status } });
  return verification;
}

export function organizationMembershipFor(repositories: DemoRepositories, userId: string | undefined, organizationId: string | undefined): OrganizationMembership | undefined {
  if (!userId || !organizationId) return undefined;
  return repositories.organizationMemberships.list().find((membership) => membership.userId === userId && membership.organizationId === organizationId && membership.status === "active");
}

export function canAccessOrganization(repositories: DemoRepositories, session: AuthSession | null, organizationId: string, roles: OrganizationRole[] = ["owner", "admin", "member"]): boolean {
  return Boolean(session && session.actor.organizationId === organizationId && organizationMembershipFor(repositories, session.actor.userId ?? session.actor.id, organizationId) && roles.includes(organizationMembershipFor(repositories, session.actor.userId ?? session.actor.id, organizationId)!.role));
}

export function authReadiness(environment: Readonly<Record<string, string | undefined>> = process.env) {
  const status = getRuntimeConfigStatus(environment).auth;
  return {
    mode: status.demoOnly ? "demo" as const : "provider" as const,
    configured: status.configured && status.state !== "missing-credentials",
    state: status.state,
    message: status.demoOnly ? "Demo personas and simulated verification are active. No production credentials are used." : status.state === "unimplemented" ? "An auth provider is configured, but the provider adapter is not implemented in this build." : "Production authentication is not configured; live sign-in is unavailable.",
  };
}

export function isAccountServiceError(value: unknown): value is AccountServiceError {
  return Boolean(value && typeof value === "object" && "code" in value && "status" in value);
}
