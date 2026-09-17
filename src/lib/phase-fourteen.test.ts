import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as applicationsPOST, GET as applicationsGET } from "@/app/api/applications/route";
import { DEMO_PERSONA_HEADER } from "@/lib/auth";
import { getDemoRepositories, resetDemoRepositories } from "@/lib/demo-store";
import { createCoverLetterSuggestion } from "@/lib/application-pipeline";
import { demoCandidate, demoJobs } from "@/data/demo";

const request = (persona: string, body?: unknown) => new Request("http://localhost/api/applications", {
  method: body ? "POST" : "GET",
  headers: body ? { [DEMO_PERSONA_HEADER]: persona, "content-type": "application/json" } : { [DEMO_PERSONA_HEADER]: persona },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

describe("Phase 14 assisted application pipeline", () => {
  beforeEach(() => {
    resetDemoRepositories();
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("TELOS_TEST_DATABASE_URL", undefined);
    vi.stubEnv("TELOS_ENABLE_APPLICATION_PIPELINE", undefined);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("generates a grounded cover letter without inventing evidence", () => {
    const suggestion = createCoverLetterSuggestion(demoCandidate, demoJobs[0]!, { id: "resume-test", candidateId: demoCandidate.id, fileName: "resume.txt", text: "", skills: ["ticketing"], titles: [], updatedAt: "2026-09-06T00:00:00Z", source: "demo" }, ["This role matches the reviewed profile"]);
    expect(suggestion.content).toContain("ticketing");
    expect(suggestion.content).not.toContain("years of experience");
    expect(suggestion.content).not.toContain("reference");
    expect(suggestion.source).toBe("deterministic_demo");
  });

  it("requires candidate approval before internal demo submission", async () => {
    const created = await applicationsPOST(request("candidate", { action: "create-packet", candidateId: "cand-demo", jobId: "job-1", occurredAt: "2026-09-06T12:00:00.000Z" }));
    expect(created.status).toBe(201);
    const packet = (await created.json()).packet;

    const blocked = await applicationsPOST(request("candidate", { action: "submit", packetId: packet.id, submittedAt: "2026-09-06T12:01:00.000Z" }));
    expect(blocked.status).toBe(422);
    expect((await blocked.json()).code).toBe("candidate_approval_required");

    const approved = await applicationsPOST(request("candidate", { action: "approve", packetId: packet.id, approvalSource: "candidate_review", approvedAt: "2026-09-06T12:02:00.000Z" }));
    expect(approved.status).toBe(200);
    const submitted = await applicationsPOST(request("candidate", { action: "submit", packetId: packet.id, submittedAt: "2026-09-06T12:03:00.000Z" }));
    expect(submitted.status).toBe(200);
    expect((await submitted.json()).packet.status).toBe("submitted");

    const audit = await applicationsGET(request("candidate"));
    const body = await audit.json();
    expect(body.audit.map((item: { action: string }) => item.action)).toEqual(expect.arrayContaining(["prepared", "approved", "submitted"]));
  });

  it("invalidates approval after packet changes and requires backing consent evidence", async () => {
    const created = await applicationsPOST(request("candidate", { action: "create-packet", candidateId: "cand-demo", jobId: "job-1", occurredAt: "2026-09-06T12:00:00.000Z" }));
    const packet = (await created.json()).packet;
    await applicationsPOST(request("candidate", { action: "approve", packetId: packet.id, approvalSource: "candidate_review", approvedAt: "2026-09-06T12:01:00.000Z" }));
    const saved = await applicationsPOST(request("candidate", { action: "save-cover-letter", packetId: packet.id, content: "Dear hiring team,\n\nUpdated candidate-reviewed letter.\n\nThank you.", occurredAt: "2026-09-06T12:02:00.000Z" }));
    expect(saved.status).toBe(200);
    const changedPacket = (await saved.json()).packet;
    const staleApproval = await applicationsPOST(request("candidate", { action: "submit", packetId: changedPacket.id, submittedAt: "2026-09-06T12:03:00.000Z" }));
    expect(staleApproval.status).toBe(422);
    expect((await staleApproval.json()).code).toBe("candidate_approval_required");

    await applicationsPOST(request("candidate", { action: "approve", packetId: changedPacket.id, approvalSource: "candidate_review", approvedAt: "2026-09-06T12:04:00.000Z" }));
    const repositories = resetDemoRepositories();
    repositories.applicationPackets.save({ ...changedPacket, status: "approved_by_candidate", approvedPacketVersion: changedPacket.packetVersion, approvedCoverLetterVersionId: changedPacket.coverLetterVersionId, approvedDestinationId: changedPacket.destination.id });
    repositories.applications.save({ id: changedPacket.applicationId, candidateId: "cand-demo", jobId: "job-1", stage: "review", appliedAt: "2026-09-06T12:00:00.000Z", ownerId: "cand-demo", notes: [] });
    const missingConsent = await applicationsPOST(request("candidate", { action: "submit", packetId: changedPacket.id, submittedAt: "2026-09-06T12:05:00.000Z" }));
    expect(missingConsent.status).toBe(422);
    expect((await missingConsent.json()).code).toBe("candidate_consent_required");
  });

  it("keeps login-gated external destinations ready to submit and returns a guide", async () => {
    const created = await applicationsPOST(request("candidate", { action: "create-packet", candidateId: "cand-demo", jobId: "job-2", occurredAt: "2026-09-06T12:00:00.000Z" }));
    const packet = (await created.json()).packet;
    expect(packet.destination.capability).toBe("needs_user_login");
    await applicationsPOST(request("candidate", { action: "approve", packetId: packet.id, approvalSource: "candidate_review", approvedAt: "2026-09-06T12:01:00.000Z" }));
    const submitted = await applicationsPOST(request("candidate", { action: "submit", packetId: packet.id, submittedAt: "2026-09-06T12:02:00.000Z" }));
    const body = await submitted.json();
    expect(submitted.status).toBe(200);
    expect(body.submission.status).toBe("ready_to_submit");
    expect(body.packet.status).toBe("approved_by_candidate");
    expect(body.guide.checklist.join(" ")).toContain("CAPTCHA");
  });

  it("blocks assisted readiness when application consent is revoked", async () => {
    const created = await applicationsPOST(request("candidate", { action: "create-packet", candidateId: "cand-demo", jobId: "job-2", occurredAt: "2026-09-06T12:00:00.000Z" }));
    const packet = (await created.json()).packet;
    await applicationsPOST(request("candidate", { action: "approve", packetId: packet.id, approvalSource: "candidate_review", approvedAt: "2026-09-06T12:01:00.000Z" }));
    const repositories = getDemoRepositories();
    const application = repositories.applications.get(packet.applicationId)!;
    repositories.applications.save({ ...application, consentStatus: "expired" });

    const blocked = await applicationsPOST(request("candidate", { action: "submit", packetId: packet.id, submittedAt: "2026-09-06T12:02:00.000Z" }));
    expect(blocked.status).toBe(422);
    expect((await blocked.json()).code).toBe("candidate_consent_required");
  });

  it("supports recruiter preparation while keeping approval candidate-owned", async () => {
    const created = await applicationsPOST(request("recruiter", { action: "create-packet", candidateId: "cand-demo", jobId: "job-3", occurredAt: "2026-09-06T12:00:00.000Z" }));
    const packet = (await created.json()).packet;
    const recruiterApproval = await applicationsPOST(request("recruiter", { action: "approve", packetId: packet.id, approvalSource: "candidate_review", approvedAt: "2026-09-06T12:01:00.000Z" }));
    expect(recruiterApproval.status).toBe(403);
    expect((await recruiterApproval.json()).code).toBe("candidate_approval_required");
    const requested = await applicationsPOST(request("recruiter", { action: "request-approval", packetId: packet.id, occurredAt: "2026-09-06T12:02:00.000Z" }));
    expect(requested.status).toBe(200);
  });

  it("approves a selected batch only for the candidate and preserves role privacy", async () => {
    const ids: string[] = [];
    for (const jobId of ["job-2", "job-3"]) {
      const response = await applicationsPOST(request("candidate", { action: "create-packet", candidateId: "cand-demo", jobId, occurredAt: "2026-09-06T12:00:00.000Z" }));
      ids.push((await response.json()).packet.id);
    }
    const batch = await applicationsPOST(request("candidate", { action: "batch-approve", packetIds: ids, approvalSource: "selected_batch_review", approvedAt: "2026-09-06T12:03:00.000Z" }));
    const batchBody = await batch.json();
    expect(batch.status).toBe(200);
    expect(batchBody.approvedCount).toBe(2);
    expect(batchBody.destinations).toHaveLength(2);

    const employer = await applicationsGET(request("employer"));
    expect(employer.status).toBe(403);
    const admin = await applicationsGET(request("admin"));
    expect(admin.status).toBe(200);
    expect((await admin.json()).packets).toBeUndefined();
  });

  it("filters recruiter jobs by organization authorization", async () => {
    const repositories = resetDemoRepositories();
    repositories.jobs.save({ ...repositories.jobs.get("job-3")!, id: "job-cross-org", organizationId: "org-other", recruiterId: "rec-1" });

    const response = await applicationsGET(request("recruiter"));
    expect(response.status).toBe(200);
    expect((await response.json()).jobs.map((job: { id: string }) => job.id)).not.toContain("job-cross-org");
  });

  it("honors the application pipeline feature flag", async () => {
    vi.stubEnv("TELOS_ENABLE_APPLICATION_PIPELINE", "false");
    const response = await applicationsGET(request("candidate"));
    expect(response.status).toBe(404);
    expect((await response.json()).code).toBe("application_pipeline_disabled");
  });
});
