import type { AuthSession, DocumentKind, DocumentStatus, Invoice, PaymentPlan, PaymentRecord, WorkflowDocument } from "@/types/domain";
import { createDemoPaymentProvider, getPaymentCapability } from "@/lib/integrations";
import { assertValidDateTime } from "@/lib/validation";
import type { DemoRepositories } from "@/lib/repositories";
import { canEmployerAccessApplication, canEmployerAccessEmployer, canRecruiterAccessApplication, canRecruiterAccessJob, canRecruiterAccessJobOrder, hasAuthorizedSubmission } from "@/lib/auth";

export const documentKindLabels: Record<DocumentKind, string> = {
  "candidate-submission-consent": "Candidate submission consent",
  "employer-service-agreement": "Employer service agreement",
  "placement-invoice-agreement": "Placement and invoice agreement",
  "attorney-review": "Attorney review checklist",
};

export const documentSignerRoles: Record<DocumentKind, WorkflowDocument["requiredSignerRole"]> = {
  "candidate-submission-consent": "candidate",
  "employer-service-agreement": "employer",
  "placement-invoice-agreement": "employer",
  "attorney-review": "attorney",
};

export function assertMoneyAmount(amount: number, label = "Amount"): void {
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`${label} must be a non-negative number`);
  const cents = Math.round(amount * 100);
  if (Math.abs(amount * 100 - cents) > Number.EPSILON * Math.max(1, Math.abs(amount * 100))) throw new Error(`${label} must use at most two decimal places`);
}

const cents = (amount: number) => Math.round(amount * 100);
const fromCents = (amount: number) => amount / 100;

export function createWorkflowDocument(input: {
  id: string;
  kind: DocumentKind;
  generatedAt: string;
  versionLabel: string;
  mode?: "demo" | "live";
  candidateId?: string;
  employerId?: string;
  jobId?: string;
  applicationId?: string;
  placementId?: string;
  invoiceId?: string;
}): WorkflowDocument {
  assertValidDateTime(input.generatedAt, "Document generatedAt");
  if (!input.versionLabel.trim()) throw new Error("Document version label is required");
  if (input.kind === "candidate-submission-consent" && (!input.candidateId || !input.applicationId)) throw new Error("Candidate consent documents require a candidate and application");
  if (input.kind === "employer-service-agreement" && !input.employerId) throw new Error("Employer service agreements require an employer");
  if (input.kind === "placement-invoice-agreement" && (!input.employerId || !input.placementId || !input.invoiceId)) throw new Error("Placement and invoice agreements require an employer, placement, and invoice");
  return {
    id: input.id,
    kind: input.kind,
    status: "generated",
    versionLabel: input.versionLabel.trim(),
    generatedAt: input.generatedAt,
    requiredSignerRole: documentSignerRoles[input.kind],
    templateLabel: `${input.mode === "live" ? "" : "Demo "}${documentKindLabels[input.kind]} placeholder - attorney review required`,
    candidateId: input.candidateId,
    employerId: input.employerId,
    jobId: input.jobId,
    applicationId: input.applicationId,
    placementId: input.placementId,
    invoiceId: input.invoiceId,
    attorneyReviewRequired: true,
    attorneyReviewed: false,
    reviewNotes: ["Workflow placeholder only. This is not legal advice or a production legal template."],
  };
}

export function assertWorkflowDocumentLinkage(input: {
  candidateId?: string;
  employerId?: string;
  jobId?: string;
  applicationId?: string;
  placementId?: string;
  invoiceId?: string;
}, repositories: DemoRepositories) {
  const application = input.applicationId ? repositories.applications.get(input.applicationId) : undefined;
  const invoice = input.invoiceId ? repositories.invoices.get(input.invoiceId) : undefined;
  const placement = input.placementId ? repositories.placements.get(input.placementId) : invoice ? repositories.placements.get(invoice.placementId) : undefined;
  const applicationId = application?.id ?? placement?.applicationId;
  const linkedApplication = applicationId ? repositories.applications.get(applicationId) : undefined;
  const jobId = input.jobId ?? linkedApplication?.jobId;
  const job = jobId ? repositories.jobs.get(jobId) : undefined;
  const employerId = input.employerId ?? job?.employerId;

  if (applicationId && !linkedApplication) throw new Error("application linkage not found");
  if (jobId && !job) throw new Error("job linkage not found");
  if (input.placementId && !placement) throw new Error("placement linkage not found");
  if (input.invoiceId && !invoice) throw new Error("invoice linkage not found");
  if (placement && !linkedApplication) throw new Error("placement application linkage not found");
  if (invoice && !placement) throw new Error("invoice placement linkage not found");
  if (input.candidateId && !linkedApplication) throw new Error("candidate linkage requires an application");
  if (linkedApplication && input.candidateId && input.candidateId !== linkedApplication.candidateId) throw new Error("candidate is not linked to application");
  if (linkedApplication && input.jobId && input.jobId !== linkedApplication.jobId) throw new Error("job is not linked to application");
  if (application && input.applicationId && application.id !== input.applicationId) throw new Error("application linkage is invalid");
  if (job && employerId && job.employerId !== employerId) throw new Error("employer is not linked to job");
  if (placement && applicationId && placement.applicationId !== applicationId) throw new Error("placement is not linked to application");
  if (invoice && placement && invoice.placementId !== placement.id) throw new Error("invoice is not linked to placement");
  if (invoice && input.placementId && invoice.placementId !== input.placementId) throw new Error("invoice is not linked to placement");
  if (placement && linkedApplication && placement.applicationId !== linkedApplication.id) throw new Error("placement workflow is inconsistent");
  return {
    candidateId: input.candidateId ?? linkedApplication?.candidateId,
    employerId,
    jobId,
    applicationId: linkedApplication?.id,
    placementId: placement?.id,
    invoiceId: invoice?.id,
  };
}

export function canRecruiterAccessWorkflowDocument(session: AuthSession, document: Pick<WorkflowDocument, "employerId" | "jobId" | "applicationId" | "placementId" | "invoiceId">, repositories: DemoRepositories): boolean {
  if (session.actor.role !== "recruiter") return false;
  if (document.applicationId) {
    const application = repositories.applications.get(document.applicationId);
    return Boolean(application && canRecruiterAccessApplication(session, application, repositories));
  }
  if (document.jobId) {
    const job = repositories.jobs.get(document.jobId);
    return Boolean(job && (!document.employerId || job.employerId === document.employerId) && canRecruiterAccessJob(session, job, repositories));
  }
  if (document.employerId) return repositories.jobOrders.list().some((order) => order.employerId === document.employerId && canRecruiterAccessJobOrder(session, order, repositories));
  return false;
}

export function reviewWorkflowDocument(document: WorkflowDocument, decision: "approve" | "reject", note: string, reviewedAt: string): WorkflowDocument {
  assertValidDateTime(reviewedAt, "Attorney review timestamp");
  if (!note.trim()) throw new Error("Review note is required");
  const status: DocumentStatus = decision === "approve" ? "under-review" : "rejected";
  return { ...document, status, attorneyReviewed: true, attorneyReviewedAt: reviewedAt, reviewNotes: [...document.reviewNotes, note.trim()] };
}

export async function recordDemoPayment(input: {
  invoice: Invoice;
  paymentPlan?: PaymentPlan;
  installmentId?: string;
  amount: number;
  recordedAt: string;
  existingRecordIds: string[];
}): Promise<{ invoice: Invoice; paymentPlan?: PaymentPlan; payment: PaymentRecord }> {
  assertValidDateTime(input.recordedAt, "Payment recordedAt");
  assertMoneyAmount(input.invoice.amount, "Invoice amount");
  assertMoneyAmount(input.amount, "Payment amount");
  const invoiceCents = cents(input.invoice.amount);
  const paymentCents = cents(input.amount);
  let updatedPlan = input.paymentPlan;
  let installmentId = input.installmentId;
  if (updatedPlan) {
    const installment = installmentId ? updatedPlan.installmentSchedule.find((item) => item.id === installmentId) : updatedPlan.installmentSchedule.find((item) => item.status !== "paid");
    if (!installment) throw new Error("No unpaid payment-plan installment is available");
    if (installment.status === "paid") throw new Error("Payment-plan installment is already paid");
    if (paymentCents !== cents(installment.amount)) throw new Error("Payment amount must match the selected installment exactly");
    installmentId = installment.id;
    const schedule = updatedPlan.installmentSchedule.map((item) => item.id === installment.id ? { ...item, status: "paid" as const } : item);
    const complete = schedule.every((item) => item.status === "paid");
    updatedPlan = { ...updatedPlan, installmentSchedule: schedule, installmentAmount: schedule[0]?.amount, installmentAmounts: schedule.map((item) => item.amount), nextDueDate: complete ? undefined : schedule.find((item) => item.status !== "paid")?.dueDate, status: complete ? "paid" : "pending" };
  } else if (paymentCents !== invoiceCents) {
    throw new Error("Payment amount must match the invoice exactly");
  }
  const recordIdBase = `payment-${input.invoice.id}-${installmentId ?? "full"}`;
  const usedIds = new Set(input.existingRecordIds);
  let recordId = recordIdBase;
  let suffix = 2;
  while (usedIds.has(recordId)) recordId = `${recordIdBase}-${suffix++}`;
  const provider = await createDemoPaymentProvider().recordPayment({ invoiceId: input.invoice.id, amount: input.amount, currency: "USD", recordedAt: input.recordedAt });
  const payment: PaymentRecord = { id: recordId, invoiceId: input.invoice.id, paymentPlanId: updatedPlan?.id, installmentId, amount: fromCents(paymentCents), currency: "USD", status: "succeeded", recordedAt: input.recordedAt, providerMode: "demo", providerReference: provider.externalId };
  return { invoice: { ...input.invoice, status: updatedPlan?.status === "paid" || !updatedPlan ? "paid" : "pending" }, paymentPlan: updatedPlan, payment };
}

export function visibleWorkflowDocuments(session: AuthSession, repositories: DemoRepositories): WorkflowDocument[] {
  if (session.actor.role === "recruiter") return repositories.documents.list().filter((document) => canRecruiterAccessWorkflowDocument(session, document, repositories));
  if (session.actor.role === "candidate") return repositories.documents.list().filter((document) => document.candidateId === session.actor.candidateId && document.kind === "candidate-submission-consent");
  if (session.actor.role !== "employer") return [];
  const employerId = session.actor.employerId;
  if (!employerId) return [];
  return repositories.documents.list().filter((document) => {
    if (document.employerId !== employerId || !canEmployerAccessEmployer(session, document.employerId, repositories)) return false;
    if (!document.applicationId) return true;
    const application = repositories.applications.get(document.applicationId);
    return Boolean(application && canEmployerAccessApplication(session, application, repositories).allowed);
  });
}

export function visibleInvoices(session: AuthSession, repositories: DemoRepositories) {
  if (session.actor.role === "recruiter") return repositories.invoices.list().filter((invoice) => {
    const placement = repositories.placements.get(invoice.placementId);
    const application = placement ? repositories.applications.get(placement.applicationId) : undefined;
    return Boolean(application && canRecruiterAccessApplication(session, application, repositories));
  });
  if (session.actor.role !== "employer") return [];
  return repositories.invoices.list().filter((invoice) => {
    const placement = repositories.placements.get(invoice.placementId);
    const application = placement ? repositories.applications.get(placement.applicationId) : undefined;
    return Boolean(application && hasAuthorizedSubmission(application, repositories) && canEmployerAccessApplication(session, application, repositories).allowed);
  });
}

export function paymentCapability() {
  return getPaymentCapability();
}
