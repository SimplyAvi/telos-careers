import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { financeDocumentRequestSchema } from "@/lib/contracts";
import { authErrorResponse, canRecruiterAccessApplication, getAuthSession, hasAuthorizedSubmission, requireRole } from "@/lib/auth";
import { getRepositoryBackend, repositoryErrorResponse, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { createDemoPaymentProvider } from "@/lib/integrations";
import { assertWorkflowDocumentLinkage, canRecruiterAccessWorkflowDocument, createWorkflowDocument, paymentCapability, recordDemoPayment, reviewWorkflowDocument, visibleInvoices, visibleWorkflowDocuments } from "@/lib/phase-ten";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";

function denied(session: ReturnType<typeof getAuthSession>, roles: Parameters<typeof requireRole>[1]): NextResponse | undefined {
  const access = requireRole(session, roles);
  if (access.allowed) return undefined;
  const response = authErrorResponse(access);
  return NextResponse.json(response.body, { status: response.status });
}

function getFinanceDocuments(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  if (!session) return denied(session, ["recruiter", "employer", "candidate"])!;
  if (session.actor.role === "admin") return NextResponse.json({ paymentCapability: paymentCapability(), dataMode: backend.config.mode, auth: { mode: session.mode, role: session.actor.role }, documentCount: repositories.documents.list().length, message: "Admin oversight exposes payment readiness and aggregate document health only." });
  const invoices = visibleInvoices(session, repositories);
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
  const paymentPlans = repositories.paymentPlans.list().filter((plan) => invoiceIds.has(plan.invoiceId));
  const paymentRecords = repositories.paymentRecords.list().filter((record) => invoiceIds.has(record.invoiceId));
  const documents = visibleWorkflowDocuments(session, repositories);
  const queryDocumentId = new URL(request.url).searchParams.get("documentId")?.trim();
  if (queryDocumentId && !documents.some((document) => document.id === queryDocumentId)) return NextResponse.json({ error: "document not found", documentId: queryDocumentId }, { status: 404 });
  return NextResponse.json({
    paymentCapability: paymentCapability(),
    invoices,
    paymentPlans,
    paymentRecords,
    documents: queryDocumentId ? documents.filter((document) => document.id === queryDocumentId) : documents,
    dataMode: backend.config.mode,
    auth: { mode: session.mode, role: session.actor.role },
    message: session.actor.role === "candidate"
      ? "Candidate view includes only your submission-consent document; employer billing is private."
      : backend.config.mode === "demo"
        ? "Payment records are demo workflow state until a live processor is approved."
        : "Payment and document records are durable workflow state; no processor charge or document signing occurred.",
  });
}

async function postFinanceDocument(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = financeDocumentRequestSchema.safeParse(body);
  if (!parsed.success) {
    const validationBackend = getRepositoryBackend();
    const validationSession = getAuthSession(request, validationBackend.repositories);
    if (validationSession?.actor.role === "recruiter") recordActivityEvent(validationBackend.repositories, {
      actor: { id: validationSession.actor.id, role: validationSession.actor.role }, audience: ["recruiter", "admin"], visibility: "aggregate", scope: { recruiterId: validationSession.actor.recruiterId },
      operation: "system", status: "failed", technicalCode: "finance_workflow_validation", retryable: true,
      title: "Payment or document workflow needs a quick fix", message: "The workflow action is missing required information.", nextAction: "Review the action fields and try again.",
    });
    return NextResponse.json({ error: "Invalid payment or document action", details: parsed.error.flatten() }, { status: 400 });
  }
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  const access = requireRole(session, ["recruiter"]);
  if (!access.allowed) {
    const response = authErrorResponse(access);
    return NextResponse.json(response.body, { status: response.status });
  }
  const data = parsed.data;
  const actor = { id: session!.actor.id, role: session!.actor.role } as const;
  const operationId = newActivityOperationId(`finance-${data.action}`);
  const operation = data.action === "generate-document" || data.action === "review-document" ? "document-generation" as const : "payment" as const;
  const notify = (status: "started" | "success" | "failed", title: string, message: string, technicalCode: string, nextAction: string, retryable = false) => recordActivityEvent(repositories, {
    operationId, actor, scope: { recruiterId: session!.actor.recruiterId }, operation, status,
    title, message, technicalCode, nextAction, retryable, audience: ["recruiter", "admin"], visibility: "aggregate",
  });
  notify("started", operation === "payment" ? "Payment workflow started" : "Document workflow started", "Telos is checking the workflow record and its required links.", "finance_workflow_started", "Keep this tab open while the workflow is checked.");
  const failed = (response: NextResponse) => {
    notify("failed", "Payment or document workflow needs attention", "The workflow could not be completed with the information provided.", "finance_workflow_failed", "Review the required links and try again.", true);
    return response;
  };
  const isDemo = backend.config.mode === "demo";
  try {
    if (data.action === "initiate-payment") {
      if (!isDemo) return failed(NextResponse.json({ error: "Payment initiation is available only in demo mode", code: "payment_initiation_demo_mode_only", dataMode: backend.config.mode }, { status: 422 }));
      const invoice = repositories.invoices.get(data.invoiceId);
      if (!invoice) return failed(NextResponse.json({ error: "invoice not found", invoiceId: data.invoiceId }, { status: 404 }));
      if (!visibleInvoices(session!, repositories).some((item) => item.id === invoice.id)) return failed(NextResponse.json({ error: "invoice is outside this recruiter workspace", code: "recruiter_invoice_authorization_required" }, { status: 403 }));
      const provider = await createDemoPaymentProvider().createInvoice(invoice);
      notify("success", isDemo ? "Demo payment workflow ready" : "Payment workflow readiness recorded", isDemo ? "The payment workflow was recorded without creating a processor charge." : "The durable payment workflow is ready; no processor charge was created.", isDemo ? "payment_demo_ready" : "payment_workflow_ready", isDemo ? "Review the demo status before connecting a live processor." : "Review readiness before approving a processor integration.");
      return NextResponse.json({ invoice, initiation: provider, paymentCapability: paymentCapability(), dataMode: backend.config.mode, message: isDemo ? "Demo payment initiation recorded; no processor charge was created." : "Payment workflow readiness recorded; no processor charge was created." }, { status: 201 });
    }
    if (data.action === "record-demo-payment") {
      if (backend.config.mode !== "demo") return failed(NextResponse.json({ error: "Demo payment recording is available only in demo mode", code: "demo_payment_demo_mode_only", dataMode: backend.config.mode }, { status: 422 }));
      const invoice = repositories.invoices.get(data.invoiceId);
      if (!invoice) return failed(NextResponse.json({ error: "invoice not found", invoiceId: data.invoiceId }, { status: 404 }));
      if (!visibleInvoices(session!, repositories).some((item) => item.id === invoice.id)) return failed(NextResponse.json({ error: "invoice is outside this recruiter workspace", code: "recruiter_invoice_authorization_required" }, { status: 403 }));
      const paymentPlan = data.paymentPlanId ? repositories.paymentPlans.get(data.paymentPlanId) : repositories.paymentPlans.list().find((plan) => plan.invoiceId === invoice.id);
      if (data.paymentPlanId && !paymentPlan) return failed(NextResponse.json({ error: "payment plan not found", paymentPlanId: data.paymentPlanId }, { status: 404 }));
      if (paymentPlan && paymentPlan.invoiceId !== invoice.id) return failed(NextResponse.json({ error: "payment plan is not linked to this invoice" }, { status: 422 }));
      const result = await recordDemoPayment({ invoice, paymentPlan, installmentId: data.installmentId, amount: data.amount, recordedAt: data.recordedAt ?? new Date().toISOString(), existingRecordIds: repositories.paymentRecords.list().map((record) => record.id) });
      repositories.invoices.save(result.invoice);
      if (result.paymentPlan) repositories.paymentPlans.save(result.paymentPlan);
      repositories.paymentRecords.save(result.payment);
      notify("success", "Demo payment recorded", "The payment state was saved in the demo workflow; no processor charge was created.", "payment_demo_recorded", "Review the payment plan status and keep the demo label visible.");
      return NextResponse.json({ ...result, paymentCapability: paymentCapability(), dataMode: backend.config.mode, message: "Demo payment state recorded. No processor charge was created." }, { status: 201 });
    }
    if (data.action === "generate-document") {
      const application = data.applicationId ? repositories.applications.get(data.applicationId) : undefined;
      if (data.applicationId && !application) return failed(NextResponse.json({ error: "application not found", applicationId: data.applicationId }, { status: 404 }));
      if (application && !canRecruiterAccessApplication(session!, application, repositories)) return failed(NextResponse.json({ error: "application is outside this recruiter workspace", code: "recruiter_application_authorization_required" }, { status: 403 }));
      const job = data.jobId ? repositories.jobs.get(data.jobId) : application ? repositories.jobs.get(application.jobId) : undefined;
      if (data.jobId && !job) return failed(NextResponse.json({ error: "job not found", jobId: data.jobId }, { status: 404 }));
      const candidateId = data.candidateId ?? application?.candidateId;
      if (data.candidateId && !repositories.candidates.get(data.candidateId)) return failed(NextResponse.json({ error: "candidate not found", candidateId: data.candidateId }, { status: 404 }));
      if (data.employerId && !repositories.employers.get(data.employerId)) return failed(NextResponse.json({ error: "employer not found", employerId: data.employerId }, { status: 404 }));
      if (application && data.kind !== "candidate-submission-consent" && !hasAuthorizedSubmission(application, repositories)) return failed(NextResponse.json({ error: "document requires a consent-backed employer submission" }, { status: 403 }));
      if (application && data.kind === "candidate-submission-consent" && candidateId !== application.candidateId) return failed(NextResponse.json({ error: "candidate does not match application" }, { status: 422 }));
      if (data.placementId && !repositories.placements.get(data.placementId)) return failed(NextResponse.json({ error: "placement not found", placementId: data.placementId }, { status: 404 }));
      if (data.invoiceId && !repositories.invoices.get(data.invoiceId)) return failed(NextResponse.json({ error: "invoice not found", invoiceId: data.invoiceId }, { status: 404 }));
      const linkage = assertWorkflowDocumentLinkage(data, repositories);
      if (!canRecruiterAccessWorkflowDocument(session!, linkage, repositories)) return failed(NextResponse.json({ error: "document context is outside this recruiter workspace", code: "recruiter_document_authorization_required" }, { status: 403 }));
      const document = createWorkflowDocument({ id: `document-${data.kind}-${linkage.applicationId ?? linkage.invoiceId ?? Date.now()}`, kind: data.kind, generatedAt: data.generatedAt ?? new Date().toISOString(), versionLabel: data.versionLabel, mode: isDemo ? "demo" : "live", ...linkage });
      repositories.documents.save(document);
      notify("success", isDemo ? "Document workflow record generated" : "Durable document workflow record generated", isDemo ? "The demo document record is ready, with attorney review still required." : "The durable document workflow record is ready; attorney review is still required and no signing occurred.", "document_workflow_generated", "Review the attorney-review requirement before any production use.");
      return NextResponse.json({ document, dataMode: backend.config.mode, message: isDemo ? "Demo document workflow record generated. Attorney review is still required." : "Durable document workflow record generated. Attorney review is still required and no signing occurred." }, { status: 201 });
    }
    const document = repositories.documents.get(data.documentId);
    if (!document) return failed(NextResponse.json({ error: "document not found", documentId: data.documentId }, { status: 404 }));
    if (!visibleWorkflowDocuments(session!, repositories).some((item) => item.id === document.id)) return failed(NextResponse.json({ error: "document is outside this recruiter workspace", code: "recruiter_document_authorization_required" }, { status: 403 }));
    const updated = reviewWorkflowDocument(document, data.decision, data.note, data.reviewedAt ?? new Date().toISOString());
    repositories.documents.save(updated);
    notify("success", "Document review recorded", isDemo ? "The demo document workflow now reflects the selected review decision." : "The durable document workflow now reflects the selected review decision; counsel approval and signing remain separate.", "document_review_recorded", "Keep counsel approval separate from this workflow action.");
    return NextResponse.json({ document: updated, dataMode: backend.config.mode, message: data.decision === "approve" ? isDemo ? "Workflow review recorded; counsel approval is not represented by this demo action." : "Workflow review recorded; counsel approval and signing remain separate." : "Document marked rejected for follow-up before production use." });
  } catch (error) {
    const unavailable = repositoryErrorResponse(error);
    if (unavailable) return unavailable;
    notify("failed", "Payment or document workflow needs attention", "The workflow could not be completed with the information provided.", "finance_workflow_failed", "Review the required links and try again.", true);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Payment or document action rejected" }, { status: 422 });
  }
}

export const GET = guarded("GET /api/finance-documents", withRepositoryErrorBoundary(getFinanceDocuments));
export const POST = guarded("POST /api/finance-documents", withRepositoryErrorBoundary(postFinanceDocument));
