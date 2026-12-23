import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { onboardingRequestSchema } from "@/lib/contracts";
import { getRepositoryBackend, repositoryErrorResponse, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { getAuthSession, authErrorResponse, requireSession } from "@/lib/auth";
import { hashPassword, passwordPolicyError } from "@/lib/credentials";
import { guarded } from "@/lib/route-guard";
import { isSecureContext, issueSession, resolveRole, sessionCookie } from "@/lib/sessions";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";
import { isAccountServiceError, provisionIdentity, recordAuthEvent } from "@/lib/account-service";
import type { DemoAccount, Employer, Recruiter } from "@/types/domain";

const safeAccount = (account: DemoAccount) => ({
  id: account.id,
  persona: account.persona,
  role: account.role,
  displayName: account.displayName,
  initials: account.initials,
  source: account.source,
});

function initialsFor(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? `${parts[0]![0]}${parts.at(-1)![0]}` : value.slice(0, 2)).toUpperCase();
}

function reservedIdentityEmails(repositories: Parameters<typeof recordActivityEvent>[0]): Set<string> {
  return new Set([
    ...repositories.demoAccounts.list().flatMap((account) => account.email ? [account.email] : []),
    ...repositories.authUsers.list().map((user) => user.email),
    ...repositories.candidates.list().flatMap((candidate) => candidate.email ? [candidate.email] : []),
    ...repositories.employers.list().flatMap((employer) => employer.workEmail ? [employer.workEmail] : []),
    ...repositories.recruiters.list().map((recruiter) => recruiter.email),
  ].map((value) => value.trim().toLowerCase()));
}

function onboardingFailure(repositories: Parameters<typeof recordActivityEvent>[0], session: ReturnType<typeof getAuthSession>, message = "Check the highlighted account details and try again.", nextAction = "Review the account details and submit again.") {
  const scope = session?.actor.role === "candidate" && session.actor.candidateId
    ? { candidateId: session.actor.candidateId }
    : session?.actor.role === "employer" && session.actor.employerId
      ? { employerId: session.actor.employerId }
      : session?.actor.role === "recruiter" && session.actor.recruiterId
        ? { recruiterId: session.actor.recruiterId }
        : undefined;
  if (session && scope) {
    recordActivityEvent(repositories, {
      operationId: newActivityOperationId("account-onboarding"),
      actor: { id: session.actor.id, role: session.actor.role },
      audience: [session.actor.role],
      visibility: "workspace",
      scope,
      operation: "account-onboarding",
      status: "failed",
      title: "Account setup needs a quick fix",
      message,
      technicalCode: "account_onboarding_validation",
      retryable: true,
      nextAction,
    });
  }
  recordActivityEvent(repositories, {
    operationId: newActivityOperationId("account-onboarding"),
    audience: ["admin"],
    visibility: "aggregate",
    operation: "account-onboarding",
    status: "failed",
    title: "Account setup needs a quick fix",
    message: "An onboarding attempt needs review.",
    technicalCode: "account_onboarding_validation",
    retryable: true,
    nextAction: "Review aggregate onboarding activity.",
  });
}

async function getOnboarding(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  if (backend.kind !== "demo") return NextResponse.json({
    accounts: [],
    dataMode: backend.config.mode,
    persistence: backend.persistence,
    readiness: {
      mode: "provider-required",
      message: "Live database persistence is available for account records, but the demo account switcher is disabled outside demo mode.",
    },
  });
  const session = getAuthSession(request, backend.repositories);
  const access = requireSession(session);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  // Only the caller's own account is listed: the account list is no longer a persona picker.
  const own = backend.repositories.demoAccounts.list().filter((account) => account.role === session!.actor.role && Boolean(session!.actor.userId) && backend.repositories.authAccounts.get(account.authAccountId ?? "")?.userId === session!.actor.userId);
  return NextResponse.json({ accounts: own.map(safeAccount), dataMode: backend.config.mode, persistence: backend.persistence });
}

async function postOnboarding(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);

  const payload: unknown = await request.json().catch(() => null);
  const parsed = onboardingRequestSchema.safeParse(payload);
  if (!parsed.success) {
    onboardingFailure(backend.repositories, session);
    return NextResponse.json({ error: "Account details are invalid", details: parsed.error.flatten() }, { status: 400 });
  }

  const email = parsed.data.email.toLowerCase();
  const weakPassword = passwordPolicyError(parsed.data.password, email);
  if (weakPassword) return NextResponse.json({ error: "Choose a stronger password", details: { fieldErrors: { password: [weakPassword] } } }, { status: 400 });
  const passwordHash = hashPassword(parsed.data.password);
  if (reservedIdentityEmails(backend.repositories).has(email)) {
    recordAuthEvent(backend.repositories, {
      type: parsed.data.role === "candidate" ? "sign-up" : "organization-created",
      outcome: "failed",
      metadata: {
        reason: "duplicate_email",
        accountType: parsed.data.role === "candidate" ? "candidate" : "organization",
        organizationType: parsed.data.role === "candidate" ? "candidate" : parsed.data.role,
      },
    });
    const duplicateMessage = backend.kind === "demo"
      ? "That demo email is already in use. Choose a different email or select an existing demo account."
      : "That email is already linked to a Telos account. Use a different email or sign in with the configured provider when it is available.";
    onboardingFailure(backend.repositories, session, duplicateMessage, backend.kind === "demo" ? "Use a different email or select an existing demo account." : "Use a different email or wait for production sign-in to be enabled.");
    return NextResponse.json({ error: duplicateMessage }, { status: 409 });
  }

  const createdAt = new Date().toISOString();
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const identityMode = backend.kind === "demo" ? "demo" : "provider";
  let account: DemoAccount | undefined;
  let workspaceLabel = "";
  let identity: ReturnType<typeof provisionIdentity> | undefined;
  let liveEntity: { candidateId?: string; employerId?: string; recruiterId?: string } = {};

  /** The new account is signed in at once; the session secret travels only in the HttpOnly cookie. */
  const withSession = (response: NextResponse): NextResponse => {
    if (!identity || isAccountServiceError(identity)) return response;
    const resolved = resolveRole(backend.repositories, identity.user);
    if (!resolved) return response;
    const started = issueSession(backend.repositories, identity.user, resolved.role, resolved.membership);
    response.headers.append("Set-Cookie", sessionCookie(started.token, started.expiresAt, isSecureContext(request)));
    return response;
  };

  const persistOnboarding = () => {
  if (parsed.data.role === "candidate") {
    const candidateId = `candidate-${suffix}`;
    backend.repositories.candidates.save({
      id: candidateId,
      name: parsed.data.name,
      email,
      location: parsed.data.location,
      targetTitle: parsed.data.targetRoles[0]!,
      targetRoles: parsed.data.targetRoles,
      careerStage: "career-switcher",
      workModes: parsed.data.workModes,
      skills: [],
      salaryTarget: 0,
      notes: "",
    });
    identity = provisionIdentity(backend.repositories, { displayName: parsed.data.name, email, type: "candidate", role: "candidate", passwordHash, candidateId, mode: identityMode });
    if (backend.kind === "demo") account = { id: `account-${suffix}`, persona: `candidate:${candidateId}`, role: "candidate", displayName: parsed.data.name, initials: initialsFor(parsed.data.name), source: "created", createdAt, email, candidateId };
    liveEntity = { candidateId };
    workspaceLabel = "candidate home";
  } else if (parsed.data.role === "employer") {
    const employerId = `employer-${suffix}`;
    const employer: Employer = { id: employerId, name: parsed.data.companyName, industry: "Not specified", location: parsed.data.location, contactName: parsed.data.contactName, status: "active", workEmail: email, hiringNeed: parsed.data.hiringNeed, notes: parsed.data.notes };
    backend.repositories.employers.save(employer);
    const orderId = `order-${suffix}`;
    backend.repositories.jobOrders.save({ id: orderId, employerId, title: parsed.data.hiringNeed, openings: 1, status: "draft" });
    identity = provisionIdentity(backend.repositories, { displayName: parsed.data.contactName, email, type: "organization", role: "employer", passwordHash, employerId, organization: { type: "employer", name: parsed.data.companyName, hiringIntent: parsed.data.hiringNeed, geography: parsed.data.location }, mode: identityMode });
    if (identity && !isAccountServiceError(identity) && identity.organization) {
      backend.repositories.employers.save({ ...employer, organizationId: identity.organization.id });
      backend.repositories.jobOrders.save({ id: orderId, organizationId: identity.organization.id, creatorUserId: identity.user.id, employerId, title: parsed.data.hiringNeed, openings: 1, status: "draft", createdAt, updatedAt: createdAt });
    }
    if (backend.kind === "demo") account = { id: `account-${suffix}`, persona: `employer:${employerId}`, role: "employer", displayName: parsed.data.contactName, initials: initialsFor(parsed.data.contactName), source: "created", createdAt, email, employerId };
    liveEntity = { employerId };
    workspaceLabel = "employer home";
  } else {
    const recruiterId = `recruiter-${suffix}`;
    const agencyId = `agency-${suffix}`;
    const recruiter: Recruiter = { id: recruiterId, name: parsed.data.name, email, agencyId, active: true, focus: parsed.data.focus, geography: parsed.data.geography, connectionNeeds: parsed.data.connectionNeeds, notes: parsed.data.notes };
    backend.repositories.agencies.save({ id: agencyId, name: parsed.data.name, recruiters: [recruiterId], placementFeePercent: 15 });
    backend.repositories.recruiters.save(recruiter);
    identity = provisionIdentity(backend.repositories, { displayName: parsed.data.name, email, type: "organization", role: "recruiter", passwordHash, recruiterId, organization: { type: "recruiter", name: parsed.data.name, recruitingFocus: parsed.data.focus, geography: parsed.data.geography }, mode: identityMode });
    if (identity && !isAccountServiceError(identity) && identity.organization) {
      backend.repositories.agencies.save({ id: agencyId, organizationId: identity.organization.id, name: parsed.data.name, recruiters: [recruiterId], placementFeePercent: 15 });
      backend.repositories.recruiters.save({ ...recruiter, organizationId: identity.organization.id });
    }
    if (backend.kind === "demo") account = { id: `account-${suffix}`, persona: `recruiter:${recruiterId}`, role: "recruiter", displayName: parsed.data.name, initials: initialsFor(parsed.data.name), source: "created", createdAt, email, recruiterId };
    liveEntity = { recruiterId };
    workspaceLabel = "recruiter command center";
  }
  };

  try {
    if (backend.repositories.withTransaction) backend.repositories.withTransaction(() => {
      persistOnboarding();
      if (isAccountServiceError(identity)) throw identity;
    });
    else persistOnboarding();
  } catch (error) {
    if (!isAccountServiceError(error)) throw error;
    identity = error;
  }

  if (!identity) throw new Error("Onboarding identity provisioning did not return a result.");
  if (isAccountServiceError(identity)) {
    onboardingFailure(backend.repositories, session, identity.message, "Use another email and try again.");
    return NextResponse.json({ error: identity.message, code: identity.code }, { status: identity.status });
  }
  if (backend.kind !== "demo") {
    return withSession(NextResponse.json({
      account: {
        id: identity.authAccount.id,
        role: parsed.data.role,
        displayName: identity.user.displayName,
        userId: identity.user.id,
        organizationId: identity.organization?.id,
        candidateId: identity.user.candidateId,
        ...liveEntity,
      },
      workspace: workspaceLabel,
      dataMode: backend.config.mode,
      persistence: backend.persistence,
      auth: {
        mode: "provider",
        role: parsed.data.role,
        credentialMode: identity.user.credentialMode,
        emailVerificationStatus: identity.user.emailVerificationStatus,
        verificationDelivery: identity.verification.delivery,
        organizationId: identity.organization?.id,
        organizationRole: identity.membership?.role,
      },
      readiness: {
        mode: "provider-required",
        message: "Live database records were saved. Production sign-in, secure session delivery, and email delivery still require configured providers.",
      },
    }, { status: 201 }));
  }

  account!.authAccountId = identity.authAccount.id;
  account!.organizationId = identity.organization?.id;

  backend.repositories.demoAccounts.save(account!);
  const scope = account!.role === "candidate" ? { candidateId: account!.candidateId } : account!.role === "employer" ? { employerId: account!.employerId } : { recruiterId: account!.recruiterId };
  recordActivityEvent(backend.repositories, {
    operationId: newActivityOperationId("account-onboarding"),
    actor: { id: account!.id, role: account!.role },
    audience: [account!.role],
    visibility: "workspace",
    scope,
    operation: "account-onboarding",
    status: "success",
    title: "Demo account created",
    message: "Your role-scoped demo workspace is ready.",
    technicalCode: "account_onboarding_saved",
    nextAction: "Continue to your workspace and choose your next step.",
    metadata: { accountType: account!.role, source: account!.source, workspace: workspaceLabel },
  });
  recordActivityEvent(backend.repositories, {
    operationId: newActivityOperationId("account-onboarding"),
    audience: ["admin"],
    visibility: "aggregate",
    operation: "account-onboarding",
    status: "success",
    title: "Demo account onboarding completed",
    message: "A role-scoped demo account was created.",
    technicalCode: "account_onboarding_saved",
    nextAction: "Review aggregate onboarding activity.",
    metadata: { accountType: account!.role, createdCount: 1, result: "created" },
  });

  return withSession(NextResponse.json({ account: safeAccount(account!), demoPersona: account!.persona, workspace: workspaceLabel, dataMode: backend.config.mode, persistence: backend.persistence, auth: { mode: "demo", role: account!.role, credentialMode: identity.user.credentialMode, emailVerificationStatus: identity.user.emailVerificationStatus, verificationDelivery: identity.verification.delivery, organizationId: identity.organization?.id, organizationRole: identity.membership?.role }, readiness: { mode: "demo", message: "Demo account created with a simulated verification state. Production sign-in, email delivery, and durable storage require configured providers." } }, { status: 201 }));
}

async function postOnboardingGuarded(request: Request) {
  try {
    return await postOnboarding(request);
  } catch (error) {
    const unavailable = repositoryErrorResponse(error);
    if (unavailable) return unavailable;
    throw error;
  }
}

export const GET = guarded("GET /api/onboarding", getOnboarding);
export const POST = guarded("POST /api/onboarding", postOnboardingGuarded);
