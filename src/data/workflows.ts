import type { Application, CareerEvent, Employer, Invoice, Placement, Recruiter } from "@/types/domain";

export const demoEmployer: Employer = { id: "emp-1", name: "Northside Health Group", industry: "Healthcare", location: "Chicago, IL", contactName: "Maya Patel", status: "active" };
export const demoEmployerTwo: Employer = { id: "emp-2", name: "Loop Logistics", industry: "Logistics", location: "United States", contactName: "Demo hiring team", status: "active" };
export const demoEmployerThree: Employer = { id: "emp-3", name: "Lakefront Manufacturing", industry: "Manufacturing", location: "Evanston, IL", contactName: "Demo hiring team", status: "active" };
export const demoRecruiter: Recruiter = { id: "rec-1", name: "Avery Brooks", email: "avery@example.test", agencyId: "agency-1", active: true };
export const demoApplications: Application[] = [
  { id: "app-1", candidateId: "cand-demo", jobId: "job-1", stage: "placed", appliedAt: "2026-08-20T00:00:00Z", ownerId: "rec-1", notes: ["Hiring manager confirmed transferable support experience"], consentStatus: "granted", consentSource: "signed representation agreement", consentActor: "cand-demo", consentAt: "2026-08-20T14:30:00Z", consentReason: "Candidate approved Northside Health Group submission", authorizedSubmission: { reason: "Candidate approved Northside Health Group submission", actor: "cand-demo", timestamp: "2026-08-20T14:30:00Z", consentSource: "signed representation agreement" } },
  { id: "app-2", candidateId: "cand-demo", jobId: "job-1", stage: "consent", appliedAt: "2026-08-25T00:00:00Z", ownerId: "rec-1", notes: ["Representation agreement sent"] },
  { id: "app-3", candidateId: "cand-demo", jobId: "job-3", stage: "review", appliedAt: "2026-09-01T00:00:00Z", ownerId: "rec-1", notes: ["Recruiter intake context is available for packet preparation"] },
];
export const demoEvents: CareerEvent[] = [{ id: "event-1", name: "Chicago Tech Career Clinic", host: "Telos Careers", startsAt: "2026-09-18T23:00:00Z", location: "Chicago, IL", latitude: 41.8837, longitude: -87.6324, tags: ["resume review", "recruiter office hours"], capacity: 80 }];
export const demoPlacement: Placement = { id: "placement-1", applicationId: "app-1", startDate: "2026-08-21", salary: 72000, feeAmount: 10800, guaranteeDays: 90, status: "active" };
export const demoInvoice: Invoice = { id: "inv-1", placementId: "placement-1", amount: 10800, dueDate: "2026-09-15", status: "pending" };
