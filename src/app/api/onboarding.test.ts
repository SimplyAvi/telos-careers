import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/onboarding/route";
import { getDemoRepositories, resetDemoRepositories } from "@/lib/demo-store";
import { DEMO_PERSONA_HEADER } from "@/lib/auth";
import { getAuthSession } from "@/lib/auth";
import { GET as crmGET, POST as crmPOST } from "@/app/api/crm-pipeline/route";
import { GET as activityGET } from "@/app/api/activity/route";

const request = (body: unknown, persona?: string) => new Request("http://localhost/api/onboarding", {
  method: "POST",
  headers: { "content-type": "application/json", ...(persona ? { [DEMO_PERSONA_HEADER]: persona } : {}) },
  body: JSON.stringify({ password: "correct-horse-battery", ...(body as object) }),
});

describe("demo account onboarding", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("TELOS_TEST_DATABASE_URL", undefined);
    resetDemoRepositories();
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["candidate", { role: "candidate", name: "Casey Candidate", email: "casey@example.test", location: "60601", targetRoles: ["Support Specialist"], workModes: ["hybrid"] }],
    ["employer", { role: "employer", companyName: "Demo Health Group", contactName: "Taylor Hiring", email: "taylor@demo.example", location: "Chicago, IL", hiringNeed: "Support Specialist", notes: "" }],
    ["recruiter", { role: "recruiter", name: "Demo Recruiting", email: "team@demo.example", focus: "IT support", geography: "Chicago metro", connectionNeeds: "Connect candidates with employers", notes: "" }],
  ] as const)("creates a scoped %s account and records onboarding activity", async (role, payload) => {
    const response = await POST(request(payload));
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body.account.role).toBe(role);
    expect(body.demoPersona).toMatch(new RegExp(`^${role}:`));
    expect(body.auth).toMatchObject({ mode: "demo", role });
    expect(getDemoRepositories().demoAccounts.list().some((account) => account.persona === body.demoPersona)).toBe(true);
    expect(getDemoRepositories().activityEvents.list().some((event) => event.operation === "account-onboarding" && event.status === "success")).toBe(true);
  });

  it("shows created-account success in the workspace and only safe aggregate data to admins", async () => {
    const payload = { role: "candidate", name: "Private Candidate", email: "private@example.test", location: "60601", targetRoles: ["Support Specialist"], workModes: ["hybrid"] } as const;
    const response = await POST(request(payload));
    const body = await response.json();
    const workspaceActivity = await activityGET(new Request("http://localhost/api/activity", { headers: { [DEMO_PERSONA_HEADER]: body.demoPersona } }));
    const workspaceBody = await workspaceActivity.json();
    expect(workspaceBody.events).toEqual(expect.arrayContaining([expect.objectContaining({ status: "success", visibility: "workspace", technicalCode: "account_onboarding_saved" })]));
    const adminActivity = await activityGET(new Request("http://localhost/api/activity", { headers: { [DEMO_PERSONA_HEADER]: "admin" } }));
    const adminBody = await adminActivity.json();
    expect(adminBody.events).toEqual(expect.arrayContaining([expect.objectContaining({ status: "success", visibility: "aggregate", title: "Demo account onboarding completed", metadata: { accountType: "candidate", createdCount: 1, result: "created" } })]));
    expect(JSON.stringify(adminBody)).not.toContain(payload.name);
    expect(JSON.stringify(adminBody)).not.toContain(payload.email);
    expect(JSON.stringify(adminBody)).not.toContain(body.demoPersona);
  });

  it.each([
    ["candidate", { role: "candidate", name: "Casey Candidate", email: "not-an-email", location: "60601", targetRoles: ["Support Specialist"], workModes: ["hybrid"] }],
    ["employer", { role: "employer", companyName: "Demo Health Group", contactName: "Taylor Hiring", email: "bad", location: "Chicago", hiringNeed: "Support Specialist" }],
    ["recruiter", { role: "recruiter", name: "Demo Recruiting", email: "missing-at", focus: "IT support", geography: "Chicago", connectionNeeds: "Connect candidates" }],
  ] as const)("rejects invalid email for %s with safe error and failure activity", async (_role, payload) => {
    const response = await POST(request(payload, "candidate"));
    const body = await response.json();
    expect(response.status).toBe(400);
    expect(body.error).toBe("Account details are invalid");
    expect(JSON.stringify(body)).not.toContain("not-an-email");
    expect(getDemoRepositories().activityEvents.list()).toEqual(expect.arrayContaining([expect.objectContaining({ operation: "account-onboarding", status: "failed", visibility: "workspace", audience: ["candidate"], scope: { candidateId: "cand-demo" } }), expect.objectContaining({ operation: "account-onboarding", status: "failed", visibility: "aggregate", audience: ["admin"] })]));
    const candidateActivity = await activityGET(new Request("http://localhost/api/activity", { headers: { [DEMO_PERSONA_HEADER]: "candidate" } }));
    expect((await candidateActivity.json()).events).toEqual(expect.arrayContaining([expect.objectContaining({ technicalCode: "account_onboarding_validation", visibility: "workspace" })]));
    const otherCandidateActivity = await activityGET(new Request("http://localhost/api/activity", { headers: { [DEMO_PERSONA_HEADER]: "employer" } }));
    expect((await otherCandidateActivity.json()).events).toHaveLength(0);
    const adminActivity = await activityGET(new Request("http://localhost/api/activity", { headers: { [DEMO_PERSONA_HEADER]: "admin" } }));
    const adminBody = await adminActivity.json();
    expect(adminBody.events).toEqual(expect.arrayContaining([expect.objectContaining({ visibility: "aggregate", message: "Telos recorded a safe workflow update without exposing private details." })]));
    expect(JSON.stringify(adminBody)).not.toContain("not-an-email");
  });

  it("shows duplicate-email guidance only in the submitting workspace", async () => {
    const first = await POST(request({ role: "candidate", name: "First Candidate", email: "duplicate@example.test", location: "60601", targetRoles: ["Support Specialist"], workModes: ["hybrid"] }, "candidate"));
    expect(first.status).toBe(201);
    const duplicate = await POST(request({ role: "candidate", name: "Second Candidate", email: "duplicate@example.test", location: "60601", targetRoles: ["Support Specialist"], workModes: ["hybrid"] }, "candidate"));
    expect(duplicate.status).toBe(409);
    expect(getDemoRepositories().authEvents.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "sign-up", outcome: "failed", metadata: { reason: "duplicate_email", accountType: "candidate", organizationType: "candidate" } }),
    ]));
    expect(JSON.stringify(getDemoRepositories().authEvents.list())).not.toContain("duplicate@example.test");
    const candidateActivity = await activityGET(new Request("http://localhost/api/activity", { headers: { [DEMO_PERSONA_HEADER]: "candidate" } }));
    expect(JSON.stringify(await candidateActivity.json())).toContain("Use a different email or select an existing demo account.");
    const adminActivity = await activityGET(new Request("http://localhost/api/activity", { headers: { [DEMO_PERSONA_HEADER]: "admin" } }));
    expect(JSON.stringify(await adminActivity.json())).not.toContain("duplicate@example.test");
  });

  it("reserves seeded identity emails across onboarding roles", async () => {
    const response = await POST(request({ role: "recruiter", name: "Another Recruiter", email: "AVERY@EXAMPLE.TEST", focus: "Operations", geography: "Chicago", connectionNeeds: "Connect candidates" }, "candidate"));
    expect(response.status).toBe(409);
    expect(getDemoRepositories().demoAccounts.list().filter((account) => account.source === "created")).toHaveLength(0);
    expect(getDemoRepositories().recruiters.list()).toHaveLength(2);
  });

  it("lists safe seeded and created accounts, and resolves a created session after refresh", async () => {
    const created = await POST(request({ role: "employer", companyName: "Refreshable Demo", contactName: "Morgan Hiring", email: "morgan@demo.example", location: "Evanston, IL", hiringNeed: "Operations Lead" }));
    const createdBody = await created.json();
    const accounts = await GET(new Request("http://localhost/api/onboarding", { headers: { [DEMO_PERSONA_HEADER]: createdBody.demoPersona } }));
    const accountsBody = await accounts.json();
    expect(accounts.status).toBe(200);
    expect(accountsBody.accounts).toEqual(expect.arrayContaining([expect.objectContaining({ persona: createdBody.demoPersona, role: "employer", source: "created" })]));
    const session = getAuthSession(new Request("http://localhost", { headers: { [DEMO_PERSONA_HEADER]: createdBody.demoPersona } }), getDemoRepositories());
    expect(session?.actor).toMatchObject({ role: "employer" });
    expect(getAuthSession(new Request("http://localhost", { headers: { [DEMO_PERSONA_HEADER]: "employer:missing-account" } }), getDemoRepositories())).toBeNull();
  });

  it("keeps a created recruiter out of seeded recruiter and job contexts", async () => {
    const created = await POST(request({ role: "recruiter", name: "Scoped Recruiting", email: "scoped@demo.example", focus: "Operations", geography: "Chicago", connectionNeeds: "Connect operations candidates" }));
    const createdBody = await created.json();
    const crm = await crmGET(new Request("http://localhost/api/crm-pipeline", { headers: { [DEMO_PERSONA_HEADER]: createdBody.demoPersona } }));
    const crmBody = await crm.json();
    expect(crm.status).toBe(200);
    expect(crmBody.applications).toHaveLength(0);
    expect(crmBody.jobs).toHaveLength(0);
    const deniedShortlist = await crmPOST(new Request("http://localhost/api/crm-pipeline", { method: "POST", headers: { [DEMO_PERSONA_HEADER]: createdBody.demoPersona, "content-type": "application/json" }, body: JSON.stringify({ action: "shortlist", candidateId: "cand-demo", jobId: "job-1", reason: "Attempt outside the created workspace" }) }));
    expect(deniedShortlist.status).toBe(403);
  });

  it("does not write demo accounts when database mode is configured", async () => {
    vi.stubEnv("DATABASE_URL", "configured-database-placeholder");
    const response = await POST(request({ role: "candidate", name: "Configured Mode", email: "configured@demo.example", location: "Chicago", targetRoles: ["Support"], workModes: ["remote"] }));
    expect(response.status).toBe(503);
    expect(getDemoRepositories().demoAccounts.list()).toHaveLength(4);
  });
});
