import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { GET as employerCandidatesGET } from "@/app/api/employer-candidates/route";
import { GET as crmGET } from "@/app/api/crm-pipeline/route";
import { GET as databaseStatusGET } from "@/app/api/database/status/route";
import { GET as resourcesEventsGET } from "@/app/api/resources-events/route";
import { POST as candidateResumePOST } from "@/app/api/candidates/[candidateId]/resume/route";
import { DEMO_PERSONA_HEADER } from "@/lib/auth";

const request = (url: string, persona?: string) => new Request(url, persona ? { headers: { [DEMO_PERSONA_HEADER]: persona } } : undefined);

describe("protected API paths", () => {
  beforeEach(() => vi.stubEnv("DATABASE_URL", undefined));
  afterEach(() => vi.unstubAllEnvs());

  it("denies candidate-owned and recruiter-only surfaces to the wrong persona", async () => {
    const candidateView = await crmGET(request("http://localhost/api/crm-pipeline", "candidate"));
    expect(candidateView.status).toBe(403);
    expect((await candidateView.json()).code).toBe("role_required");

    const resumeAccess = await employerCandidatesGET(request("http://localhost/api/employer-candidates", "candidate"));
    expect(resumeAccess.status).toBe(403);

    const recruiterResume = await candidateResumePOST(new Request("http://localhost/api/candidates/cand-demo/resume", { method: "POST", headers: { [DEMO_PERSONA_HEADER]: "recruiter", "content-type": "application/json" }, body: JSON.stringify({ text: "resume text", skills: ["support"] }) }), { params: Promise.resolve({ candidateId: "cand-demo" }) });
    expect(recruiterResume.status).toBe(403);
    expect((await recruiterResume.json()).code).toBe("candidate_ownership_required");
  });

  it("returns only the consented employer submission and no resume text", async () => {
    const response = await employerCandidatesGET(request("http://localhost/api/employer-candidates", "employer"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.applications).toHaveLength(1);
    expect(body.applications[0].application.id).toBe("app-1");
    expect(body.applications[0].candidate).not.toHaveProperty("email");
    expect(body.applications[0].candidate).not.toHaveProperty("notes");
    expect(body.applications[0].candidate).not.toHaveProperty("resumeText");

    const pending = await employerCandidatesGET(request("http://localhost/api/employer-candidates?applicationId=app-2", "employer"));
    expect(pending.status).toBe(403);
    expect((await pending.json()).code).toBe("authorized_submission_required");
  });

  it("keeps unknown application IDs as 404 and protects operational status", async () => {
    const missing = await employerCandidatesGET(request("http://localhost/api/employer-candidates?applicationId=missing-app", "employer"));
    expect(missing.status).toBe(404);
    expect((await missing.json()).error).toBe("application not found");

    const denied = await databaseStatusGET(request("http://localhost/api/database/status", "candidate"));
    expect(denied.status).toBe(403);
    expect((await denied.json()).code).toBe("role_required");
  });

  it("limits candidate event follow-ups to candidate-owned records", async () => {
    const response = await resourcesEventsGET(request("http://localhost/api/resources-events", "candidate"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.followUps).toHaveLength(1);
    expect(body.followUps[0].contactId).toBe("cand-demo");
    expect(body.followUps[0].contactType).toBe("candidate");
  });

  it("keeps employer views away from workforce discovery", async () => {
    const response = await resourcesEventsGET(request("http://localhost/api/resources-events", "employer"));
    expect(response.status).toBe(403);
    expect((await response.json()).code).toBe("role_required");
  });
});
