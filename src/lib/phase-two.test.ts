import { describe, expect, it } from "vitest";
import { createDemoRepositories } from "@/data/seed";
import { calculatePlacementFee, createPaymentPlan, createPlacementInvoice } from "@/lib/billing";
import { DEMO_EVENT_SOURCE, discoverEventsNear, searchResourcesNear } from "@/lib/discovery";
import { createDemoCareerOneStopProvider, createDemoGeocodingProvider, createDemoONETProvider, createDemoPaymentProvider, createDemoSchedulingProvider, getIntegrationStatuses } from "@/lib/integrations";
import { createFollowUps, summarizeEventOutcome, summarizePipeline, tagAttendee } from "@/lib/workflows";

describe("persistence-ready demo seed", () => {
  it("seeds records across the candidate, recruiting, event, and payment surfaces", () => {
    const repositories = createDemoRepositories();
    expect(repositories.candidates.get("cand-demo")?.resumeId).toBe("resume-demo");
    expect(repositories.resumes.get("resume-demo")?.candidateId).toBe("cand-demo");
    expect(repositories.jobOrders.get("order-1")?.feeTermsId).toBe("fee-1");
    expect(repositories.submissions.get("submission-1")?.status).toBe("submitted");
    expect(repositories.interviews.list()).toHaveLength(1);
    expect(repositories.agreements.list()).toHaveLength(2);
    expect(repositories.paymentPlans.get("plan-inv-1")?.installmentAmount).toBe(5400);
    expect(repositories.paymentPlans.get("plan-inv-1")?.installmentSchedule).toEqual([
      expect.objectContaining({ installmentNumber: 1, amount: 5400, dueDate: "2026-10-15", status: "pending" }),
      expect.objectContaining({ installmentNumber: 2, amount: 5400, dueDate: "2026-11-15", status: "pending" }),
    ]);
    expect(repositories.trainingPrograms.list()).toHaveLength(1);
  });
});

describe("location discovery", () => {
  it("returns nearby resources in distance order and filters statewide records out of a radius", async () => {
    const provider = createDemoCareerOneStopProvider();
    const result = await searchResourcesNear({ location: "Chicago, IL", radiusMiles: 25 }, { geocoder: createDemoGeocodingProvider(), resources: provider, training: provider });
    expect(result.center?.latitude).toBe(41.8781);
    expect(result.resources.every((resource) => resource.location === "Chicago, IL")).toBe(true);
    expect(result.resources[0]?.name).toContain("American Job Center");
    expect(result.trainingPrograms).toHaveLength(1);
    expect(result.trainingPrograms[0]?.credential).toBe("IT Support Certificate");
  });

  it("separates training filters from workforce resources and applies provider filters", async () => {
    const provider = createDemoCareerOneStopProvider();
    const trainingResult = await searchResourcesNear({ location: "Chicago, IL", radiusMiles: 25, category: "training", keyword: "IT Support Specialist", provider: "CareerOneStop demo" }, { geocoder: createDemoGeocodingProvider(), resources: provider, training: provider });
    expect(trainingResult.resources).toEqual([]);
    expect(trainingResult.trainingPrograms).toEqual([expect.objectContaining({ id: "training-1", dataMode: "demo" })]);

    const noProviderMatch = await searchResourcesNear({ location: "Chicago, IL", radiusMiles: 25, provider: "unknown-source" }, { geocoder: createDemoGeocodingProvider(), resources: provider, training: provider });
    expect(noProviderMatch.resources).toEqual([]);
    expect(noProviderMatch.trainingPrograms).toEqual([]);
  });

  it("keeps explicit type filters from leaking across typed outputs", async () => {
    const provider = createDemoCareerOneStopProvider();
    const eventResult = await searchResourcesNear({ location: "Chicago, IL", radiusMiles: 25, resourceTypes: ["event"] }, { geocoder: createDemoGeocodingProvider(), resources: provider, training: provider });
    expect(eventResult.resources).toEqual([]);
    expect(eventResult.trainingPrograms).toEqual([]);

    const resourceResult = await searchResourcesNear({ location: "Chicago, IL", radiusMiles: 25, resourceTypes: ["american-job-center"] }, { geocoder: createDemoGeocodingProvider(), resources: provider, training: provider });
    expect(resourceResult.resources).toEqual([expect.objectContaining({ type: "american-job-center" })]);
    expect(resourceResult.trainingPrograms).toEqual([]);
  });

  it("returns an honest empty result for an unsupported location", async () => {
    const result = await searchResourcesNear({ location: "New York, NY", radiusMiles: 25 }, { geocoder: createDemoGeocodingProvider(), resources: createDemoCareerOneStopProvider() });
    expect(result.center).toBeNull();
    expect(result.resources).toEqual([]);
    expect(result.message).toContain("not available");
    expect(result.trainingPrograms).toEqual([]);
  });

  it("discovers events using the same map boundary", async () => {
    const repositories = createDemoRepositories();
    const result = await discoverEventsNear(repositories.events.list(), "Chicago", 25, createDemoGeocodingProvider());
    expect(result.events.map((event) => event.id)).toEqual(["event-1"]);
  });

  it("filters events using the displayed demo calendar source", async () => {
    const repositories = createDemoRepositories();
    const result = await discoverEventsNear(repositories.events.list(), "Chicago", 25, createDemoGeocodingProvider(), { provider: DEMO_EVENT_SOURCE });
    expect(result.source).toBe(DEMO_EVENT_SOURCE);
    expect(result.events.map((event) => event.id)).toEqual(["event-1"]);
  });
});

describe("event and CRM outcomes", () => {
  it("deduplicates attendee tags and counts measurable outcomes", () => {
    const repositories = createDemoRepositories();
    const attendee = repositories.eventAttendees.get("attendee-1")!;
    const tagged = tagAttendee(tagAttendee(attendee, "lead"), "lead");
    const outcome = summarizeEventOutcome("event-1", [tagged, { ...attendee, id: "attendee-2", contactType: "employer", tags: ["lead"], checkedIn: true }], [{ eventId: "event-1" }, { eventId: "other-event" }], [{ eventId: "event-1" }]);
    expect(tagged.tags.filter((tag) => tag === "lead")).toHaveLength(1);
    expect(outcome).toMatchObject({ attendeeCount: 2, employerLeads: 1, candidateReferrals: 0, interviewsScheduled: 1, placementsAttributed: 1 });
  });

  it("deduplicates follow-up contacts before persistence", () => {
    const followUps = createFollowUps("event-1", [
      { contactId: "cand-demo", contactType: "candidate" },
      { contactId: "cand-demo", contactType: "candidate" },
    ], "2026-09-20T15:00:00Z");
    expect(followUps).toHaveLength(1);
  });

  it("summarizes next actions for every active pipeline stage", () => {
    const summary = summarizePipeline(createDemoRepositories().applications.list());
    expect(summary.counts.placed).toBe(1);
    expect(summary.counts.consent).toBe(1);
    expect(summary.nextActions.find((action) => action.applicationId === "app-2")?.action).toContain("consent");
  });
});

describe("legal and payment contracts", () => {
  it("calculates employer fees and keeps payment plans deterministic", () => {
    const repositories = createDemoRepositories();
    const placement = repositories.placements.get("placement-1")!;
    const terms = repositories.feeTerms.get("fee-1")!;
    expect(calculatePlacementFee(placement.salary, terms)).toBe(10800);
    const invoice = createPlacementInvoice(placement, terms, "2026-09-15", "2026-09-04T00:00:00Z");
    expect(invoice.amount).toBe(10800);
    expect(() => createPlacementInvoice(placement, terms, "2026-02-30", "2026-09-04T00:00:00Z")).toThrow("Invoice due date");
    expect(() => createPlacementInvoice(placement, terms, "2026-09-15", "2026-09-04T00:00:00+00:00")).toThrow("Invoice issuedAt");
    expect(createPaymentPlan(invoice, 2, "2026-10-15").installmentAmount).toBe(5400);
    const unevenPlan = createPaymentPlan({ ...invoice, amount: 100 }, 3, "2026-10-15");
    expect(unevenPlan.installmentAmounts).toEqual([33.33, 33.33, 33.34]);
    expect(unevenPlan.installmentSchedule.map((installment) => installment.amount)).toEqual([33.33, 33.33, 33.34]);
    expect(unevenPlan.installmentSchedule.reduce((total, installment) => total + installment.amount, 0)).toBe(100);
    expect(createPaymentPlan(invoice, 2, "2026-01-31").installmentSchedule.map((installment) => installment.dueDate)).toEqual(["2026-01-31", "2026-02-28"]);
    expect(() => createPaymentPlan({ ...invoice, amount: -1 }, 2, "2026-10-15")).toThrow("Invoice amount must be a non-negative number");
    expect(() => createPaymentPlan({ ...invoice, amount: Number.NaN }, 2, "2026-10-15")).toThrow("Invoice amount must be a non-negative number");
    expect(() => createPaymentPlan({ ...invoice, amount: 100.005 }, 2, "2026-10-15")).toThrow("Invoice amount must use at most two decimal places");
    expect(terms.attorneyReviewRequired).toBe(true);
  });
});

describe("provider adapter boundaries", () => {
  it("keeps occupation and training adapters typed and in demo mode", async () => {
    const skills = await createDemoONETProvider().getOccupationSkills("IT Support Specialist");
    const training = await createDemoCareerOneStopProvider().searchTraining("Illinois");
    expect(skills?.provenance.dataMode).toBe("demo");
    expect(skills?.skills).toContain("ticketing");
    expect(training[0]?.provider).toBe("Chicago Skills Collaborative");
    expect(training[0]?.credential).toBe("IT Support Certificate");
    expect(training[0]?.dataMode).toBe("demo");
    expect((await createDemoCareerOneStopProvider().searchTraining("Chicago, IL"))).toHaveLength(1);
    expect(getIntegrationStatuses({}).find((status) => status.name === "O*NET")?.capabilities).toContain("skill normalization");
  });

  it("preserves demo geocoder provenance for map coordinates", async () => {
    const coordinates = await createDemoGeocodingProvider().geocode("Chicago, IL");
    expect(coordinates).toMatchObject({ latitude: 41.8781, longitude: -87.6298, provenance: { provider: "Maps demo", dataMode: "demo" } });
    expect(coordinates?.provenance.sourceContext).toContain("Demo coordinates");
  });

  it("keeps payment and scheduling adapters safe without external credentials", async () => {
    const repositories = createDemoRepositories();
    const invoice = repositories.invoices.get("inv-1")!;
    const payment = await createDemoPaymentProvider().createInvoice(invoice);
    const availability = await createDemoSchedulingProvider().listAvailability("app-1");
    expect(payment.provenance.dataMode).toBe("demo");
    expect(payment.externalId).toBe("demo-inv-1");
    expect(availability.slots[0]?.timezone).toBe("America/Chicago");
    expect(getIntegrationStatuses({}).map((status) => status.name)).toContain("Payments");
  });
});
