"use client";

import { useEffect, useMemo, useState } from "react";
import { getDemoAuthHeaders } from "@/lib/demo-auth-client";
import type { ApplicationAuditRecord, ApplicationDestination, ApplicationPacket, AssistedFormFillGuide, AuthRole, CoverLetterVersion, JobPosting, CandidateProfile } from "@/types/domain";

type PacketView = ApplicationPacket & { coverLetter?: CoverLetterVersion; guide?: AssistedFormFillGuide };
type WorkspaceData = { packets: PacketView[]; jobs: JobPosting[]; candidates: CandidateProfile[]; audit: ApplicationAuditRecord[]; destinations: ApplicationDestination[]; dataMode: string; persistence?: string };

const capabilityLabels: Record<ApplicationDestination["capability"], string> = {
  demo: "Demo submission",
  supported_api: "Official API - not configured",
  assisted_form_fill: "Assisted form-fill",
  unsupported: "Unsupported",
  needs_user_login: "Needs your login",
};

const statusLabels: Record<ApplicationPacket["status"], string> = {
  draft: "Draft",
  ready_for_review: "Ready for review",
  approved_by_candidate: "Approved by candidate",
  submitted: "Submitted",
  failed: "Failed",
  cancelled: "Cancelled",
};

function formatTimestamp(value?: string): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "Not recorded" : new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function ApplicationWorkspace({ role }: { role: Extract<AuthRole, "candidate" | "recruiter"> }) {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [selectedJobId, setSelectedJobId] = useState("");
  const [selectedPacketId, setSelectedPacketId] = useState("");
  const [selectedBatch, setSelectedBatch] = useState<string[]>([]);
  const [coverText, setCoverText] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/applications", { headers: { ...getDemoAuthHeaders(), accept: "application/json" }, cache: "no-store" });
      const body = await response.json() as WorkspaceData & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Application workspace could not be loaded.");
      setData(body);
      setSelectedJobId((current) => current || body.jobs[0]?.id || "");
      setSelectedPacketId((current) => current && body.packets.some((packet) => packet.id === current) ? current : body.packets[0]?.id || "");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Application workspace could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [role]);

  const selectedPacket = useMemo(() => data?.packets.find((packet) => packet.id === selectedPacketId), [data, selectedPacketId]);
  useEffect(() => setCoverText(selectedPacket?.coverLetter?.content ?? ""), [selectedPacketId, selectedPacket?.coverLetter?.content]);

  async function act(action: Record<string, unknown>, key: string, successMessage: string) {
    setBusy(key); setError(""); setNotice("");
    try {
      const response = await fetch("/api/applications", { method: "POST", headers: { "Content-Type": "application/json", ...getDemoAuthHeaders() }, body: JSON.stringify(action) });
      const body = await response.json() as { packet?: PacketView; packets?: PacketView[]; submission?: { status: string; message: string; nextAction: string }; guide?: AssistedFormFillGuide; message?: string; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Application action could not be completed.");
      setNotice(body.message ?? successMessage);
      if (body.packet) setSelectedPacketId(body.packet.id);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Application action could not be completed.");
    } finally {
      setBusy("");
    }
  }

  if (loading && !data) return <section className="card applicationLoading" role="status">Loading your application workspace...</section>;
  if (error && !data) return <section className="card formAlert error" role="alert">{error} <button type="button" className="inlineButton" onClick={() => void load()}>Try again</button></section>;
  if (!data) return null;

  const readyPackets = data.packets.filter((packet) => ["draft", "ready_for_review"].includes(packet.status));
  const currentJob = data.jobs.find((job) => job.id === selectedJobId);
  const recruiterCandidate = data.candidates[0];

  return (
    <section className="applicationWorkspace" aria-labelledby="application-workspace-title">
      <section className="applicationHero">
        <div><p className="eyebrow">Apply Hub</p><h2 id="application-workspace-title">Move from match to ready-to-submit</h2><p>Build a focused application packet from reviewed evidence, shape a cover letter, and keep control of the final decision.</p></div>
        <div className="applicationHeroAside"><span className="dataBadge dataBadgeWarm">{data.dataMode} workflow</span><strong>{data.packets.length}</strong><small>packets in this workspace</small></div>
      </section>

      <div className="safetyBanner" role="note"><span className="safetyIcon" aria-hidden="true">✓</span><div><strong>Candidate control is required</strong><p>Telos never stores job-board passwords, bypasses CAPTCHA or anti-bot controls, or submits to unsupported destinations. External packets stay ready-to-submit until you complete the guided step.</p></div></div>

      {error ? <p className="formAlert error" role="alert">{error}</p> : null}
      {notice ? <p className="formAlert success" role="status">{notice}</p> : null}

      <div className="applicationGrid">
        <div className="applicationMainColumn">
          <section className="card applicationStepCard" aria-labelledby="select-role-title">
            <div className="sectionHeading"><div><p className="stepLabel">01 / Select a match</p><h3 id="select-role-title">Choose the role you want to prepare</h3><p>Packet contents stay scoped to the candidate and the selected employer context.</p></div><span className="stepNumber">1</span></div>
            <div className="applicationJobList">{data.jobs.map((job) => {
              const packet = data.packets.find((item) => item.jobId === job.id);
              return <article key={job.id} className={`applicationJobCard ${job.id === selectedJobId ? "selected" : ""}`}><div className="jobCardTop"><div><span className="companyMark">{job.employer.slice(0, 1)}</span><div><h4>{job.title}</h4><p>{job.employer} · {job.location}</p></div></div>{packet ? <span className={`statusBadge status-${packet.status}`}>{statusLabels[packet.status]}</span> : null}</div><div className="jobTags"><span>{job.workMode}</span><span>{job.level}</span><span>{job.source.replace("demo ", "")}</span></div><p className="applicationJobSalary">${job.salaryMin.toLocaleString()} - ${job.salaryMax.toLocaleString()}</p><div className="buttonRow"><button type="button" className={job.id === selectedJobId ? "primaryButton" : "secondaryButton"} onClick={() => { setSelectedJobId(job.id); if (packet) setSelectedPacketId(packet.id); }}>{packet ? "Open packet" : "Select role"}</button>{!packet ? <button type="button" className="primaryButton" disabled={Boolean(busy)} onClick={() => void act({ action: "create-packet", candidateId: role === "candidate" ? data.candidates[0]?.id : recruiterCandidate?.id, jobId: job.id }, `create-${job.id}`, "Application packet prepared for review.")}>{busy === `create-${job.id}` ? "Building..." : "Build packet"}</button> : null}</div></article>;
            })}</div>
            {data.jobs.length === 0 ? <div className="emptyState"><strong>No matched roles are available</strong><span>Refresh after your profile and resume review are complete.</span></div> : null}
          </section>

          {selectedPacket ? <section className="card applicationStepCard" aria-labelledby="packet-review-title">
            <div className="sectionHeading"><div><p className="stepLabel">02 / Review packet</p><h3 id="packet-review-title">{selectedPacket.candidateSummary.name} · {data.jobs.find((job) => job.id === selectedPacket.jobId)?.title}</h3><p>Packet version {selectedPacket.packetVersion} · updated {formatTimestamp(selectedPacket.updatedAt)}</p></div><span className={`statusBadge status-${selectedPacket.status}`}>{statusLabels[selectedPacket.status]}</span></div>
            <div className="packetStepper" aria-label="Application packet progress"><span className="complete">Packet built</span><span className={selectedPacket.status === "ready_for_review" ? "current" : "complete"}>Review</span><span className={selectedPacket.status === "approved_by_candidate" || selectedPacket.status === "submitted" ? "complete" : "pending"}>Candidate approval</span><span className={selectedPacket.status === "submitted" ? "complete" : "pending"}>{selectedPacket.destination.capability === "demo" ? "Demo submission" : "User-controlled next step"}</span></div>
            <div className="packetCards"><article><span className="packetCardLabel">Candidate summary</span><strong>{selectedPacket.candidateSummary.name}</strong><span>{selectedPacket.candidateSummary.location} · {selectedPacket.candidateSummary.email ?? "Email not added"}</span><small>Targeting {selectedPacket.candidateSummary.targetRoles.join(", ")}</small></article><article><span className="packetCardLabel">Match rationale</span><ul>{selectedPacket.matchRationale.map((item) => <li key={item}>{item}</li>)}</ul></article><article><span className="packetCardLabel">Reviewed evidence</span><ul>{selectedPacket.resumeEvidenceSummary.map((item) => <li key={item}>{item}</li>)}</ul><div className="jobTags">{selectedPacket.reviewedSkills.map((skill) => <span key={skill}>{skill}</span>)}</div></article><article><span className="packetCardLabel">Preferences and attachments</span><strong>{selectedPacket.workPreferences.join(", ")}</strong><span>{selectedPacket.salaryExpectation ? `Salary target $${selectedPacket.salaryExpectation.toLocaleString()}` : "Salary target not added"}</span><small>{selectedPacket.attachments.length ? selectedPacket.attachments.map((attachment) => attachment.fileName).join(", ") : "No document attached"}</small></article></div>

            <div className="coverLetterEditor"><div className="sectionHeading"><div><span className="packetCardLabel">Cover letter suggestion</span><h4>Grounded in known evidence</h4></div><span className="dataBadge">{selectedPacket.coverLetter?.label ?? "No version"}</span></div><p className="mutedNote">Deterministic demo generation only. Telos does not invent experience, credentials, references, legal status, salary, or availability. Candidate-edited text is saved as its own version.</p><label className="coverLetterLabel" htmlFor="cover-letter">Cover letter content<textarea id="cover-letter" value={coverText} onChange={(event) => setCoverText(event.target.value)} rows={12} disabled={Boolean(busy) || selectedPacket.status === "submitted" || selectedPacket.status === "cancelled"} /></label><div className="buttonRow"><div className="buttonGroup"><button type="button" className="secondaryButton" disabled={Boolean(busy) || selectedPacket.status === "submitted" || selectedPacket.status === "cancelled"} onClick={() => void act({ action: "regenerate-cover-letter", packetId: selectedPacket.id }, "regenerate", "Cover letter version saved.")}>Regenerate grounded draft</button><button type="button" className="secondaryButton" disabled={Boolean(busy) || !coverText.trim() || selectedPacket.status === "submitted" || selectedPacket.status === "cancelled"} onClick={() => void act({ action: "save-cover-letter", packetId: selectedPacket.id, content: coverText, label: "Candidate-edited version" }, "save-cover", "Cover letter version saved.")}>Save edits</button></div><small>Version {selectedPacket.coverLetter?.version ?? 0} · {selectedPacket.coverLetter?.source?.replaceAll("_", " ") ?? "not saved"}</small></div></div>

            <div className="approvalPanel"><div><span className="packetCardLabel">Candidate decision</span><strong>{selectedPacket.status === "approved_by_candidate" || selectedPacket.status === "submitted" ? "Approval recorded" : role === "candidate" ? "Review before you approve" : "Waiting for candidate"}</strong><p>{role === "candidate" ? "Approval records your review of this packet and the destination. You can edit the cover letter before approving." : "Recruiters can prepare packets and request approval, but cannot approve or submit on a candidate's behalf."}</p></div>{role === "candidate" && ["draft", "ready_for_review"].includes(selectedPacket.status) ? <button type="button" className="primaryButton" disabled={Boolean(busy)} onClick={() => void act({ action: "approve", packetId: selectedPacket.id, approvalSource: "candidate_review" }, "approve", "Application packet approved by candidate.")}>{busy === "approve" ? "Recording..." : "Approve this packet"}</button> : role === "recruiter" && ["draft", "ready_for_review"].includes(selectedPacket.status) ? <button type="button" className="primaryButton" disabled={Boolean(busy)} onClick={() => void act({ action: "request-approval", packetId: selectedPacket.id }, "request-approval", "Candidate approval requested.")}>{busy === "request-approval" ? "Sending..." : "Request candidate approval"}</button> : null}</div>
          </section> : <section className="card emptyState applicationEmpty"><strong>Select a matched role to start a packet</strong><span>Your one-click packet will bring together your private profile, reviewed resume evidence, job context, and a draft cover letter for review.</span></section>}

          {selectedPacket ? <section className="card applicationStepCard" aria-labelledby="submit-title"><div className="sectionHeading"><div><p className="stepLabel">03 / Complete safely</p><h3 id="submit-title">Choose the final next step</h3><p>{selectedPacket.destination.message}</p></div><span className={`capabilityPill capability-${selectedPacket.destination.capability}`}>{capabilityLabels[selectedPacket.destination.capability]}</span></div>{selectedPacket.guide ? <div className="guidePanel"><div><h4>Assisted form-fill checklist</h4><p>Known fields are mapped for your review. Protected questions and final submission stay with you.</p></div><ol>{selectedPacket.guide.checklist.map((item) => <li key={item}>{item}</li>)}</ol><div className="fieldMap">{selectedPacket.guide.fields.map((field) => <div key={field.field}><strong>{field.field.replaceAll("_", " ")}</strong><span>{field.value || "Not available"}</span><small>{field.source.replaceAll("_", " ")}{field.required ? " · required" : " · optional"}</small></div>)}</div></div> : null}<div className="buttonRow submitRow">{selectedPacket.status === "approved_by_candidate" ? <button type="button" className="primaryButton" disabled={Boolean(busy)} onClick={() => void act({ action: "submit", packetId: selectedPacket.id }, "submit", "Submission step recorded.")}>{busy === "submit" ? "Checking destination..." : selectedPacket.destination.capability === "demo" ? "Record demo submission" : "Open guided next step"}</button> : null}<span className="mutedNote">{selectedPacket.status === "submitted" ? "Submitted state is recorded with candidate approval and audit evidence." : selectedPacket.status === "approved_by_candidate" ? selectedPacket.destination.nextAction : "Candidate approval unlocks this step."}</span></div></section> : null}
        </div>

        <aside className="applicationAside">
          <section className="card" aria-labelledby="destinations-title"><div className="sectionHeading"><div><p className="eyebrow">Destination readiness</p><h3 id="destinations-title">Know what Telos can do</h3></div></div><div className="destinationList">{data.destinations.map((destination) => <article key={destination.id}><div className="destinationTitle"><span className={`readinessDot readiness-${destination.capability}`} aria-hidden="true" /><strong>{capabilityLabels[destination.capability]}</strong></div><span>{destination.label}</span><small>{destination.message}</small></article>)}</div></section>
          <section className="card" aria-labelledby="batch-title"><p className="eyebrow">Batch preparation</p><h3 id="batch-title">Review multiple packets</h3><p className="mutedNote">Select ready packets for one explicit candidate approval. The count and destination list will be shown before the action is recorded.</p><div className="batchList">{readyPackets.map((packet) => <label key={packet.id}><input type="checkbox" checked={selectedBatch.includes(packet.id)} onChange={(event) => setSelectedBatch((current) => event.target.checked ? [...current, packet.id] : current.filter((id) => id !== packet.id))} /><span><strong>{data.jobs.find((job) => job.id === packet.jobId)?.title ?? packet.jobId}</strong><small>{packet.destination.label}</small></span></label>)}</div>{readyPackets.length === 0 ? <p className="emptyState">No packets are waiting for review.</p> : role === "candidate" ? <button type="button" className="primaryButton" disabled={Boolean(busy) || selectedBatch.length === 0} onClick={() => void act({ action: "batch-approve", packetIds: selectedBatch, approvalSource: "selected_batch_review" }, "batch-approve", "Application batch approved.")}>Approve selected ({selectedBatch.length})</button> : <small className="privacyNote">Recruiters can prepare and request approval for each packet. Only the candidate can approve a batch.</small>}</section>
          <section className="card auditCard" aria-labelledby="audit-title"><div className="sectionHeading"><div><p className="eyebrow">Audit trail</p><h3 id="audit-title">Every decision stays visible</h3></div></div>{selectedPacket ? <ol className="applicationAuditList">{data.audit.filter((item) => item.applicationId === selectedPacket.applicationId).sort((a, b) => b.timestamp.localeCompare(a.timestamp)).map((item) => <li key={item.id}><span className="auditMarker" aria-hidden="true" /><div><strong>{item.action.replaceAll("_", " ")}</strong><span>{formatTimestamp(item.timestamp)}</span><small>{item.actorRole} · packet v{item.packetVersion} · {item.submissionStatus.replaceAll("_", " ")}</small></div></li>)}</ol> : <p className="emptyState">Choose a packet to see its preparation, approval, and submission record.</p>}</section>
          <section className="card privacyNote"><strong>Privacy boundary</strong><span>Candidate contact details and resume evidence are shown only in the candidate's own workspace or an authorized recruiter context. Employers see no packet through this workspace.</span></section>
        </aside>
      </div>
      {currentJob ? <span className="srOnly" aria-live="polite">Selected role: {currentJob.title}</span> : null}
    </section>
  );
}
