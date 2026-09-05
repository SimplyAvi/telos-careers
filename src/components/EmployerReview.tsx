"use client";

import { useEffect, useState } from "react";
import { getDemoAuthHeaders } from "@/lib/demo-auth-client";
import type { EmployerReviewItem } from "@/lib/employer-review";
export type { EmployerReviewItem } from "@/lib/employer-review";

export function EmployerReview({ applications: initialApplications }: { applications: EmployerReviewItem[] }) {
  const [applications, setApplications] = useState(initialApplications);
  const [finance, setFinance] = useState<{ documents: Array<{ id: string; kind: string; status: string; attorneyReviewRequired: boolean; attorneyReviewed: boolean }>; invoices: Array<{ id: string; amount: number; dueDate: string; status: string }>; paymentCapability?: { demoOnly: boolean } } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const load = async () => {
    const [response, financeResponse] = await Promise.all([
      fetch("/api/employer-candidates", { headers: getDemoAuthHeaders() }),
      fetch("/api/finance-documents", { headers: getDemoAuthHeaders() }),
    ]);
    const body = await response.json();
    const financeBody = await financeResponse.json();
    if (!response.ok) throw new Error(body.error || "Employer review could not be loaded.");
    if (!financeResponse.ok) throw new Error(financeBody.error || "Employer agreements could not be loaded.");
    setApplications(body.applications);
    setFinance(financeBody);
  };
  useEffect(() => { load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Employer review could not be loaded.")); }, []);

  const recordReview = async (applicationId: string, action: "interested" | "rejected") => {
    setBusy(applicationId); setError(""); setNotice("");
    try {
      const response = await fetch("/api/employer-candidates", { method: "POST", headers: { "Content-Type": "application/json", ...getDemoAuthHeaders() }, body: JSON.stringify({ action, applicationId, reason: action === "interested" ? "Employer requested next-step coordination." : "Employer declined this submission for the current opening." }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Employer decision was not recorded.");
      setNotice(body.message || "Employer decision recorded.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Employer decision was not recorded."); }
    finally { setBusy(""); }
  };

  return (
    <>
      <section className="card employerDashboard" aria-labelledby="employer-review-title">
      <div className="dashboardHeading"><div><p className="eyebrow">Employer review</p><h2 id="employer-review-title">Authorized candidates for your openings</h2><p>Review only candidates explicitly submitted to your job after their authorization was recorded. Private resume text, email, notes, and unrelated applications stay hidden.</p></div><span className="dataBadge dataBadgeWarm">Employer view</span></div>
      {error ? <p className="formAlert error" role="alert">{error}</p> : null}
      {notice ? <p className="formAlert success" role="status">{notice}</p> : null}
      {applications.length === 0 ? <p className="accessDenied" role="status"><span className="accessDeniedIcon" aria-hidden="true">i</span><span>No consented candidate submissions are available for this employer yet.</span></p> : <div className="employerReviewGrid">{applications.map(({ application, candidate, job, review }) => <article key={application.id} className="employerCandidateCard"><div className="sectionHeading"><div><span className="avatar" aria-hidden="true">{candidate.name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span><div><h3>{candidate.name}</h3><p>{job.title} - {job.workMode} - {candidate.location}</p></div></div><span className={`statusBadge status-${application.stage}`}>{application.stage}</span></div><dl><div><dt>Target roles</dt><dd>{(candidate.targetRoles ?? [candidate.targetTitle]).join(", ")}</dd></div><div><dt>Relevant skills</dt><dd>{candidate.skills.join(", ")}</dd></div><div><dt>Submitted</dt><dd>{application.submittedAt ?? "Not available"}</dd></div></dl>{review ? <p className="reviewState">Your last decision: <strong>{review.action}</strong>{review.reason ? ` - ${review.reason}` : ""}</p> : null}<div className="buttonRow"><button type="button" className="primaryButton" disabled={Boolean(busy)} onClick={() => void recordReview(application.id, "interested")}>{busy === application.id ? "Saving..." : "Interested"}</button><button type="button" className="secondaryButton" disabled={Boolean(busy)} onClick={() => void recordReview(application.id, "rejected")}>Not a fit</button></div><small className="privacyNote">Narrow action audit: employer actor, application, decision, reason, and UTC timestamp.</small></article>)}</div>}
      </section>
      {finance ? <section className="card employerFinance" aria-labelledby="employer-finance-title"><div className="sectionHeading"><div><p className="eyebrow">Placement records</p><h2 id="employer-finance-title">Agreements and invoice status</h2><p>Only records tied to consent-backed submissions for this employer are shown. Payment state is demo-only.</p></div><span className="statusBadge status-pending">Demo only</span></div><div className="grid two"><div><h3>Agreements</h3>{finance.documents.length ? <ul className="crmList">{finance.documents.map((document) => <li key={document.id}><strong>{document.kind.replaceAll("-", " ")}</strong><span>{document.status} - {document.attorneyReviewed ? "review recorded" : "attorney review required"}</span></li>)}</ul> : <p className="emptyState">No employer agreements are available for an authorized placement.</p>}</div><div><h3>Invoices</h3>{finance.invoices.length ? <ul className="crmList">{finance.invoices.map((invoice) => <li key={invoice.id}><strong>{invoice.id} - ${invoice.amount.toLocaleString()}</strong><span>Due {invoice.dueDate} - {invoice.status}</span></li>)}</ul> : <p className="emptyState">No employer billing records are visible for this workspace.</p>}</div></div><small className="privacyNote">Placeholder agreements require attorney review. Telos does not provide legal advice through this demo.</small></section> : null}
    </>
  );
}
