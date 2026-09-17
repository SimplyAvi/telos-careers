import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as matchesGET } from "@/app/api/matches/route";
import { GET as marketIntelligenceGET } from "@/app/api/market-intelligence/route";
import { GET as resourcesGET, POST as resourcesPOST } from "@/app/api/resources-events/route";
import { GET as crmGET, POST as crmPOST } from "@/app/api/crm-pipeline/route";
import { POST as matchResumePOST } from "@/app/api/match-resume/route";
import { POST as resumePOST } from "@/app/api/resume-analysis/route";
import { POST as candidatesPOST } from "@/app/api/candidates/route";
import { POST as candidateResumePOST } from "@/app/api/candidates/[candidateId]/resume/route";
import { GET as databaseStatusGET } from "@/app/api/database/status/route";
import { GET as employerCandidatesGET, POST as employerCandidatesPOST } from "@/app/api/employer-candidates/route";
import { GET as employerJobsGET, PATCH as employerJobsPATCH, POST as employerJobsPOST } from "@/app/api/employer-job-postings/route";
import { GET as integrationStatusGET } from "@/app/api/integrations/status/route";
import { GET as financeDocumentsGET, POST as financeDocumentsPOST } from "@/app/api/finance-documents/route";
import { getDemoRepositories, resetDemoRepositories } from "@/lib/demo-store";
import { DEMO_PERSONA_HEADER } from "@/lib/auth";

function demoRequest(url: string, persona: string, init?: RequestInit): Request {
  return new Request(url, { ...init, headers: { ...(init?.headers ?? {}), [DEMO_PERSONA_HEADER]: persona } });
}

describe("MVP API contracts", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("TELOS_TEST_DATABASE_URL", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("exposes safe database readiness and migration diagnostics", async () => {
    vi.stubEnv("DATABASE_URL", "configured-database-placeholder");
    const response = await databaseStatusGET(demoRequest("http://localhost/api/database/status", "recruiter"));
    const body = await response.json();
    expect(response.status).toBe(401);
    expect(body.code).toBe("authentication_required");
  });

  it("returns a selected match through the route handler", async () => {
    const response = await matchesGET(new Request("http://localhost/api/matches?jobId=job-1"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.matches).toHaveLength(1);
    expect(body.matches[0].job.id).toBe("job-1");
    expect(body.dataMode).toBe("demo");
  });

  it("returns candidate-safe provider metadata and keeps employer access separate", async () => {
    const candidateResponse = await marketIntelligenceGET(demoRequest("http://localhost/api/market-intelligence", "candidate"));
    const candidateBody = await candidateResponse.json();
    expect(candidateResponse.status).toBe(200);
    expect(candidateBody.dataMode).toBe("demo");
    expect(candidateBody.providerReadiness.labor).toMatchObject({ provider: "BLS OEWS", dataMode: "demo", readiness: "disabled" });
    expect(candidateBody.labor.provenance.dataMode).toBe("demo");

    const employerMarket = await marketIntelligenceGET(demoRequest("http://localhost/api/market-intelligence", "employer"));
    expect(employerMarket.status).toBe(403);
    const employerStatus = await integrationStatusGET(demoRequest("http://localhost/api/integrations/status", "employer"));
    expect(employerStatus.status).toBe(403);
    const recruiterStatus = await integrationStatusGET(demoRequest("http://localhost/api/integrations/status", "recruiter"));
    expect(recruiterStatus.status).toBe(200);
    const statusBody = await recruiterStatus.json();
    expect(statusBody.integrations.find((status: { name: string }) => status.name === "CareerOneStop")).toMatchObject({ readiness: "missing", dataMode: "demo" });
    expect(JSON.stringify(statusBody)).not.toMatch(/API_KEY|secret|token/i);
  });

  it("fails closed at the API boundary when a database is configured", async () => {
    vi.stubEnv("DATABASE_URL", "configured-database-placeholder");
    try {
      const matchesResponse = await matchesGET(new Request("http://localhost/api/matches?jobId=job-1"));
      const resourcesResponse = await resourcesGET(new Request("http://localhost/api/resources-events"));
      const crmResponse = await crmGET(demoRequest("http://localhost/api/crm-pipeline", "recruiter"));
      const marketResponse = await marketIntelligenceGET(new Request("http://localhost/api/market-intelligence"));
      expect(matchesResponse.status).toBe(503);
      expect(resourcesResponse.status).toBe(503);
      expect(crmResponse.status).toBe(503);
      expect(marketResponse.status).toBe(503);
      expect((await matchesResponse.json()).dataMode).toBe("postgres");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("rejects an explicitly unknown match job", async () => {
    const response = await matchesGET(new Request("http://localhost/api/matches?jobId=missing-job"));
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe("job not found");
  });

  it("validates resume input and returns truthful analysis metadata", async () => {
    const invalid = await resumePOST(new Request("http://localhost/api/resume-analysis", { method: "POST", body: JSON.stringify({ text: " " }) }));
    expect(invalid.status).toBe(400);
    const valid = await resumePOST(new Request("http://localhost/api/resume-analysis", { method: "POST", body: JSON.stringify({ text: "Supported Windows users and ticketing workflows." }) }));
    const body = await valid.json();
    expect(valid.status).toBe(200);
    expect(body.analysis.strengths).toContain("windows");
    expect(body.matches).toEqual(expect.arrayContaining([expect.objectContaining({ job: expect.objectContaining({ id: "job-1" }), matchedSkills: expect.arrayContaining(["windows", "ticketing"]) })]));
    expect(body.dataMode).toBe("demo");
    expect(body.disclaimer).toContain("not a guarantee");
  });

  it("validates and persists a candidate intake profile in demo mode", async () => {
    resetDemoRepositories();
    const invalid = await candidatesPOST(new Request("http://localhost/api/candidates", { method: "POST", body: JSON.stringify({ name: "", email: "not-an-email" }) }));
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error).toBe("Candidate profile is invalid");

    const response = await candidatesPOST(new Request("http://localhost/api/candidates", {
      method: "POST",
      body: JSON.stringify({
        name: "Casey Candidate",
        email: "casey@example.com",
        location: "60601",
        targetRoles: ["Help Desk Analyst", "IT Support Specialist"],
        skills: ["troubleshooting", "ticketing"],
        workModes: ["remote", "hybrid"],
        notes: "Needs evening appointment options.",
      }),
    }));
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body.dataMode).toBe("demo");
    expect(body.candidate.targetRoles).toEqual(["Help Desk Analyst", "IT Support Specialist"]);
    expect(getDemoRepositories().candidates.get(body.candidate.id)?.location).toBe("60601");
  });

  it("analyzes submitted resume text and saves candidate-reviewed skills without echoing resume text", async () => {
    resetDemoRepositories();
    const profileResponse = await candidatesPOST(new Request("http://localhost/api/candidates", {
      method: "POST",
      body: JSON.stringify({ name: "Review Candidate", email: "review@example.com", location: "Chicago, IL", targetRoles: ["IT Support Specialist"], skills: ["ticketing", "Documentation"], workModes: ["hybrid"] }),
    }));
    const profile = await profileResponse.json();
    const candidateId = profile.candidate.id as string;
    const resumeText = "Supported Windows users and ticketing workflows.";
    const analysisResponse = await resumePOST(demoRequest("http://localhost/api/resume-analysis", `candidate:${candidateId}`, {
      method: "POST",
      body: JSON.stringify({ candidateId, text: resumeText }),
    }));
    const analysisBody = await analysisResponse.json();
    expect(analysisResponse.status).toBe(200);
    expect(analysisBody.analysis.skills).toContain("windows");
    expect(JSON.stringify(analysisBody)).not.toContain(resumeText);

    const saveResponse = await candidateResumePOST(demoRequest(`http://localhost/api/candidates/${candidateId}/resume`, `candidate:${candidateId}`, {
      method: "POST",
      body: JSON.stringify({ text: resumeText, skills: ["ticketing", "ServiceNow"] }),
    }), { params: Promise.resolve({ candidateId }) });
    const saved = await saveResponse.json();
    expect(saveResponse.status).toBe(201);
    expect(saved.resume.skills).toEqual(["ticketing", "ServiceNow"]);
    expect(saved.analysis.skills).toEqual(["ticketing", "servicenow"]);
    expect(saved.matches).toEqual(expect.arrayContaining([expect.objectContaining({ job: expect.objectContaining({ id: "job-1" }), matchedSkills: expect.arrayContaining(["ticketing"]) })]));
    expect(saved.dataMode).toBe("demo");
    expect(getDemoRepositories().candidates.get(candidateId)?.skills).toEqual(["ticketing", "Documentation", "ServiceNow"]);
  });

  it("rejects unknown candidate IDs and refuses candidate writes in configured mode", async () => {
    const missing = await candidateResumePOST(new Request("http://localhost/api/candidates/missing-candidate/resume", {
      method: "POST", body: JSON.stringify({ text: "Resume text", skills: [] }),
    }), { params: Promise.resolve({ candidateId: "missing-candidate" }) });
    expect(missing.status).toBe(404);
    expect((await missing.json()).error).toBe("candidate not found");

    vi.stubEnv("DATABASE_URL", "configured-database-placeholder");
    const configured = await candidatesPOST(new Request("http://localhost/api/candidates", {
      method: "POST", body: JSON.stringify({ name: "Configured Candidate", email: "configured@example.com", location: "60601", targetRoles: ["Support"], skills: ["support"], workModes: ["remote"] }),
    }));
    expect(configured.status).toBe(503);
    expect((await configured.json()).persistence).toBe("adapter-unavailable");
  });

  it("returns a validation response for malformed resume JSON", async () => {
    const response = await matchResumePOST(new Request("http://localhost/api/match-resume", { method: "POST", body: "{" }));
    expect(response.status).toBe(400);
  });

  it("uses repository jobs for resume matching", async () => {
    resetDemoRepositories();
    const repositories = getDemoRepositories();
    repositories.jobs.save({
      ...repositories.jobs.get("job-1")!,
      id: "job-repository-test",
      title: "Repository-Sourced Support Role",
    });
    const response = await matchResumePOST(new Request("http://localhost/api/match-resume", {
      method: "POST",
      body: JSON.stringify({
        location: "Chicago, IL",
        targetTitle: "Support Role",
        careerStage: "career-switcher",
        workModes: ["hybrid"],
        skills: ["troubleshooting"],
        salaryTarget: 55000,
      }),
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).matches.some((match: { job: { id: string } }) => match.job.id === "job-repository-test")).toBe(true);
  });

  it("rejects an explicitly unknown resume job instead of using the demo default", async () => {
    const response = await resumePOST(new Request("http://localhost/api/resume-analysis", {
      method: "POST",
      body: JSON.stringify({ text: "Supported Windows users.", jobId: "missing-job" }),
    }));
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe("job not found");
  });

  it("returns filtered resources and records an event RSVP", async () => {
    const response = await resourcesGET(new Request("http://localhost/api/resources-events?location=Chicago&radiusMiles=25"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.resources.every((resource: { location: string }) => resource.location === "Chicago, IL")).toBe(true);
    expect(body.trainingPrograms).toEqual(expect.arrayContaining([expect.objectContaining({ id: "training-1", dataMode: "demo" })]));
    expect(body.resources).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: "training-1" })]));
    expect(body.resources).not.toEqual(expect.arrayContaining([expect.objectContaining({ type: "event" })]));
    expect(body.events).toEqual(expect.arrayContaining([expect.objectContaining({ id: "event-1" })]));
    expect(body.dataMode).toBe("demo");
    expect(body.providerReadiness.resources).toMatchObject({ provider: "CareerOneStop", credentialStatus: "missing", dataMode: "demo" });
    expect(body.providerReadiness.maps).toMatchObject({ provider: "OpenStreetMap-compatible boundary", credentialStatus: "not-required", dataMode: "demo" });
    expect(body.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    expect(body.source).toContain("demo data");
    const rsvpResponse = await resourcesPOST(new Request("http://localhost/api/resources-events", { method: "POST", body: JSON.stringify({ action: "rsvp", eventId: "event-1", candidateId: "cand-demo" }) }));
    expect(rsvpResponse.status).toBe(201);
    expect((await rsvpResponse.json()).rsvp.status).toBe("going");
    const afterMutation = await resourcesGET(new Request("http://localhost/api/resources-events?location=Chicago&radiusMiles=25"));
    expect((await afterMutation.json()).rsvps).toEqual(expect.arrayContaining([expect.objectContaining({ eventId: "event-1", candidateId: "cand-demo", status: "going" })]));
  });

  it("exposes demo finance readiness, records payments, and filters documents by role", async () => {
    resetDemoRepositories();
    const recruiter = await financeDocumentsGET(demoRequest("http://localhost/api/finance-documents", "recruiter"));
    const recruiterBody = await recruiter!.json();
    expect(recruiter!.status).toBe(200);
    expect(recruiterBody.paymentCapability).toMatchObject({ mode: "demo", demoOnly: true, liveClientEnabled: false, dataMode: "demo" });
    expect(recruiterBody.invoices).toHaveLength(1);
    expect(recruiterBody.documents).toHaveLength(4);
    expect(JSON.stringify(recruiterBody)).not.toMatch(/secret|token|password/i);

    const employer = await financeDocumentsGET(demoRequest("http://localhost/api/finance-documents", "employer"));
    const employerBody = await employer!.json();
    expect(employer!.status).toBe(200);
    expect(employerBody.invoices).toEqual([expect.objectContaining({ id: "inv-1" })]);
    expect(employerBody.documents.every((document: { employerId?: string }) => document.employerId === "emp-1")).toBe(true);

    const candidate = await financeDocumentsGET(demoRequest("http://localhost/api/finance-documents", "candidate"));
    const candidateBody = await candidate!.json();
    expect(candidate!.status).toBe(200);
    expect(candidateBody.invoices).toEqual([]);
    expect(candidateBody.documents).toEqual([expect.objectContaining({ kind: "candidate-submission-consent" })]);

    const payment = await financeDocumentsPOST(demoRequest("http://localhost/api/finance-documents", "recruiter", { method: "POST", body: JSON.stringify({ action: "record-demo-payment", invoiceId: "inv-1", paymentPlanId: "plan-inv-1", amount: 5400, recordedAt: "2026-09-15T12:00:00Z" }) }));
    expect(payment.status).toBe(201);
    expect((await payment.json()).payment).toMatchObject({ status: "succeeded", providerMode: "demo", amount: 5400 });
    const denied = await financeDocumentsPOST(demoRequest("http://localhost/api/finance-documents", "employer", { method: "POST", body: JSON.stringify({ action: "record-demo-payment", invoiceId: "inv-1", amount: 10800 }) }));
    expect(denied.status).toBe(403);
    const unknown = await financeDocumentsPOST(demoRequest("http://localhost/api/finance-documents", "recruiter", { method: "POST", body: JSON.stringify({ action: "record-demo-payment", invoiceId: "missing-invoice", amount: 100 }) }));
    expect(unknown.status).toBe(404);
    const mismatched = await financeDocumentsPOST(demoRequest("http://localhost/api/finance-documents", "recruiter", { method: "POST", body: JSON.stringify({ action: "generate-document", kind: "placement-invoice-agreement", versionLabel: "demo-v2", employerId: "emp-1", placementId: "placement-1", invoiceId: "inv-1" }) }));
    expect(mismatched.status).toBe(201);
    expect((await mismatched.clone().json()).document).toMatchObject({ candidateId: "cand-demo", jobId: "job-1", applicationId: "app-1", placementId: "placement-1", invoiceId: "inv-1" });
    const unrelatedJob = await financeDocumentsPOST(demoRequest("http://localhost/api/finance-documents", "recruiter", { method: "POST", body: JSON.stringify({ action: "generate-document", kind: "employer-service-agreement", versionLabel: "demo-v3", employerId: "emp-1", applicationId: "app-1", jobId: "job-2" }) }));
    expect(unrelatedJob.status).toBe(422);
    expect((await unrelatedJob.json()).error).toBe("job is not linked to application");

    const employerOnly = await financeDocumentsPOST(demoRequest("http://localhost/api/finance-documents", "recruiter", { method: "POST", body: JSON.stringify({ action: "generate-document", kind: "employer-service-agreement", versionLabel: "demo-employer-v1", employerId: "emp-1" }) }));
    expect(employerOnly.status).toBe(201);
    const employerOnlyBody = await employerOnly.json();
    expect(employerOnlyBody.document).toMatchObject({ kind: "employer-service-agreement", employerId: "emp-1" });
    expect(employerOnlyBody.document).not.toHaveProperty("applicationId");
    const unrelatedCandidate = await financeDocumentsPOST(demoRequest("http://localhost/api/finance-documents", "recruiter", { method: "POST", body: JSON.stringify({ action: "generate-document", kind: "employer-service-agreement", versionLabel: "demo-employer-v2", employerId: "emp-1", jobId: "job-1", candidateId: "cand-demo" }) }));
    expect(unrelatedCandidate.status).toBe(422);
    expect((await unrelatedCandidate.json()).error).toBe("candidate linkage requires an application");
  });

  it("validates search filters and keeps category boundaries explicit", async () => {
    const invalid = await resourcesGET(new Request("http://localhost/api/resources-events?radiusMiles=not-a-number"));
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).details).toContain("Radius must be a number");

    const unknown = await resourcesGET(new Request("http://localhost/api/resources-events?audience=private"));
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).details).toContain("Unknown search filter");

    const incompatible = await resourcesGET(new Request("http://localhost/api/resources-events?category=events&type=american-job-center"));
    expect(incompatible.status).toBe(400);
    expect((await incompatible.json()).details).toContain("american-job-center is invalid for category events");

    const trainingOnly = await resourcesGET(new Request("http://localhost/api/resources-events?category=training&keyword=IT%20Support%20Specialist"));
    const trainingBody = await trainingOnly.json();
    expect(trainingOnly.status).toBe(200);
    expect(trainingBody.resources).toEqual([]);
    expect(trainingBody.events).toEqual([]);
    expect(trainingBody.trainingPrograms).toHaveLength(1);

    const typeOnlyTraining = await resourcesGET(new Request("http://localhost/api/resources-events?type=wioa-training"));
    const typeOnlyTrainingBody = await typeOnlyTraining.json();
    expect(typeOnlyTraining.status).toBe(200);
    expect(typeOnlyTrainingBody.resources).toEqual([]);
    expect(typeOnlyTrainingBody.trainingPrograms).toHaveLength(1);
    expect(typeOnlyTrainingBody.events).toEqual([]);
  });

  it("rejects follow-ups for unknown contacts", async () => {
    const response = await resourcesPOST(demoRequest("http://localhost/api/resources-events", "recruiter", {
      method: "POST",
      body: JSON.stringify({ action: "follow-up", eventId: "event-1", dueAt: "2026-09-20T15:00:00Z", contacts: [{ contactId: "missing-contact", contactType: "candidate" }] }),
    }));
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe("candidate not found");
  });

  it("rejects RSVP requests for unknown candidates and events", async () => {
    const unknownCandidate = await resourcesPOST(new Request("http://localhost/api/resources-events", {
      method: "POST",
      body: JSON.stringify({ action: "rsvp", eventId: "event-1", candidateId: "missing-candidate" }),
    }));
    expect(unknownCandidate.status).toBe(404);
    expect((await unknownCandidate.json()).error).toBe("candidate not found");

    const unknownEvent = await resourcesPOST(new Request("http://localhost/api/resources-events", {
      method: "POST",
      body: JSON.stringify({ action: "rsvp", eventId: "missing-event", candidateId: "cand-demo" }),
    }));
    expect(unknownEvent.status).toBe(404);
    expect((await unknownEvent.json()).error).toBe("event not found");
  });

  it("exposes CRM summary and rejects an unsafe transition", async () => {
    const summaryResponse = await crmGET(demoRequest("http://localhost/api/crm-pipeline", "recruiter"));
    const summary = await summaryResponse.json();
    expect(summary.summary.counts.placed).toBe(1);
    const transitionResponse = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { method: "POST", body: JSON.stringify({ applicationId: "app-2", nextStage: "submitted" }) }));
    expect(transitionResponse.status).toBe(422);
    expect((await transitionResponse.json()).error).toContain("Explicit candidate consent");
  });

  it("returns only explicitly recruiter-authorized job orders", async () => {
    resetDemoRepositories();
    const repositories = getDemoRepositories();
    repositories.jobOrders.save({ id: "order-authorized", employerId: "emp-1", recruiterId: "rec-1", jobId: "job-1", title: "Authorized order", openings: 1, status: "active" });
    repositories.jobOrders.save({ id: "order-unassociated", employerId: "emp-1", title: "Unassociated order", openings: 1, status: "active" });
    repositories.jobOrders.save({ id: "order-other-recruiter", employerId: "emp-1", recruiterId: "rec-other", title: "Other recruiter order", openings: 1, status: "active" });
    const response = await crmGET(demoRequest("http://localhost/api/crm-pipeline", "recruiter"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.jobOrders.map((order: { id: string }) => order.id)).toEqual(expect.arrayContaining(["order-1", "order-authorized"]));
    expect(body.jobOrders.map((order: { id: string }) => order.id)).not.toEqual(expect.arrayContaining(["order-unassociated", "order-other-recruiter"]));
  });

  it("lets employer organizations manage only their own hiring needs", async () => {
    resetDemoRepositories();
    const repositories = getDemoRepositories();
    repositories.jobs.save({ ...repositories.jobs.get("job-1")!, id: "job-foreign-org", organizationId: "org-other", employerId: "emp-1", title: "Foreign Org Role" });

    const create = await employerJobsPOST(demoRequest("http://localhost/api/employer-job-postings", "employer", {
      method: "POST",
      body: JSON.stringify({
        title: "Patient Support Analyst",
        location: "Chicago, IL",
        workMode: "hybrid",
        salaryMin: 62000,
        salaryMax: 76000,
        level: "mid",
        requiredSkills: ["customer support", "ticketing"],
        preferredSkills: ["healthcare"],
        openings: 2,
        status: "active",
      }),
    }));
    const created = await create.json();
    expect(create.status).toBe(201);
    expect(created.job).toMatchObject({ organizationId: "org-employer-demo", employerId: "emp-1", status: "active" });
    expect(created.order).toMatchObject({ organizationId: "org-employer-demo", openings: 2, status: "active" });

    const list = await employerJobsGET(demoRequest("http://localhost/api/employer-job-postings", "employer"));
    const body = await list.json();
    expect(list.status).toBe(200);
    expect(body.jobs.map((job: { id: string }) => job.id)).toContain(created.job.id);
    expect(body.jobs.map((job: { id: string }) => job.id)).not.toContain("job-foreign-org");

    const update = await employerJobsPATCH(demoRequest("http://localhost/api/employer-job-postings", "employer", {
      method: "PATCH",
      body: JSON.stringify({ id: created.job.id, status: "paused", openings: 3 }),
    }));
    expect(update.status).toBe(200);
    expect((await update.json()).order).toMatchObject({ status: "paused", openings: 3 });

    const foreign = await employerJobsPATCH(demoRequest("http://localhost/api/employer-job-postings", "employer", {
      method: "PATCH",
      body: JSON.stringify({ id: "job-foreign-org", status: "paused" }),
    }));
    expect(foreign.status).toBe(403);
    const candidateDenied = await employerJobsGET(demoRequest("http://localhost/api/employer-job-postings", "candidate"));
    expect(candidateDenied.status).toBe(403);
  });

  it("materializes consent-backed submission state for employer review", async () => {
    resetDemoRepositories();
    const repositories = getDemoRepositories();
    const application = repositories.applications.get("app-2")!;
    repositories.applications.save({ ...application, jobId: "job-1", consentStatus: "granted", consentActor: "cand-demo", consentSource: "candidate approval", consentAt: "2026-08-25T12:00:00Z", consentReason: "Candidate approved the employer submission." });
    const transition = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { method: "POST", body: JSON.stringify({ applicationId: "app-2", nextStage: "submitted", transitionAt: "2026-08-26T12:00:00Z" }) }));
    expect(transition.status).toBe(200);
    expect(repositories.submissions.list()).toEqual(expect.arrayContaining([expect.objectContaining({ applicationId: "app-2", employerId: "emp-1", status: "submitted", consentAt: "2026-08-25T12:00:00Z" })]));
    const employerReview = await employerCandidatesGET(demoRequest("http://localhost/api/employer-candidates", "employer"));
    expect((await employerReview.json()).applications).toEqual(expect.arrayContaining([expect.objectContaining({ application: expect.objectContaining({ id: "app-2" }) })]));
  });

  it("runs the recruiter consent, submission, interview, and follow-up workflow", async () => {
    resetDemoRepositories();
    const repositories = getDemoRepositories();
    repositories.applications.save({ ...repositories.applications.get("app-2")!, stage: "new", consentStatus: undefined, consentSource: undefined, consentActor: undefined, consentAt: undefined, authorizedSubmission: undefined });
    const headers = { method: "POST", headers: { "content-type": "application/json" } };
    expect((await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { ...headers, body: JSON.stringify({ action: "review", applicationId: "app-2", transitionAt: "2026-09-05T13:00:00Z" }) }))).status).toBe(200);
    expect((await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { ...headers, body: JSON.stringify({ action: "request-consent", applicationId: "app-2" }) }))).status).toBe(200);
    const consent = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { ...headers, body: JSON.stringify({ action: "record-consent", applicationId: "app-2", consentSource: "candidate approval", consentAt: "2026-09-05T14:00:00Z", reason: "Candidate approved the employer submission.", transitionAt: "2026-09-05T14:05:00Z" }) }));
    expect(consent.status).toBe(200);
    expect(repositories.documents.get("document-consent-app-2")).toMatchObject({ kind: "candidate-submission-consent", candidateId: "cand-demo", applicationId: "app-2", attorneyReviewRequired: true });
    const submitted = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { ...headers, body: JSON.stringify({ applicationId: "app-2", nextStage: "submitted", transitionAt: "2026-09-05T14:10:00Z" }) }));
    expect(submitted.status).toBe(200);
    expect((await submitted.json()).submission).toMatchObject({ status: "submitted", consentAt: "2026-09-05T14:00:00Z" });
    const interview = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { ...headers, body: JSON.stringify({ action: "schedule-interview", applicationId: "app-2", scheduledAt: "2026-09-10T15:00:00Z", format: "video" }) }));
    expect(interview.status).toBe(201);
    const task = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { ...headers, body: JSON.stringify({ action: "create-follow-up", applicationId: "app-2", contactId: "cand-demo", contactType: "candidate", dueAt: "2026-09-11T15:00:00Z", channel: "call", note: "Confirm interview availability." }) }));
    expect(task.status).toBe(201);
    expect((await task.json()).followUp).toMatchObject({ applicationId: "app-2", contactId: "cand-demo", status: "open" });
  });

  it("keeps admin oversight aggregate-only and rejects unknown CRM records", async () => {
    resetDemoRepositories();
    const admin = await crmGET(demoRequest("http://localhost/api/crm-pipeline", "admin"));
    const adminBody = await admin.json();
    expect(admin.status).toBe(200);
    expect(adminBody).not.toHaveProperty("applications");
    expect(adminBody).not.toHaveProperty("recruiter");
    const adminWrite = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "admin", { method: "POST", body: JSON.stringify({ action: "review", applicationId: "app-1" }) }));
    expect(adminWrite.status).toBe(403);
    const unknownTask = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { method: "POST", body: JSON.stringify({ action: "create-follow-up", applicationId: "missing-application", contactId: "cand-demo", contactType: "candidate", dueAt: "2026-09-11T15:00:00Z", channel: "call", note: "Missing application." }) }));
    expect(unknownTask.status).toBe(404);
    expect((await unknownTask.json()).error).toBe("application not found");
    const unknownCandidate = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { method: "POST", body: JSON.stringify({ action: "shortlist", candidateId: "missing-candidate", jobId: "job-1", reason: "Missing candidate." }) }));
    expect(unknownCandidate.status).toBe(404);
    expect((await unknownCandidate.json()).error).toBe("candidate not found");
    const unknownJob = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { method: "POST", body: JSON.stringify({ action: "shortlist", candidateId: "cand-demo", jobId: "missing-job", reason: "Missing job." }) }));
    expect(unknownJob.status).toBe(404);
    expect((await unknownJob.json()).error).toBe("job not found");
    const mixedAction = await crmPOST(demoRequest("http://localhost/api/crm-pipeline", "recruiter", { method: "POST", body: JSON.stringify({ action: "review", applicationId: "app-1", nextStage: "submitted" }) }));
    expect(mixedAction.status).toBe(400);
  });

  it("records a narrow employer decision only for an authorized submission", async () => {
    resetDemoRepositories();
    const response = await employerCandidatesPOST(demoRequest("http://localhost/api/employer-candidates", "employer", { method: "POST", body: JSON.stringify({ action: "interested", applicationId: "app-1", reason: "Please coordinate a hiring manager conversation." }) }));
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body.review).toMatchObject({ action: "interested" });
    expect(body.application.candidate).not.toHaveProperty("email");
    const denied = await employerCandidatesPOST(demoRequest("http://localhost/api/employer-candidates", "employer", { method: "POST", body: JSON.stringify({ action: "interested", applicationId: "app-2" }) }));
    expect(denied.status).toBe(403);
  });

  it("blocks revoked or mismatched consent from employer-visible projections", async () => {
    resetDemoRepositories();
    const repositories = getDemoRepositories();
    const application = repositories.applications.get("app-1")!;
    repositories.applications.save({ ...application, consentStatus: "expired" });
    const expired = await employerCandidatesGET(demoRequest("http://localhost/api/employer-candidates?applicationId=app-1", "employer"));
    expect(expired.status).toBe(403);
    expect((await expired.json()).code).toBe("authorized_submission_required");

    repositories.applications.save({ ...application, consentActor: "other-candidate" });
    const mismatched = await employerCandidatesGET(demoRequest("http://localhost/api/employer-candidates?applicationId=app-1", "employer"));
    expect(mismatched.status).toBe(403);
  });
});
