import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as onboardingPOST } from "@/app/api/onboarding/route";
import { POST as organizationPOST } from "@/app/api/organizations/route";
import { POST as invitationPOST } from "@/app/api/invitations/route";
import { GET as sessionGET, POST as sessionPOST } from "@/app/api/session/route";
import { GET as verificationGET, POST as verificationPOST } from "@/app/api/verification/route";
import { DEMO_PASSWORD } from "@/data/seed";
import { getDemoRepositories, resetDemoRepositories } from "@/lib/demo-store";

const jsonRequest = (url: string, body: unknown, persona?: string) => new Request(url, { method: "POST", headers: { "content-type": "application/json", ...(persona ? { "x-telos-demo-persona": persona } : {}) }, body: JSON.stringify(url.endsWith("/api/accounts") ? { password: "correct-horse-battery", ...(body as object) } : body) });

describe("account and organization API seams", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("TELOS_TEST_DATABASE_URL", undefined);
    resetDemoRepositories();
  });

  afterEach(() => vi.unstubAllEnvs());

  it("creates candidate, employer, and recruiter production-shaped records", async () => {
    const candidate = await onboardingPOST(jsonRequest("http://localhost/api/accounts", { role: "candidate", name: "Candidate Account", email: "candidate-api@example.test", location: "Chicago", targetRoles: ["Support"], workModes: ["remote"] }));
    const employer = await onboardingPOST(jsonRequest("http://localhost/api/accounts", { role: "employer", companyName: "Employer Account Co", contactName: "Employer Owner", email: "employer-api@example.test", location: "Chicago", hiringNeed: "Support" }));
    const recruiter = await onboardingPOST(jsonRequest("http://localhost/api/accounts", { role: "recruiter", name: "Recruiter Account Agency", email: "recruiter-api@example.test", focus: "Support", geography: "Chicago", connectionNeeds: "Connect candidates" }));
    expect(candidate.status).toBe(201);
    expect(employer.status).toBe(201);
    expect(recruiter.status).toBe(201);
    const repositories = getDemoRepositories();
    expect(repositories.authUsers.list()).toEqual(expect.arrayContaining([expect.objectContaining({ email: "candidate-api@example.test", credentialMode: "password" })]));
    expect(repositories.organizations.list().filter((organization) => organization.type === "employer" || organization.type === "recruiter")).toHaveLength(4);
    expect(repositories.organizationMemberships.list().filter((membership) => membership.role === "owner")).toHaveLength(4);
  });

  it("creates and validates organization invitations through server-side membership", async () => {
    const response = await invitationPOST(jsonRequest("http://localhost/api/invitations", { organizationId: "org-employer-demo", email: "invite-api@example.test", role: "admin" }, "employer"));
    expect(response.status).toBe(201);
    expect((await response.json()).invitation).toMatchObject({ status: "pending", role: "admin", delivery: "simulated" });
    const denied = await invitationPOST(jsonRequest("http://localhost/api/invitations", { organizationId: "org-employer-demo", email: "other-api@example.test", role: "member" }, "candidate"));
    expect(denied.status).toBe(403);
    const crossOrganization = await invitationPOST(jsonRequest("http://localhost/api/invitations", { organizationId: "org-recruiter-demo", email: "cross-api@example.test", role: "member" }, "employer"));
    expect(crossOrganization.status).toBe(403);
    expect(getDemoRepositories().organizationInvitations.list().map((invitation) => invitation.email)).not.toContain("cross-api@example.test");
    expect(getDemoRepositories().authEvents.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "access-denied", userId: "user-employer-demo", organizationId: "org-recruiter-demo", outcome: "failed", metadata: expect.objectContaining({ reason: "membership_required" }) }),
    ]));
  });

  it("signs in with a password, resolves the session from its cookie and reports simulated verification readiness", async () => {
    const session = await sessionPOST(jsonRequest("http://localhost/api/session", { email: "maya@example.test", password: DEMO_PASSWORD }));
    expect(session.status).toBe(200);
    expect((await session.json()).session.actor).toMatchObject({ role: "employer", organizationRole: "owner" });
    const cookie = session.headers.get("set-cookie")!.split(";")[0]!;
    const current = await sessionGET(new Request("http://localhost/api/session", { headers: { cookie } }));
    expect(current.status).toBe(200);
    const verification = await verificationGET(new Request("http://localhost/api/verification", { headers: { "x-telos-demo-persona": "candidate" } }));
    expect(verification.status).toBe(200);
    expect((await verification.json()).readiness.mode).toBe("demo");
    const requested = await verificationPOST(jsonRequest("http://localhost/api/verification", { action: "request" }, "candidate"));
    expect(requested.status).toBe(201);
    expect((await requested.json()).verification.delivery).toBe("simulated");
  });

  it("keeps configured database mode fail-closed", async () => {
    vi.stubEnv("DATABASE_URL", "configured-database-placeholder");
    const response = await organizationPOST(jsonRequest("http://localhost/api/organizations", { type: "employer", name: "Unavailable Organization" }, "employer"));
    expect(response.status).toBe(503);
    expect(getDemoRepositories().organizations.list()).toHaveLength(2);
  });
});
