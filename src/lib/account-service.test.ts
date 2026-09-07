import { beforeEach, describe, expect, it } from "vitest";
import { createOrganizationInvitation, canAccessOrganization, provisionIdentity } from "@/lib/account-service";
import { getAuthSession } from "@/lib/auth";
import { getDemoRepositories, resetDemoRepositories } from "@/lib/demo-store";

describe("production-shaped account service", () => {
  beforeEach(() => resetDemoRepositories());

  it("creates an individual candidate identity with simulated verification", () => {
    const repositories = getDemoRepositories();
    const result = provisionIdentity(repositories, { displayName: "Candidate Test", email: "candidate-service@example.test", type: "candidate", role: "candidate", candidateId: "cand-demo", mode: "demo" });
    expect("code" in result).toBe(false);
    if ("code" in result) return;
    expect(result.user.credentialMode).toBe("demo-placeholder");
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
  });

  it("rejects organization invitations from non-members and invalid targets", () => {
    const repositories = getDemoRepositories();
    const candidateSession = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "candidate" } }), repositories)!;
    expect(createOrganizationInvitation(repositories, { organizationId: "org-employer-demo", invitedByUserId: candidateSession.actor.userId!, email: "bad", role: "member", mode: "demo" })).toMatchObject({ code: "invalid_email", status: 400 });
    expect(createOrganizationInvitation(repositories, { organizationId: "org-employer-demo", invitedByUserId: candidateSession.actor.userId!, email: "member-service@example.test", role: "member", mode: "demo" })).toMatchObject({ code: "organization_access_denied", status: 403 });
  });
});
