import { describe, expect, it } from "vitest";
import { createDemoRepositories } from "@/data/seed";
import { getPaymentCapability } from "@/lib/integrations";
import { createWorkflowDocument, recordDemoPayment, reviewWorkflowDocument, visibleInvoices, visibleWorkflowDocuments } from "@/lib/phase-ten";
import { getAuthSession } from "@/lib/auth";
import { calculatePlacementFee } from "@/lib/billing";
import type { AuthSession } from "@/types/domain";

describe("Phase 10 payment and document workflow", () => {
  it("reports payment readiness honestly and preserves exact installment cents", async () => {
    const repositories = createDemoRepositories();
    const invoice = repositories.invoices.get("inv-1")!;
    const plan = repositories.paymentPlans.get("plan-inv-1")!;
    const capability = getPaymentCapability({ PAYMENTS_PROVIDER: "stripe" });
    expect(capability).toMatchObject({ mode: "demo", dataMode: "demo", demoOnly: true, liveClientEnabled: false, readiness: "disabled" });

    const first = await recordDemoPayment({ invoice, paymentPlan: plan, amount: 5400, recordedAt: "2026-09-15T12:00:00Z", existingRecordIds: [] });
    expect(first.payment).toMatchObject({ amount: 5400, providerMode: "demo", status: "succeeded", installmentId: "plan-inv-1-1" });
    expect(first.invoice.status).toBe("pending");
    expect(first.paymentPlan?.installmentSchedule[0]?.status).toBe("paid");
    expect(first.paymentPlan?.nextDueDate).toBe("2026-11-15");
    const second = await recordDemoPayment({ invoice: first.invoice, paymentPlan: first.paymentPlan, amount: 5400, recordedAt: "2026-10-15T12:00:00Z", existingRecordIds: [first.payment.id] });
    expect(second.invoice.status).toBe("paid");
    expect(second.paymentPlan?.nextDueDate).toBeUndefined();
    expect(second.paymentPlan?.installmentSchedule.map((item) => item.amount)).toEqual([5400, 5400]);
    await expect(recordDemoPayment({ invoice, paymentPlan: plan, amount: 5400.001, recordedAt: "2026-09-15T12:00:00Z", existingRecordIds: [] })).rejects.toThrow("at most two decimal places");
    expect(() => calculatePlacementFee(72000, { id: "flat", basis: "flat-fee", flatAmount: 100.005, currency: "USD", guaranteeDays: 30, payer: "employer", attorneyReviewRequired: true })).toThrow("at most two decimal places");
  });

  it("generates attorney-review placeholders and records a bounded review status", () => {
    const document = createWorkflowDocument({ id: "document-test", kind: "placement-invoice-agreement", generatedAt: "2026-09-05T12:00:00Z", versionLabel: "demo-v1", employerId: "emp-1", placementId: "placement-1", invoiceId: "inv-1" });
    expect(document).toMatchObject({ status: "generated", attorneyReviewRequired: true, attorneyReviewed: false, requiredSignerRole: "employer" });
    expect(document.templateLabel).toContain("attorney review required");
    const reviewed = reviewWorkflowDocument(document, "approve", "Workflow review complete; counsel must still approve production terms.", "2026-09-05T13:00:00Z");
    expect(reviewed).toMatchObject({ status: "under-review", attorneyReviewed: true, attorneyReviewedAt: "2026-09-05T13:00:00Z" });
    expect(reviewed.reviewNotes.at(-1)).toContain("counsel");
    expect(createWorkflowDocument({ id: "document-live-test", kind: "attorney-review", generatedAt: "2026-09-05T12:00:00Z", versionLabel: "live-v1", employerId: "emp-1", mode: "live" }).templateLabel).not.toMatch(/^Demo /);
  });

  it("keeps document and billing visibility inside role boundaries", () => {
    const repositories = createDemoRepositories();
    const recruiter = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "recruiter" } }), repositories)!;
    const employer = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "employer" } }), repositories)!;
    const candidate = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "candidate" } }), repositories)!;
    expect(visibleInvoices(recruiter, repositories)).toHaveLength(1);
    expect(visibleInvoices(employer, repositories)).toHaveLength(1);
    expect(visibleInvoices(candidate, repositories)).toHaveLength(0);
    expect(visibleWorkflowDocuments(recruiter, repositories)).toHaveLength(4);
    expect(visibleWorkflowDocuments(employer, repositories).every((document) => document.employerId === "emp-1")).toBe(true);
    expect(visibleWorkflowDocuments(candidate, repositories).every((document) => document.kind === "candidate-submission-consent")).toBe(true);
  });

  it("blocks provider employers from seeing same-ID records in another organization", () => {
    const repositories = createDemoRepositories();
    repositories.employers.save({ ...repositories.employers.get("emp-1")!, organizationId: "org-other" });
    repositories.documents.save(createWorkflowDocument({ id: "document-cross-org-employer", kind: "employer-service-agreement", generatedAt: "2026-09-05T12:00:00Z", versionLabel: "live-v1", employerId: "emp-1", mode: "live" }));
    const employer: AuthSession = { mode: "provider", persona: "live-session", actor: { id: "employer-user", displayName: "Employer", role: "employer", employerId: "emp-1", organizationId: "org-current" } };
    expect(visibleWorkflowDocuments(employer, repositories)).toEqual([]);
  });
});
