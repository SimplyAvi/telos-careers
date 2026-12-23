import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PASSWORD } from "@/data/seed";
import { GET as auditGET } from "@/app/api/audit/route";
import { GET as crmGET } from "@/app/api/crm-pipeline/route";
import { GET as applicationsGET } from "@/app/api/applications/route";
import { GET as activityGET } from "@/app/api/activity/route";
import { GET as databaseStatusGET } from "@/app/api/database/status/route";
import { GET as employerCandidatesGET } from "@/app/api/employer-candidates/route";
import { GET as employerPostingsGET, POST as employerPostingsPOST } from "@/app/api/employer-job-postings/route";
import { GET as financeGET, POST as financePOST } from "@/app/api/finance-documents/route";
import { GET as healthGET } from "@/app/api/health/route";
import { GET as matchesGET } from "@/app/api/matches/route";
import { POST as invitationsPOST } from "@/app/api/invitations/route";
import { POST as onboardingPOST } from "@/app/api/onboarding/route";
import { GET as readinessGET } from "@/app/api/readiness/route";
import { POST as resumePOST } from "@/app/api/candidates/[candidateId]/resume/route";
import { GET as resourcesGET } from "@/app/api/resources-events/route";
import { DELETE as sessionDELETE, GET as sessionGET, POST as sessionPOST } from "@/app/api/session/route";
import { verifyAccessAudit } from "@/lib/access-audit";
import { createServiceAccount, MAX_FAILED_SIGN_INS } from "@/lib/sessions";
import { getDemoRepositories, resetDemoRepositories } from "@/lib/demo-store";

const site = "http://localhost";
type Handler = (request: Request, context?: never) => Promise<Response> | Response;

interface Call { cookie?: string; bearer?: string; method?: string; body?: unknown; headers?: Record<string, string> }

function send(handler: Handler, path: string, { cookie, bearer, method = "GET", body, headers = {} }: Call = {}): Promise<Response> | Response {
  const unsafe = method !== "GET";
  return handler(new Request(`${site}${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      // Browsers always send Origin on writes; the guard rejects cookie writes without a same-site one.
      ...(unsafe && cookie ? { origin: site } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));
}

async function signIn(email: string, password = DEMO_PASSWORD, code?: string): Promise<{ response: Response; cookie: string }> {
  let response = await send(sessionPOST, "/api/session", { method: "POST", body: { email, password, ...(code ? { code } : {}) } });
  // Administrators finish with the one-time code that the local demo returns instead of emailing it.
  if (!code && response.status === 401 && email === accounts.admin && password === DEMO_PASSWORD) {
    const challenge = await response.clone().json();
    if (challenge.code === "one_time_code_required") response = await send(sessionPOST, "/api/session", { method: "POST", body: { email, password, code: challenge.demoCode } });
  }
  return { response, cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
}

const accounts = {
  candidate: "jordan@example.test",
  recruiterOwner: "avery@example.test",
  recruiterMember: "riley@example.test",
  employerOwner: "maya@example.test",
  employerMember: "noah@example.test",
  admin: "operations@example.test",
  auditor: "audit@example.test",
} as const;

const postingBody = { title: "Support Engineer", location: "Chicago, IL", workMode: "hybrid", salaryMin: 60000, salaryMax: 80000, level: "mid", requiredSkills: ["support"], openings: 1, status: "draft" };

// Sources: the captain's words ("administration versus a user ... different roles and
// responsibilities ... limitations on what they can and can't see") and the plan item
// "end-to-end test walking each role".
describe("role walk: real sessions, role limits and access audit", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("TELOS_TEST_DATABASE_URL", undefined);
    vi.stubEnv("TELOS_ALLOW_DEMO_PERSONAS", "0");
    resetDemoRepositories();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("rejects the old persona header and cookie, and starts a session only for a correct password", async () => {
    const forgedHeader = await send(crmGET, "/api/crm-pipeline", { headers: { "x-telos-demo-persona": "recruiter" } });
    expect(forgedHeader.status).toBe(401);
    const forgedCookie = await send(crmGET, "/api/crm-pipeline", { cookie: "telos-demo-persona=recruiter" });
    expect(forgedCookie.status).toBe(401);
    const guessedSession = await send(crmGET, "/api/crm-pipeline", { cookie: "telos_session=telos_sess_notarealtokennotarealtokennotarealtoken1" });
    expect(guessedSession.status).toBe(401);

    const wrong = await signIn(accounts.recruiterOwner, "not-the-password-1");
    expect(wrong.response.status).toBe(401);
    expect(wrong.cookie).toBe("");
    const unknown = await signIn("nobody@example.test", "not-the-password-1");
    expect(unknown.response.status).toBe(401);
    expect(await unknown.response.json()).toEqual(await wrong.response.clone().json());

    const ok = await signIn(accounts.recruiterOwner);
    expect(ok.response.status).toBe(200);
    const setCookie = ok.response.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    const token = decodeURIComponent(ok.cookie.split("=")[1]!);
    expect(JSON.stringify(getDemoRepositories().authSessions.list())).not.toContain(token);
    expect(JSON.stringify(await ok.response.json())).not.toContain(token);
    expect((await send(crmGET, "/api/crm-pipeline", { cookie: ok.cookie })).status).toBe(200);
  });

  // Source: review finding F3, parallel guesses must count toward the lockout.
  it("counts parallel wrong passwords toward the lockout", async () => {
    await Promise.all(Array.from({ length: MAX_FAILED_SIGN_INS + 2 }, () => signIn(accounts.candidate, "wrong-password-1")));
    expect((await signIn(accounts.candidate)).response.status).toBe(423);
  });

  // Source: approved plan, platform admins sign in with a one-time code.
  it("requires a one-time code for the platform admin, accepts each code once and rejects a wrong one", async () => {
    const challenge = await send(sessionPOST, "/api/session", { method: "POST", body: { email: accounts.admin, password: DEMO_PASSWORD } });
    expect(challenge.status).toBe(401);
    const { code, demoCode } = await challenge.json();
    expect(code).toBe("one_time_code_required");
    expect(challenge.headers.get("set-cookie")).toBeNull();
    const wrongCode = demoCode === "000000" ? "111111" : "000000";
    const rejected = await send(sessionPOST, "/api/session", { method: "POST", body: { email: accounts.admin, password: DEMO_PASSWORD, code: wrongCode } });
    expect(rejected.status).toBe(401);
    // Source: review finding F14, a rejected code gets its own message and the demo offers a code the server will accept.
    expect((await rejected.json()).code).toBe("one_time_code_invalid");
    const accepted = await signIn(accounts.admin, DEMO_PASSWORD, demoCode);
    expect(accepted.response.status).toBe(200);
    expect((await send(databaseStatusGET, "/api/database/status", { cookie: accepted.cookie })).status).toBe(200);
    const reused = await send(sessionPOST, "/api/session", { method: "POST", body: { email: accounts.admin, password: DEMO_PASSWORD, code: demoCode } });
    expect(reused.status).toBe(401);
    const reusedBody = await reused.json();
    expect(reusedBody.code).toBe("one_time_code_invalid");
    expect(reusedBody.demoCode).not.toBe(demoCode);
    expect((await signIn(accounts.admin, DEMO_PASSWORD, reusedBody.demoCode)).response.status).toBe(200);
  });

  // Source: review finding F4, a cross-site sign-up must not log a visitor into an attacker's account.
  it("refuses a sign-up posted from another site", async () => {
    const response = await onboardingPOST(new Request(`${site}/api/onboarding`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ role: "candidate", name: "Mallory", email: "mallory@evil.example", password: "another-long-passphrase", location: "Chicago, IL", targetRoles: ["Support"], workModes: ["remote"] }) }));
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
    const foreignSignIn = await sessionPOST(new Request(`${site}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ email: accounts.candidate, password: DEMO_PASSWORD }) }));
    expect(foreignSignIn.status).toBe(403);
  });

  it("locks an account after repeated wrong passwords, even for the right password", async () => {
    for (let attempt = 0; attempt < MAX_FAILED_SIGN_INS; attempt += 1) expect((await signIn(accounts.employerMember, "wrong-password-1")).response.status).toBe(401);
    const locked = await signIn(accounts.employerMember);
    expect(locked.response.status).toBe(423);
    expect(locked.cookie).toBe("");
    expect((await signIn(accounts.candidate)).response.status).toBe(200);
  });

  it("ends a session on sign-out, and refuses cookie writes that do not come from this site", async () => {
    const { cookie } = await signIn(accounts.candidate);
    expect((await send(sessionGET, "/api/session", { cookie })).status).toBe(200);
    const foreign = await send(sessionDELETE, "/api/session", { cookie, method: "DELETE", headers: { origin: "https://evil.example" } });
    expect(foreign.status).toBe(403);
    expect((await send(sessionGET, "/api/session", { cookie })).status).toBe(200);
    const noOrigin = await sessionDELETE(new Request(`${site}/api/session`, { method: "DELETE", headers: { cookie } }));
    expect(noOrigin.status).toBe(403);
    const out = await send(sessionDELETE, "/api/session", { cookie, method: "DELETE" });
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect((await send(sessionGET, "/api/session", { cookie })).status).toBe(401);
  });

  it("walks each role through what it can and cannot reach", async () => {
    const as = async (email: string) => (await signIn(email)).cookie;
    const [candidate, recruiterOwner, recruiterMember, employerOwner, employerMember, admin, auditor] = await Promise.all(Object.values(accounts).map(as));
    const service = createServiceAccount(getDemoRepositories(), { id: "service-monitor", displayName: "Uptime monitor", email: "monitor@example.test" });

    // Candidate: own data only.
    expect((await send(activityGET, "/api/activity", { cookie: candidate })).status).toBe(200);
    expect((await send(applicationsGET, "/api/applications", { cookie: candidate })).status).toBe(200);
    expect((await send(matchesGET, "/api/matches?candidateId=cand-demo", { cookie: candidate })).status).toBe(200);
    expect((await send(crmGET, "/api/crm-pipeline", { cookie: candidate })).status).toBe(403);
    expect((await send(employerCandidatesGET, "/api/employer-candidates", { cookie: candidate })).status).toBe(403);
    expect((await send(auditGET, "/api/audit", { cookie: candidate })).status).toBe(403);
    expect((await send(databaseStatusGET, "/api/database/status", { cookie: candidate })).status).toBe(403);

    // Recruiter owner versus member: same agency CRM, but only the owner handles finance and teammates.
    const idsOf = async (cookie: string) => ((await (await send(crmGET, "/api/crm-pipeline", { cookie })).json()).applications as Array<{ id?: string; application?: { id: string } }>).map((item) => item.id ?? item.application?.id).sort();
    const ownerApplications = await idsOf(recruiterOwner);
    expect(ownerApplications).toContain("app-1");
    expect(await idsOf(recruiterMember)).toEqual(ownerApplications);
    expect((await send(financeGET, "/api/finance-documents", { cookie: recruiterMember })).status).toBe(200);
    const memberFinance = await send(financePOST, "/api/finance-documents", { cookie: recruiterMember, method: "POST", body: { action: "create-payment-plan" } });
    expect(memberFinance.status).toBe(403);
    expect((await memberFinance.json()).code).toBe("organization_role_required");
    const memberInvite = await send(invitationsPOST, "/api/invitations", { cookie: recruiterMember, method: "POST", body: { organizationId: "org-recruiter-demo", email: "new-hire@example.test", role: "member" } });
    expect(memberInvite.status).toBe(403);
    const ownerInvite = await send(invitationsPOST, "/api/invitations", { cookie: recruiterOwner, method: "POST", body: { organizationId: "org-recruiter-demo", email: "new-hire@example.test", role: "member" } });
    expect(ownerInvite.status).toBe(201);
    expect((await send(employerCandidatesGET, "/api/employer-candidates", { cookie: recruiterOwner })).status).toBe(403);

    // Employer owner versus member: members review consented candidates but cannot create postings.
    const ownerReview = await send(employerCandidatesGET, "/api/employer-candidates", { cookie: employerOwner });
    expect(ownerReview.status).toBe(200);
    const reviewBody = await ownerReview.json();
    expect(reviewBody.applications.map((item: { application: { id: string } }) => item.application.id)).toEqual(["app-1"]);
    expect(JSON.stringify(reviewBody)).not.toMatch(/resumeText|jordan@example\.test|notes/);
    expect((await send(employerCandidatesGET, "/api/employer-candidates", { cookie: employerMember })).status).toBe(200);
    expect((await send(employerPostingsGET, "/api/employer-job-postings", { cookie: employerMember })).status).toBe(200);
    const memberPosting = await send(employerPostingsPOST, "/api/employer-job-postings", { cookie: employerMember, method: "POST", body: postingBody });
    expect(memberPosting.status).toBe(403);
    expect((await memberPosting.json()).code).toBe("organization_role_required");
    expect((await send(employerPostingsPOST, "/api/employer-job-postings", { cookie: employerOwner, method: "POST", body: postingBody })).status).toBe(201);
    expect((await send(crmGET, "/api/crm-pipeline", { cookie: employerOwner })).status).toBe(403);

    // Platform admin: aggregate operations only, never candidate or recruiter-private rows.
    expect((await send(databaseStatusGET, "/api/database/status", { cookie: admin })).status).toBe(200);
    const adminCrm = await (await send(crmGET, "/api/crm-pipeline", { cookie: admin })).json();
    expect(adminCrm).not.toHaveProperty("applications");
    expect((await send(employerCandidatesGET, "/api/employer-candidates", { cookie: admin })).status).toBe(403);
    expect((await send(matchesGET, "/api/matches?candidateId=cand-demo", { cookie: admin })).status).toBe(403);
    const adminResume = await send(resumePOST as unknown as Handler, "/api/candidates/cand-demo/resume", { cookie: admin, method: "POST", body: { text: "resume text", skills: ["support"] } });
    expect(adminResume.status).toBe(403);
    const adminResources = await (await send(resourcesGET, "/api/resources-events", { cookie: admin })).json();
    expect(adminResources.rsvps).toEqual([]);
    expect(adminResources.followUps).toEqual([]);
    expect((await send(auditGET, "/api/audit", { cookie: admin })).status).toBe(403);

    // Auditor: reads the audit log and nothing else.
    const log = await send(auditGET, "/api/audit?limit=500", { cookie: auditor });
    expect(log.status).toBe(200);
    for (const [handler, path] of [[crmGET, "/api/crm-pipeline"], [applicationsGET, "/api/applications"], [activityGET, "/api/activity"], [employerCandidatesGET, "/api/employer-candidates"], [databaseStatusGET, "/api/database/status"]] as const) {
      expect((await send(handler, path, { cookie: auditor })).status, path).toBe(403);
    }

    // Service account: monitoring endpoints only, by API key, and it cannot sign in with a password.
    expect((await send(healthGET, "/api/health", { bearer: service.apiKey })).status).toBe(200);
    expect((await send(readinessGET, "/api/readiness", { bearer: service.apiKey })).status).toBe(200);
    expect((await send(databaseStatusGET, "/api/database/status", { bearer: service.apiKey })).status).toBe(200);
    for (const [handler, path] of [[crmGET, "/api/crm-pipeline"], [applicationsGET, "/api/applications"], [auditGET, "/api/audit"], [employerCandidatesGET, "/api/employer-candidates"]] as const) {
      expect((await send(handler, path, { bearer: service.apiKey })).status, path).toBe(403);
    }
    expect((await send(crmGET, "/api/crm-pipeline", { bearer: "telos_svc_forgedforgedforgedforgedforgedforged" })).status).toBe(401);
    expect((await signIn("monitor@example.test")).response.status).toBe(401);
  });

  it("keeps a second employer and a second agency out of the first organization's rows", async () => {
    const employerB = await onboardingPOST(new Request(`${site}/api/onboarding`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: "employer", companyName: "Rival Health", contactName: "Sam Rival", email: "sam@rival.example", password: "another-long-passphrase", location: "Chicago, IL", hiringNeed: "Support Specialist" }) }));
    expect(employerB.status).toBe(201);
    const employerBCookie = employerB.headers.get("set-cookie")!.split(";")[0]!;
    const review = await (await send(employerCandidatesGET, "/api/employer-candidates", { cookie: employerBCookie })).json();
    expect(review.applications).toEqual([]);
    const hostileInvite = await send(invitationsPOST, "/api/invitations", { cookie: employerBCookie, method: "POST", body: { organizationId: "org-employer-demo", email: "plant@example.test", role: "admin" } });
    expect(hostileInvite.status).toBe(403);
    const postings = await (await send(employerPostingsGET, "/api/employer-job-postings", { cookie: employerBCookie })).json();
    expect(JSON.stringify(postings)).not.toContain("Northside");

    const recruiterB = await onboardingPOST(new Request(`${site}/api/onboarding`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: "recruiter", name: "Rival Search", email: "ria@rival.example", password: "another-long-passphrase", focus: "Operations", geography: "Chicago", connectionNeeds: "Connect candidates" }) }));
    expect(recruiterB.status).toBe(201);
    const recruiterBCookie = recruiterB.headers.get("set-cookie")!.split(";")[0]!;
    const crm = await (await send(crmGET, "/api/crm-pipeline", { cookie: recruiterBCookie })).json();
    expect(crm.applications).toEqual([]);
    expect(crm.jobs).toEqual([]);

    // Source: review finding F1, a recruiter outside the candidate's applications must not read that candidate by any route.
    const repositories = getDemoRepositories();
    repositories.rsvps.save({ id: "rsvp-demo", eventId: "event-1", candidateId: "cand-demo", status: "going", checkedIn: false } as never);
    repositories.eventFollowUps.save({ id: "fu-demo", eventId: "event-1", contactId: "cand-demo", contactType: "candidate", dueAt: "2026-09-20T00:00:00Z", channel: "call", status: "open" });
    expect((await send(matchesGET, "/api/matches?candidateId=cand-demo", { cookie: recruiterBCookie })).status).toBe(403);
    const rivalResources = await (await send(resourcesGET, "/api/resources-events", { cookie: recruiterBCookie })).json();
    expect(rivalResources.rsvps).toEqual([]);
    expect(rivalResources.followUps).toEqual([]);
    const ownerCookie = (await signIn(accounts.recruiterOwner)).cookie;
    expect((await send(matchesGET, "/api/matches?candidateId=cand-demo", { cookie: ownerCookie })).status).toBe(200);
    const ownerResources = await (await send(resourcesGET, "/api/resources-events", { cookie: ownerCookie })).json();
    expect(ownerResources.rsvps.map((item: { id: string }) => item.id)).toContain("rsvp-demo");
    expect(ownerResources.followUps.map((item: { id: string }) => item.id)).toContain("fu-demo");
  });

  it("records every allow and deny for the auditor without personal data, and detects tampering", async () => {
    const repositories = getDemoRepositories();
    await send(crmGET, "/api/crm-pipeline");
    const member = (await signIn(accounts.employerMember)).cookie;
    await send(employerPostingsPOST, "/api/employer-job-postings", { cookie: member, method: "POST", body: postingBody });
    await send(employerCandidatesGET, "/api/employer-candidates", { cookie: member });
    const auditor = (await signIn(accounts.auditor)).cookie;

    const body = await (await send(auditGET, "/api/audit?limit=500", { cookie: auditor })).json();
    const records = body.records as Array<Record<string, string>>;
    expect(records).toEqual(expect.arrayContaining([
      expect.objectContaining({ decision: "deny", reason: "authentication_required", permission: "crm.read", path: "/api/crm-pipeline" }),
      expect.objectContaining({ decision: "deny", reason: "organization_role_required", permission: "employer.postings.write", actorRole: "employer", organizationRole: "member" }),
      expect.objectContaining({ decision: "allow", permission: "employer.submissions.read", actorRole: "employer", authMethod: "session" }),
      expect.objectContaining({ decision: "allow", permission: "session.sign-in", reason: "credentials_verified" }),
    ]));
    expect(JSON.stringify(body)).not.toMatch(/@example\.test|resume|Jordan/);
    expect(body.integrity).toMatchObject({ valid: true });

    const target = repositories.accessAudit.list().find((record) => record.decision === "deny")!;
    repositories.accessAudit.save({ ...target, decision: "allow" });
    expect(verifyAccessAudit(repositories)).toMatchObject({ valid: false, firstInvalidSequence: target.sequence });
    const tampered = await (await send(auditGET, "/api/audit", { cookie: auditor })).json();
    expect(tampered.integrity.valid).toBe(false);
  });
});
