import { NextResponse } from "next/server";
import { financeDocumentRequestSchema } from "@/lib/contracts";
import { authErrorResponse, getAuthSession, hasAuthorizedSubmission, requireRole } from "@/lib/auth";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { createDemoPaymentProvider } from "@/lib/integrations";
import { assertWorkflowDocumentLinkage, createWorkflowDocument, paymentCapability, recordDemoPayment, reviewWorkflowDocument, visibleInvoices, visibleWorkflowDocuments } from "@/lib/phase-ten";

function denied(session: ReturnType<typeof getAuthSession>, roles: Parameters<typeof requireRole>[1]) {
  const access = requireRole(session, roles);
  if (access.allowed) return undefined;
  const response = authErrorResponse(access);
  return NextResponse.json(response.body, { status: response.status });
}

export function GET(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  if (!session) return denied(session, ["recruiter", "employer", "candidate"]);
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
    message: session.actor.role === "candidate" ? "Candidate view includes only your submission-consent document; employer billing is private." : "Payment records are demo workflow state until a live processor is approved.",
  });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = financeDocumentRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid payment or document action", details: parsed.error.flatten() }, { status: 400 });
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
  try {
    if (data.action === "initiate-payment") {
      const invoice = repositories.invoices.get(data.invoiceId);
      if (!invoice) return NextResponse.json({ error: "invoice not found", invoiceId: data.invoiceId }, { status: 404 });
      const provider = await createDemoPaymentProvider().createInvoice(invoice);
      return NextResponse.json({ invoice, initiation: provider, paymentCapability: paymentCapability(), dataMode: backend.config.mode, message: "Demo payment initiation recorded; no processor charge was created." }, { status: 201 });
    }
    if (data.action === "record-demo-payment") {
      const invoice = repositories.invoices.get(data.invoiceId);
      if (!invoice) return NextResponse.json({ error: "invoice not found", invoiceId: data.invoiceId }, { status: 404 });
      const paymentPlan = data.paymentPlanId ? repositories.paymentPlans.get(data.paymentPlanId) : repositories.paymentPlans.list().find((plan) => plan.invoiceId === invoice.id);
      if (data.paymentPlanId && !paymentPlan) return NextResponse.json({ error: "payment plan not found", paymentPlanId: data.paymentPlanId }, { status: 404 });
      if (paymentPlan && paymentPlan.invoiceId !== invoice.id) return NextResponse.json({ error: "payment plan is not linked to this invoice" }, { status: 422 });
      const result = await recordDemoPayment({ invoice, paymentPlan, installmentId: data.installmentId, amount: data.amount, recordedAt: data.recordedAt ?? new Date().toISOString(), existingRecordIds: repositories.paymentRecords.list().map((record) => record.id) });
      repositories.invoices.save(result.invoice);
      if (result.paymentPlan) repositories.paymentPlans.save(result.paymentPlan);
      repositories.paymentRecords.save(result.payment);
      return NextResponse.json({ ...result, paymentCapability: paymentCapability(), dataMode: backend.config.mode, message: "Demo payment state recorded. No processor charge was created." }, { status: 201 });
    }
    if (data.action === "generate-document") {
      const application = data.applicationId ? repositories.applications.get(data.applicationId) : undefined;
      if (data.applicationId && !application) return NextResponse.json({ error: "application not found", applicationId: data.applicationId }, { status: 404 });
      const job = data.jobId ? repositories.jobs.get(data.jobId) : application ? repositories.jobs.get(application.jobId) : undefined;
      if (data.jobId && !job) return NextResponse.json({ error: "job not found", jobId: data.jobId }, { status: 404 });
      const candidateId = data.candidateId ?? application?.candidateId;
      const employerId = data.employerId ?? job?.employerId;
      if (data.candidateId && !repositories.candidates.get(data.candidateId)) return NextResponse.json({ error: "candidate not found", candidateId: data.candidateId }, { status: 404 });
      if (data.employerId && !repositories.employers.get(data.employerId)) return NextResponse.json({ error: "employer not found", employerId: data.employerId }, { status: 404 });
      if (application && data.kind !== "candidate-submission-consent" && !hasAuthorizedSubmission(application, repositories)) return NextResponse.json({ error: "document requires a consent-backed employer submission" }, { status: 403 });
      if (application && data.kind === "candidate-submission-consent" && candidateId !== application.candidateId) return NextResponse.json({ error: "candidate does not match application" }, { status: 422 });
      if (data.placementId && !repositories.placements.get(data.placementId)) return NextResponse.json({ error: "placement not found", placementId: data.placementId }, { status: 404 });
      if (data.invoiceId && !repositories.invoices.get(data.invoiceId)) return NextResponse.json({ error: "invoice not found", invoiceId: data.invoiceId }, { status: 404 });
      assertWorkflowDocumentLinkage(data, repositories);
      const document = createWorkflowDocument({ id: `document-${data.kind}-${application?.id ?? data.invoiceId ?? Date.now()}`, kind: data.kind, generatedAt: data.generatedAt ?? new Date().toISOString(), versionLabel: data.versionLabel, candidateId, employerId, jobId: data.jobId ?? application?.jobId, applicationId: data.applicationId, placementId: data.placementId, invoiceId: data.invoiceId });
      repositories.documents.save(document);
      return NextResponse.json({ document, dataMode: backend.config.mode, message: "Demo document workflow record generated. Attorney review is still required." }, { status: 201 });
    }
    const document = repositories.documents.get(data.documentId);
    if (!document) return NextResponse.json({ error: "document not found", documentId: data.documentId }, { status: 404 });
    const updated = reviewWorkflowDocument(document, data.decision, data.note, data.reviewedAt ?? new Date().toISOString());
    repositories.documents.save(updated);
    return NextResponse.json({ document: updated, dataMode: backend.config.mode, message: data.decision === "approve" ? "Workflow review recorded; counsel approval is not represented by this demo action." : "Document marked rejected for follow-up before production use." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Payment or document action rejected" }, { status: 422 });
  }
}
