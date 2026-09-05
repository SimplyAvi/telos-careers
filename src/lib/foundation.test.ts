import { describe, expect, it } from "vitest";
import { demoCandidate, demoJobs } from "@/data/demo";
import { demoApplications, demoPlacement } from "@/data/workflows";
import { createDemoCareerOneStopProvider, createDemoGeocodingProvider, createDemoLaborMarketProvider, createDemoWorkforceResourceProvider, getIntegrationStatuses } from "@/lib/integrations";
import { analyzeResume } from "@/lib/resume-intelligence";
import { isValidDateTime } from "@/lib/validation";
import { advanceApplication, createApplicationFollowUp, createFollowUps, recordCandidateConsent, rsvpToEvent } from "@/lib/workflows";
import type { Application, Resume } from "@/types/domain";

describe("resume intelligence", () => {
  it("reports evidence-based strengths and gaps without inventing skills", () => {
    const resume: Resume = { id: "r1", candidateId: demoCandidate.id, fileName: "resume.txt", text: "Supported Windows users and used ticketing workflows.", skills: [], titles: [], updatedAt: "2026-09-04", source: "upload" };
    const result = analyzeResume(resume, demoJobs[0]!);
    expect(result.strengths).toEqual(["windows", "ticketing"]);
    expect(result.gaps).toContain("active directory");
    expect(result.guidance.join(" ")).toContain("If truthful");
  });

  it("rejects calendar-invalid UTC timestamps", () => {
    expect(isValidDateTime("2026-02-30T12:00:00Z")).toBe(false);
    expect(isValidDateTime("2026-09-04T12:00:00Z")).toBe(true);
  });

  it("does not treat explicitly negated skills as strengths", () => {
    const resume: Resume = { id: "r2", candidateId: demoCandidate.id, fileName: "resume.txt", text: "I have no Windows experience.", skills: [], titles: [], updatedAt: "2026-09-04", source: "upload" };
    expect(analyzeResume(resume, demoJobs[0]!).strengths).not.toContain("windows");
  });

  it("does not treat post-skill negation as evidence", () => {
    const resume: Resume = { id: "r6", candidateId: demoCandidate.id, fileName: "resume.txt", text: "Windows is not required for this role.", skills: [], titles: [], updatedAt: "2026-09-04", source: "upload" };
    expect(analyzeResume(resume, demoJobs[0]!).strengths).not.toContain("windows");
  });

  it("does not let structured skills override explicit negation", () => {
    const resume: Resume = { id: "r8", candidateId: demoCandidate.id, fileName: "resume.txt", text: "Windows is not required for this role.", skills: ["Windows"], titles: [], updatedAt: "2026-09-04", source: "upload" };
    expect(analyzeResume(resume, demoJobs[0]!).strengths).not.toContain("windows");
  });

  it("matches punctuation-heavy skill names", () => {
    const resume: Resume = { id: "r7", candidateId: demoCandidate.id, fileName: "resume.txt", text: "Built C++, C#, .NET, and Node.js services.", skills: [], titles: [], updatedAt: "2026-09-04", source: "upload" };
    const job = { ...demoJobs[0]!, requiredSkills: ["C++", "C#", ".NET", "Node.js"], preferredSkills: [] };
    expect(analyzeResume(resume, job).strengths).toEqual(["C++", "C#", ".NET", "Node.js"]);
  });

  it("matches target skills as whole terms", () => {
    const resume: Resume = { id: "r3", candidateId: demoCandidate.id, fileName: "resume.txt", text: "Ten years in healthcare and Windowsill installation.", skills: [], titles: [], updatedAt: "2026-09-04", source: "upload" };
    const result = analyzeResume(resume, demoJobs[0]!);
    expect(result.gaps).not.toContain("healthcare");
    expect(result.strengths).not.toContain("windows");
  });

  it("retains positive evidence after a negated occurrence", () => {
    const resume: Resume = { id: "r4", candidateId: demoCandidate.id, fileName: "resume.txt", text: "No Windows server experience, but supported Windows users.", skills: [], titles: [], updatedAt: "2026-09-04", source: "upload" };
    expect(analyzeResume(resume, demoJobs[0]!).strengths).toContain("windows");
  });

  it("retains positive evidence after a narrow negated phrase", () => {
    const resume: Resume = { id: "r5", candidateId: "cand-demo", fileName: "resume.txt", text: "No Windows server experience and supported Windows users.", skills: [], titles: [], updatedAt: "2026-09-04", source: "upload" };
    expect(analyzeResume(resume, demoJobs[0]!).strengths).toContain("windows");
  });
});

describe("CRM and event workflows", () => {
  it("exposes consent evidence for the placed demo application", () => {
    const application = demoApplications.find((candidateApplication) => candidateApplication.id === "app-1");
    expect(application?.stage).toBe("placed");
    expect(application?.consentStatus).toBe("granted");
    expect(application?.consentSource).toBe("signed representation agreement");
    expect(application?.consentActor).toBe("cand-demo");
    expect(application?.consentAt).toBe("2026-08-20T14:30:00Z");
    expect(application?.consentReason).toBe("Candidate approved Northside Health Group submission");
    expect(demoPlacement.startDate >= application!.appliedAt).toBe(true);
    expect(demoPlacement.startDate >= application!.consentAt!.slice(0, 10)).toBe(true);
  });

  it("requires consent before employer submission", () => {
    const application: Application = { id: "a1", candidateId: "c1", jobId: "j1", stage: "review", appliedAt: "2026-09-04", ownerId: "r1", notes: [] };
    expect(() => advanceApplication(application, "submitted")).toThrow("consent");
    expect(() => advanceApplication(application, "interview")).toThrow("sequentially");
    expect(() => advanceApplication(application, "placed", { reason: "prior written approval", actor: "recruiter-1", timestamp: "2026-09-04T12:00:00Z", consentSource: "signed representation agreement" })).toThrow("sequentially");
    expect(() => advanceApplication(application, "interview", { reason: "prior written approval", actor: "recruiter-1", timestamp: "not-a-date", consentSource: "signed representation agreement" })).toThrow("sequentially");
    expect(() => advanceApplication(application, "submitted", { reason: "prior written approval", actor: "recruiter-1", timestamp: "2099-01-01T00:00:00Z", consentSource: "signed representation agreement" }, "2026-09-04T13:00:00Z")).toThrow("auditable");
    expect(() => advanceApplication({ ...application, stage: "consent" }, "submitted")).toThrow("Explicit candidate consent");
    const grantedConsent = { ...application, stage: "consent" as const, consentStatus: "granted" as const, consentSource: "signed representation agreement", consentAt: "2026-09-04T12:00:00Z", consentReason: "Candidate approved this employer submission." };
    expect(() => advanceApplication(grantedConsent, "submitted")).toThrow("Explicit candidate consent");
    expect(() => advanceApplication({ ...grantedConsent, consentActor: "recruiter-1" }, "submitted", undefined, "2026-09-04T13:00:00Z")).toThrow("Explicit candidate consent");
    expect(() => advanceApplication({ ...grantedConsent, consentActor: "cand-demo", consentAt: "2099-01-01T00:00:00Z" }, "submitted", undefined, "2026-09-04T13:00:00Z")).toThrow("Explicit candidate consent");
    expect(advanceApplication({ ...grantedConsent, consentActor: "c1" }, "submitted", undefined, "2026-09-04T13:00:00Z").stage).toBe("submitted");
    expect(() => advanceApplication(application, "submitted", { reason: "prior written approval", actor: "recruiter-1", timestamp: "2026-09-04T12:00:00Z", consentSource: "signed representation agreement" }, "2026-09-04T13:00:00Z")).toThrow("auditable");
    expect(advanceApplication(application, "submitted", { reason: "prior written approval", actor: "c1", timestamp: "2026-09-04T12:00:00Z", consentSource: "signed representation agreement" }, "2026-09-04T13:00:00Z").authorizedSubmission?.actor).toBe("c1");
  });

  it("persists the normalized reason with candidate consent evidence", () => {
    const application: Application = { id: "a2", candidateId: "c2", jobId: "j2", stage: "consent", appliedAt: "2026-09-04", ownerId: "r1", notes: [] };
    const recorded = recordCandidateConsent(application, " signed agreement ", "2026-09-04T12:00:00Z", "  Candidate approved this employer submission.  ", "2026-09-04T13:00:00Z");
    expect(recorded.consentReason).toBe("Candidate approved this employer submission.");
    expect(recorded.consentSource).toBe("signed agreement");
    expect(recorded.consentActor).toBe("c2");
  });

  it("creates an RSVP and follow-up work item", () => {
    expect(rsvpToEvent("e1", "c1").status).toBe("going");
    const followUps = createFollowUps("e1", [{ contactId: "c1", contactType: "candidate" }, { contactId: "c1", contactType: "employer" }], "2026-09-20");
    expect(followUps[1]?.contactType).toBe("employer");
    expect(followUps[0]?.id).not.toBe(followUps[1]?.id);
  });

  it("keeps repeated application follow-ups distinct", () => {
    const application: Application = { id: "a3", candidateId: "c3", jobId: "j3", stage: "review", appliedAt: "2026-09-04", ownerId: "r1", notes: [] };
    const first = createApplicationFollowUp(application, "c3", "candidate", "2026-09-20T12:00:00Z", "call", "First follow-up", "r1", "2026-09-04T12:00:00Z");
    const second = createApplicationFollowUp(application, "c3", "candidate", "2026-09-21T12:00:00Z", "call", "Second follow-up", "r1", "2026-09-04T12:01:00Z", [first.id]);
    expect(first.id).not.toBe(second.id);
    expect(second.id).toBe(`${first.id}-2`);
  });
});

describe("integration fallback", () => {
  it("reports demo mode when credentials are not configured", () => {
    expect(getIntegrationStatuses({}).every((status) => status.dataMode === "demo" && status.configurationStatus === "missing")).toBe(true);
    expect(getIntegrationStatuses({})[0]?.message).toContain("demo mode");
  });

  it("does not label configured credentials as live data", () => {
    const statuses = getIntegrationStatuses({ BLS_API_KEY: "configured", MAPS_PROVIDER: "https://maps.example.test?token=secret" });
    const status = statuses[0]!;
    expect(status.configured).toBe(true);
    expect(status.configurationStatus).toBe("configured");
    expect(status.dataMode).toBe("demo");
    expect(statuses[3]?.source).toBe("Configured maps provider");
    expect(statuses[3]?.source).not.toContain("secret");
  });

  it("treats whitespace-only configuration as missing", () => {
    const statuses = getIntegrationStatuses({ BLS_API_KEY: " ", ONET_API_KEY: "\t", CAREERONESTOP_API_KEY: "\n", MAPS_PROVIDER: "  " });
    expect(statuses.every((status) => !status.configured && status.configurationStatus === "missing")).toBe(true);
  });

  it("returns typed demo provider provenance", async () => {
    const labor = await createDemoLaborMarketProvider().getOccupationSnapshot("support", "Chicago");
    const resources = await createDemoWorkforceResourceProvider().searchResources("Chicago");
    const coordinates = await createDemoGeocodingProvider().geocode("Chicago");
    expect(labor?.provenance.dataMode).toBe("demo");
    expect(resources[0]?.provenance.provider).toContain("demo");
    expect(coordinates?.provenance.sourceContext).toContain("Chicago");
  });

  it("resolves documented ZIP and statewide demo locations", async () => {
    const geocoder = createDemoGeocodingProvider();
    const provider = createDemoCareerOneStopProvider();
    expect(await geocoder.geocode("60601")).toMatchObject({ latitude: 41.8864, longitude: -87.6186, provenance: { dataMode: "demo", provider: "Maps demo" } });
    expect(await geocoder.geocode("Illinois")).toMatchObject({ latitude: 40.6331, longitude: -89.3985, provenance: { dataMode: "demo", provider: "Maps demo" } });
    expect(await provider.searchResources("60601")).toEqual(expect.arrayContaining([expect.objectContaining({ location: "Chicago, IL", provenance: expect.objectContaining({ dataMode: "demo" }) })]));
    expect(await provider.searchTraining("60601")).toEqual([expect.objectContaining({ dataMode: "demo" })]);
    expect(await geocoder.geocode("Springfield, IL")).toBeNull();
  });

  it("returns no demo location data for unsupported locations", async () => {
    expect(await createDemoLaborMarketProvider().getOccupationSnapshot("nursing", "New York")).toBeNull();
    expect(await createDemoWorkforceResourceProvider().searchResources("New York")).toEqual([]);
    expect(await createDemoWorkforceResourceProvider().searchResources("Springfield, IL")).toEqual([]);
    expect(await createDemoGeocodingProvider().geocode("New York")).toBeNull();
    expect(await createDemoGeocodingProvider().geocode("Springfield, IL")).toBeNull();
  });

  it("scopes statewide resource searches to statewide fixtures", async () => {
    const resources = await createDemoWorkforceResourceProvider().searchResources("Illinois");
    expect(resources.length).toBeGreaterThan(0);
    expect(resources.every((resource) => resource.location === "Illinois")).toBe(true);
  });

  it("returns demo agency and support resources by type", async () => {
    const provider = createDemoWorkforceResourceProvider();
    const nonprofit = await provider.searchResources("Chicago", { provider: "Telos Careers demo support", tag: "community support" });
    const recruiter = await provider.searchResources("Chicago", { provider: "Telos Careers demo support", tag: "referrals" });
    expect(nonprofit).toHaveLength(1);
    expect(nonprofit[0]).toMatchObject({ type: "nonprofit", provenance: { dataMode: "demo" } });
    expect(recruiter).toHaveLength(1);
    expect(recruiter[0]).toMatchObject({ type: "recruiter", provenance: { dataMode: "demo" } });
  });
});
