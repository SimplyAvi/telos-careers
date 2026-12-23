import { beforeEach, describe, expect, it } from "vitest";
import { createOrganizationInvitation, canAccessOrganization, provisionIdentity } from "@/lib/account-service";
import { getAuthSession } from "@/lib/auth";
import { hashPassword } from "@/lib/credentials";

const testPasswordHash = hashPassword("correct-horse-battery");
import { getDemoRepositories, resetDemoRepositories } from "@/lib/demo-store";

describe("production-shaped account service", () => {
  beforeEach(() => resetDemoRepositories());

  it("creates an individual candidate identity with simulated verification", () => {
    const repositories = getDemoRepositories();
    const result = provisionIdentity(repositories, { passwordHash: testPasswordHash, displayName: "Candidate Test", email: "candidate-service@example.test", type: "candidate", role: "candidate", candidateId: "cand-demo", mode: "demo" });
    expect("code" in result).toBe(false);
    if ("code" in result) return;
    expect(result.user.credentialMode).toBe("password");
    expect(result.user.emailVerificationStatus).toBe("pending");
    expect(result.verification.delivery).toBe("simulated");
    expect(result.organization).toBeUndefined();
  });

  it("keeps organization ownership and invitations explicit", () => {
    const repositories = getDemoRepositories();
    const employerSession = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "employer" } }), repositories)!;
    const invitation = createOrganizationInvitation(repositories, { organizationId: employerSession.actor.organizationId!, invitedByUserId: employerSession.actor.userId!, email: "teammate-service@example.test", role: "member", mode: "demo" });
    expect(invitation).toMatchObject({ status: "pending", delivery: "simulated", role: "member" });
    expect(canAccessOrganization(repositories, employerSession, employerSession.actor.organizationId!)).toBe(true);
    const recruiterSession = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "recruiter" } }), repositories)!;
    expect(canAccessOrganization(repositories, recruiterSession, employerSession.actor.organizationId!)).toBe(false);
    const duplicate = createOrganizationInvitation(repositories, { organizationId: employerSession.actor.organizationId!, invitedByUserId: employerSession.actor.userId!, email: "TEAMMATE-SERVICE@example.test", role: "member", mode: "demo" });
    expect(duplicate).toMatchObject({ code: "duplicate_invitation", status: 409 });
    expect(repositories.authEvents.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "invitation-created", userId: employerSession.actor.userId, organizationId: employerSession.actor.organizationId, outcome: "success", metadata: expect.objectContaining({ role: "member", delivery: "simulated" }) }),
      expect.objectContaining({ type: "invitation-created", userId: employerSession.actor.userId, organizationId: employerSession.actor.organizationId, outcome: "failed", metadata: expect.objectContaining({ reason: "duplicate_invitation", role: "member" }) }),
    ]));
    expect(JSON.stringify(repositories.authEvents.list())).not.toContain("teammate-service@example.test");
  });

  it("rejects organization invitations from non-members and invalid targets", () => {
    const repositories = getDemoRepositories();
    const candidateSession = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "candidate" } }), repositories)!;
    expect(createOrganizationInvitation(repositories, { organizationId: "org-employer-demo", invitedByUserId: candidateSession.actor.userId!, email: "bad", role: "member", mode: "demo" })).toMatchObject({ code: "invalid_email", status: 400 });
    expect(createOrganizationInvitation(repositories, { organizationId: "org-employer-demo", invitedByUserId: candidateSession.actor.userId!, email: "member-service@example.test", role: "member", mode: "demo" })).toMatchObject({ code: "organization_access_denied", status: 403 });
    expect(createOrganizationInvitation(repositories, { organizationId: "org-missing", invitedByUserId: candidateSession.actor.userId!, email: "member-service@example.test", role: "member", mode: "demo" })).toMatchObject({ code: "organization_not_found", status: 404 });
    expect(repositories.authEvents.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "invitation-created", userId: candidateSession.actor.userId, organizationId: "org-employer-demo", outcome: "failed", metadata: expect.objectContaining({ reason: "invalid_email", validation: "email", action: "invitation-created", role: "member" }) }),
      expect.objectContaining({ type: "access-denied", userId: candidateSession.actor.userId, organizationId: "org-employer-demo", outcome: "failed", metadata: expect.objectContaining({ reason: "membership_required", action: "invitation-created" }) }),
      expect.objectContaining({ type: "access-denied", userId: candidateSession.actor.userId, organizationId: "org-missing", outcome: "failed", metadata: expect.objectContaining({ reason: "organization_not_found", action: "invitation-created" }) }),
    ]));
    expect(JSON.stringify(repositories.authEvents.list())).not.toContain("member-service@example.test");
  });

  it("audits duplicate identity attempts without retaining the submitted email", () => {
    const repositories = getDemoRepositories();
    const result = provisionIdentity(repositories, { passwordHash: testPasswordHash, displayName: "Duplicate Candidate", email: "JORDAN@example.test", type: "candidate", role: "candidate", candidateId: "cand-demo", mode: "demo" });
    expect(result).toMatchObject({ code: "duplicate_email", status: 409 });
    expect(repositories.authEvents.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "sign-up", outcome: "failed", metadata: expect.objectContaining({ reason: "duplicate_email", accountType: "candidate" }) }),
    ]));
    expect(JSON.stringify(repositories.authEvents.list())).not.toContain("JORDAN@example.test");
  });

  it("audits invalid identity attempts without retaining the submitted email", () => {
    const repositories = getDemoRepositories();
    const result = provisionIdentity(repositories, { passwordHash: testPasswordHash, displayName: "Invalid Candidate", email: "not-an-email", type: "candidate", role: "candidate", candidateId: "cand-demo", mode: "demo" });
    expect(result).toMatchObject({ code: "invalid_email", status: 400 });
    expect(repositories.authEvents.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "sign-up", outcome: "failed", metadata: expect.objectContaining({ reason: "invalid_email", validation: "email", accountType: "candidate", organizationType: "candidate" }) }),
    ]));
    expect(JSON.stringify(repositories.authEvents.list())).not.toContain("not-an-email");
  });
});
