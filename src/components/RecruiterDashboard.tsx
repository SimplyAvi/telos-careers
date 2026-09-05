"use client";

import { useEffect, useMemo, useState } from "react";
import { getDemoAuthHeaders } from "@/lib/demo-auth-client";
import type { PipelineStage } from "@/types/domain";

type ApplicationRow = {
  id: string; candidateId: string; jobId: string; stage: PipelineStage; consentStatus?: string; consentAt?: string;
  candidate?: { name: string; location: string; targetTitle: string; email?: string };
  job?: { title: string; employer?: string; workMode: string };
  submission?: { status: string; submittedAt?: string };
};
type CrmData = {
  applications: ApplicationRow[];
  candidates: Array<{ id: string; name: string; targetTitle: string; location: string }>;
  jobs: Array<{ id: string; title: string; employer: string; workMode: string }>;
  summary: { counts: Record<PipelineStage, number>; active: number; total: number; nextActions: Array<{ applicationId: string; stage: PipelineStage; action: string }> };
  jobOrders: Array<{ id: string; title: string; employerId: string; openings: number; status: string }>;
  interviews: Array<{ id: string; applicationId: string; scheduledAt: string; format: string; status: string }>;
  invoices: Array<{ id: string; amount: number; dueDate: string; status: string }>;
  paymentPlans: Array<{ id: string; invoiceId: string; installments: number; nextDueDate?: string; status: string; installmentSchedule: Array<{ id: string; amount: number; status: string }> }>;
  followUps: Array<{ id: string; applicationId: string; dueAt: string; channel: string; note: string; status: string }>;
  dataMode: string;
  paymentCapability?: { provider: string; mode: string; readiness: string; dataMode: string; liveClientEnabled: boolean; demoOnly: boolean; fallbackReason: string };
  documents: Array<{ id: string; kind: string; status: string; versionLabel: string; generatedAt: string; requiredSignerRole: string; templateLabel: string; applicationId?: string; invoiceId?: string; attorneyReviewRequired: boolean; attorneyReviewed: boolean; reviewNotes: string[] }>;
  paymentRecords: Array<{ id: string; invoiceId: string; amount: number; status: string; recordedAt: string; providerMode: string }>;
};

const nextStage: Partial<Record<PipelineStage, PipelineStage>> = { submitted: "interview", interview: "offer", offer: "placed" };
const dateLabel = (value: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(value));

export function RecruiterDashboard() {
  const [data, setData] = useState<CrmData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [taskApplicationId, setTaskApplicationId] = useState("");
  const [taskNote, setTaskNote] = useState("Follow up on candidate availability.");
  const [taskDueAt, setTaskDueAt] = useState("2026-09-10T11:00");
  const [scheduleApplicationId, setScheduleApplicationId] = useState("");
  const [scheduleAt, setScheduleAt] = useState("2026-09-10T15:00");
  const [scheduleFormat, setScheduleFormat] = useState("video");
  const [shortlistCandidateId, setShortlistCandidateId] = useState("");
  const [shortlistJobId, setShortlistJobId] = useState("");
  const [shortlistReason, setShortlistReason] = useState("Strong match for the role requirements.");

  const load = async () => {
    const [crmResponse, financeResponse] = await Promise.all([
      fetch("/api/crm-pipeline", { headers: getDemoAuthHeaders() }),
      fetch("/api/finance-documents", { headers: getDemoAuthHeaders() }),
    ]);
    const body = await crmResponse.json();
    const financeBody = await financeResponse.json();
    if (!crmResponse.ok) throw new Error(body.error || "Recruiter workspace could not be loaded.");
    if (!financeResponse.ok) throw new Error(financeBody.error || "Payment and document status could not be loaded.");
    setData({ ...body, ...financeBody, documents: financeBody.documents ?? [], paymentRecords: financeBody.paymentRecords ?? [] });
    setTaskApplicationId((current) => current || body.applications[0]?.id || "");
    setScheduleApplicationId((current) => current || body.applications[0]?.id || "");
    setShortlistCandidateId((current) => current || body.candidates[0]?.id || "");
    setShortlistJobId((current) => current || body.jobs[0]?.id || "");
  };
  useEffect(() => { load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Recruiter workspace could not be loaded.")); }, []);

  const act = async (key: string, payload: Record<string, unknown>) => {
    setBusy(key); setError(""); setNotice("");
    try {
      const response = await fetch("/api/crm-pipeline", { method: "POST", headers: { "Content-Type": "application/json", ...getDemoAuthHeaders() }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "That CRM action was not accepted.");
      setNotice(body.message || "CRM action recorded.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "That CRM action was not accepted."); }
    finally { setBusy(""); }
  };

  const financeAct = async (key: string, payload: Record<string, unknown>) => {
    setBusy(key); setError(""); setNotice("");
    try {
      const response = await fetch("/api/finance-documents", { method: "POST", headers: { "Content-Type": "application/json", ...getDemoAuthHeaders() }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Payment or document action was not accepted.");
      setNotice(body.message || "Finance or document action recorded.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Payment or document action was not accepted."); }
    finally { setBusy(""); }
  };

  const createTask = (event: React.FormEvent) => {
    event.preventDefault();
    const application = data?.applications.find((item) => item.id === taskApplicationId);
    if (!application) return setError("Choose an application before creating a follow-up.");
    void act("task", { action: "create-follow-up", applicationId: application.id, contactId: application.candidateId, contactType: "candidate", dueAt: new Date(taskDueAt).toISOString(), channel: "call", note: taskNote });
  };

  const scheduleInterview = (event: React.FormEvent) => {
    event.preventDefault();
    const application = data?.applications.find((item) => item.id === scheduleApplicationId);
    if (!application) return setError("Choose an application before scheduling an interview.");
    if (!scheduleAt) return setError("Choose an interview date and time.");
    void act("interview", { action: "schedule-interview", applicationId: application.id, scheduledAt: new Date(scheduleAt).toISOString(), format: scheduleFormat });
  };

  const shortlist = (event: React.FormEvent) => {
    event.preventDefault();
    if (!shortlistCandidateId) return setError("Choose a candidate before shortlisting.");
    if (!shortlistJobId) return setError("Choose a job before shortlisting.");
    if (!shortlistReason.trim()) return setError("Add a reason before shortlisting.");
    void act("shortlist", { action: "shortlist", candidateId: shortlistCandidateId, jobId: shortlistJobId, reason: shortlistReason.trim() });
  };

  const queue = useMemo(() => data?.applications ?? [], [data]);
  if (!data && !error) return <section className="card dashboardLoading" aria-live="polite">Loading recruiter operations workspace...</section>;
  if (error && !data) return <section className="card formAlert error" role="alert">{error}</section>;
  if (!data) return null;
  const invoice = data.invoices[0];
  const plan = invoice ? data.paymentPlans.find((item) => item.id === `plan-${invoice.id}`) : undefined;
  const nextInstallment = plan?.installmentSchedule.find((item) => item.status !== "paid");
  const nextPaymentAmount = nextInstallment?.amount ?? invoice?.amount;

  return (
    <section className="crmDashboard" aria-labelledby="recruiter-dashboard-title">
      <div className="dashboardHeading"><div><p className="eyebrow">Operations console</p><h2 id="recruiter-dashboard-title">Recruiter command center</h2><p>Keep every candidate decision, employer handoff, and next action traceable from one queue.</p></div><span className="dataBadge">{data.dataMode} mode</span></div>
      {error ? <p className="formAlert error" role="alert">{error}</p> : null}
      {notice ? <p className="formAlert success" role="status">{notice}</p> : null}
      <div className="grid four crmMetrics"><article className="card metric"><span>Active pipeline</span><strong>{data.summary.active}</strong><small>{data.summary.total} applications tracked</small></article><article className="card metric"><span>Needs consent</span><strong>{data.summary.counts.consent}</strong><small>Candidate authorization checkpoint</small></article><article className="card metric"><span>Interviews</span><strong>{data.interviews.filter((item) => item.status === "scheduled").length}</strong><small>Scheduled conversations</small></article><article className="card metric"><span>Open follow-ups</span><strong>{data.followUps.filter((item) => item.status === "open").length}</strong><small>Tasks needing an owner</small></article></div>

      <div className="crmLayout">
        <section className="card crmQueue" aria-labelledby="queue-title"><div className="sectionHeading"><div><p className="eyebrow">Work queue</p><h3 id="queue-title">Candidate pipeline</h3></div><span className="mutedLabel">Consent evidence stays attached</span></div><div className="stageRail">{Object.entries(data.summary.counts).map(([stage, count]) => <span key={stage} className={count ? "active" : ""}>{stage} <strong>{count}</strong></span>)}</div>
          <div className="queueList">{queue.map((application) => {
            const candidateName = application.candidate?.name ?? application.candidateId;
            const action = application.stage === "new" ? { label: "Review", payload: { action: "review", applicationId: application.id } } : application.stage === "review" ? { label: "Request consent", payload: { action: "request-consent", applicationId: application.id } } : application.stage === "consent" && application.consentStatus !== "granted" ? { label: "Record consent", payload: { action: "record-consent", applicationId: application.id, consentSource: "signed representation agreement", consentAt: new Date().toISOString(), reason: "Candidate approved employer submission." } } : application.stage === "consent" ? { label: "Submit to employer", payload: { applicationId: application.id, nextStage: "submitted" } } : nextStage[application.stage] ? { label: `Advance to ${nextStage[application.stage]}`, payload: { applicationId: application.id, nextStage: nextStage[application.stage] } } : undefined;
            return <article className="queueRow" key={application.id}><div className="queueIdentity"><span className="avatar" aria-hidden="true">{candidateName.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span><div><strong>{candidateName}</strong><span>{application.job?.title ?? application.jobId} - {application.job?.employer ?? "Employer context pending"}</span><small>{application.id} - {application.job?.workMode ?? "work mode unknown"}</small></div></div><span className={`statusBadge status-${application.stage}`}>{application.stage}</span><div className="queueAction">{action ? <button type="button" className="secondaryButton" disabled={Boolean(busy)} onClick={() => void act(application.id, action.payload)}>{busy === application.id ? "Saving..." : action.label}</button> : <span className="mutedLabel">No action due</span>}</div></article>;
          })}</div>
          {queue.length === 0 ? <p className="emptyState">No applications are in the queue yet. Shortlist a candidate to begin a consent-aware workflow.</p> : null}
        </section>

        <aside className="crmSide"><section className="card" aria-labelledby="shortlist-title"><p className="eyebrow">Candidate intake</p><h3 id="shortlist-title">Shortlist for a job</h3><form className="taskForm" onSubmit={shortlist}><label>Candidate<select value={shortlistCandidateId} onChange={(event) => setShortlistCandidateId(event.target.value)} required><option value="">Choose a candidate</option>{data.candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} - {candidate.targetTitle}</option>)}</select></label><label>Job<select value={shortlistJobId} onChange={(event) => setShortlistJobId(event.target.value)} required><option value="">Choose a job</option>{data.jobs.map((job) => <option key={job.id} value={job.id}>{job.title} - {job.employer}</option>)}</select></label><label>Reason<textarea value={shortlistReason} onChange={(event) => setShortlistReason(event.target.value)} rows={2} required /></label><button className="primaryButton" type="submit" disabled={Boolean(busy)}>Shortlist candidate</button></form></section>
          <section className="card" aria-labelledby="task-title"><p className="eyebrow">Next action</p><h3 id="task-title">Create a follow-up</h3><form className="taskForm" onSubmit={createTask}><label>Application<select value={taskApplicationId} onChange={(event) => setTaskApplicationId(event.target.value)}>{queue.map((item) => <option key={item.id} value={item.id}>{item.id} - {item.candidate?.name ?? item.candidateId}</option>)}</select></label><label>Due <input type="datetime-local" value={taskDueAt} onChange={(event) => setTaskDueAt(event.target.value)} required /></label><label>Note<textarea value={taskNote} onChange={(event) => setTaskNote(event.target.value)} rows={3} required /></label><button className="primaryButton" type="submit" disabled={Boolean(busy)}>Create task</button></form></section>
          <section className="card" aria-labelledby="job-orders-title"><p className="eyebrow">Demand</p><h3 id="job-orders-title">Job orders</h3><ul className="crmList">{data.jobOrders.map((order) => <li key={order.id}><strong>{order.title}</strong><span>{order.openings} opening{order.openings === 1 ? "" : "s"} - {order.status}</span></li>)}</ul></section>
          <section className="card" aria-labelledby="schedule-title"><p className="eyebrow">Calendar</p><h3 id="schedule-title">Schedule an interview</h3><form className="taskForm" onSubmit={scheduleInterview}><label>Application<select value={scheduleApplicationId} onChange={(event) => setScheduleApplicationId(event.target.value)} required><option value="">Choose an application</option>{queue.map((item) => <option key={item.id} value={item.id}>{item.id} - {item.candidate?.name ?? item.candidateId}</option>)}</select></label><label>Date and time <input type="datetime-local" value={scheduleAt} onChange={(event) => setScheduleAt(event.target.value)} required /></label><label>Format<select value={scheduleFormat} onChange={(event) => setScheduleFormat(event.target.value)}><option value="video">Video</option><option value="phone">Phone</option><option value="onsite">Onsite</option></select></label><button className="primaryButton" type="submit" disabled={Boolean(busy)}>Schedule interview</button></form></section>
        </aside>
      </div>

      <div className="grid two"><section className="card" aria-labelledby="interviews-title"><div className="sectionHeading"><div><p className="eyebrow">Calendar</p><h3 id="interviews-title">Interview schedule</h3></div></div>{data.interviews.length ? <ul className="timeline">{data.interviews.map((item) => <li key={item.id}><span className="timelineDot" aria-hidden="true" /><div><strong>{dateLabel(item.scheduledAt)} - {item.format}</strong><small>{item.applicationId} - {item.status}</small></div></li>)}</ul> : <p className="emptyState">No interviews scheduled. Submit an authorized candidate to unlock scheduling.</p>}</section><section className="card" aria-labelledby="billing-title"><div className="sectionHeading"><div><p className="eyebrow">Revenue operations</p><h3 id="billing-title">Invoice and payment plan</h3></div><span className="statusBadge status-pending">Demo only</span></div>{data.paymentCapability ? <p className="workflowNotice"><strong>{data.paymentCapability.provider}</strong> is not connected. {data.paymentCapability.fallbackReason}</p> : null}{data.invoices.map((invoice) => <div className="financeRow" key={invoice.id}><div><strong>{invoice.id}</strong><span>${invoice.amount.toLocaleString()} - due {dateLabel(invoice.dueDate)}</span></div><span className={`statusBadge status-${invoice.status}`}>{invoice.status}</span></div>)}{data.paymentPlans.map((plan) => <div className="financeRow" key={plan.id}><div><strong>{plan.installments}-part payment plan</strong><span>{plan.nextDueDate ? `Next due ${dateLabel(plan.nextDueDate)}` : "Paid in full"} - exact cents preserved</span></div><span className={`statusBadge status-${plan.status}`}>{plan.status}</span></div>)}{invoice && plan && plan.status !== "paid" ? <button type="button" className="primaryButton" disabled={Boolean(busy)} onClick={() => void financeAct("payment", { action: "record-demo-payment", invoiceId: invoice.id, paymentPlanId: plan.id, amount: nextPaymentAmount, recordedAt: new Date().toISOString() })}>{busy === "payment" ? "Recording..." : `Record demo installment ($${nextPaymentAmount?.toLocaleString()})`}</button> : null}<small className="privacyNote">Demo payment state only. This control updates the local workflow and never charges a card or creates a processor transaction.</small></section></div>

      <section className="card workflowDocuments" aria-labelledby="documents-title"><div className="sectionHeading"><div><p className="eyebrow">Compliance workflow</p><h3 id="documents-title">Agreements and attorney review</h3><p>These are status records and placeholders for review. They are not legal advice or production-ready templates.</p></div><span className="statusBadge status-consent">Attorney review</span></div><div className="documentList">{data.documents.map((document) => <article className="documentRow" key={document.id}><div><strong>{document.kind.replaceAll("-", " ")}</strong><span>{document.versionLabel} - signer: {document.requiredSignerRole}</span><small>{document.templateLabel}</small></div><div className="documentMeta"><span className={`statusBadge status-${document.status}`}>{document.status}</span>{document.attorneyReviewed ? <span className="reviewedLabel">Review recorded</span> : <button type="button" className="secondaryButton" disabled={Boolean(busy)} onClick={() => void financeAct(document.id, { action: "review-document", documentId: document.id, decision: "approve", note: "Recruiter workflow review complete; counsel approval remains outside this demo.", reviewedAt: new Date().toISOString() })}>{busy === document.id ? "Saving..." : "Record review"}</button>}</div></article>)}</div><button type="button" className="secondaryButton" disabled={Boolean(busy)} onClick={() => void financeAct("generate-document", { action: "generate-document", kind: "placement-invoice-agreement", versionLabel: "demo-placement-invoice-v2", applicationId: "app-1", placementId: "placement-1", invoiceId: "inv-1", generatedAt: new Date().toISOString() })}>Generate placement agreement status</button></section>
    </section>
  );
}
