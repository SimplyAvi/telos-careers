import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { applicationPipelineRequestSchema } from "@/lib/contracts";
import { getRepositoryBackend, repositoryErrorResponse, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { getRuntimeConfigStatus } from "@/lib/runtime-config";
import { authErrorResponse, canRecruiterAccessApplication, canRecruiterAccessJob, getAuthSession, requireCandidateOwnership, requireRole } from "@/lib/auth";
import { getApplicationDestinationProvider, applicationDestinations } from "@/lib/application-providers";
import { approveApplicationPacket, buildApplicationPacket, createApplicationAudit, createCoverLetterSuggestion, hasCurrentCandidateApproval, saveCoverLetterVersion, updatePacketSubmission } from "@/lib/application-pipeline";
import { advanceApplication } from "@/lib/workflows";
import { newActivityOperationId, recordActivityEvent, safeErrorMessage } from "@/lib/observability";
import { validateConsentEvidence } from "@/lib/validation";
import type { Application, ApplicationPacket, AuthSession, CoverLetterVersion } from "@/types/domain";

export const dynamic = "force-dynamic";

function unavailableResponse() {
  return NextResponse.json({ error: "The assisted application pipeline is disabled in this environment", code: "application_pipeline_disabled" }, { status: 404 });
}

function notFound(resource: string, id: string) {
  return NextResponse.json({ error: `${resource} not found`, [`${resource}Id`]: id }, { status: 404 });
}

function featureEnabled(): boolean {
  return getRuntimeConfigStatus().featureFlags.applicationPipeline.enabled;
}

function recruiterOwnsApplication(session: AuthSession, application: Application | undefined, repositories: ReturnType<typeof getRepositoryBackend>["repositories"]): boolean {
  if (session.actor.role !== "recruiter" || !application) return false;
  return canRecruiterAccessApplication(session, application, repositories);
}

function visiblePacket(session: AuthSession, packet: ApplicationPacket, repositories: ReturnType<typeof getRepositoryBackend>["repositories"]): boolean {
  if (session.actor.role === "candidate") return packet.candidateId === session.actor.candidateId;
  if (session.actor.role === "recruiter") {
    const application = repositories.applications.get(packet.applicationId);
    return Boolean(application && canRecruiterAccessApplication(session, application, repositories));
  }
  return false;
}

function recruiterCanUseContext(session: AuthSession, candidateId: string, jobId: string, repositories: ReturnType<typeof getRepositoryBackend>["repositories"]): boolean {
  if (session.actor.role !== "recruiter") return false;
  const existingApplication = repositories.applications.list().find((application) => application.candidateId === candidateId && application.jobId === jobId);
  const job = repositories.jobs.get(jobId);
  return Boolean(existingApplication && canRecruiterAccessApplication(session, existingApplication, repositories) && job && canRecruiterAccessJob(session, job, repositories));
}

function terminalApplication(application: Application): boolean {
  return ["submitted", "placed", "closed"].includes(application.stage);
}

function packetView(packet: ApplicationPacket, coverLetters: CoverLetterVersion[], repositories: ReturnType<typeof getRepositoryBackend>["repositories"]) {
  const candidate = repositories.candidates.get(packet.candidateId);
  const job = repositories.jobs.get(packet.jobId);
  const coverLetter = packet.coverLetterVersionId ? coverLetters.find((item) => item.id === packet.coverLetterVersionId) : undefined;
  const guide = candidate && job ? getApplicationDestinationProvider(packet.destination).buildGuide(packet, candidate, job, candidate.resumeId ? repositories.resumes.get(candidate.resumeId) : undefined, coverLetter) : undefined;
  return { ...packet, coverLetter, guide };
}

function activity(repositories: ReturnType<typeof getRepositoryBackend>["repositories"], session: AuthSession, packet: ApplicationPacket, status: "started" | "waiting" | "success" | "warning" | "failed", technicalCode: string, title: string, message: string, nextAction: string, operationId?: string) {
  const application = repositories.applications.get(packet.applicationId);
  const associatedRecruiterId = application?.ownerId && repositories.recruiters.get(application.ownerId)?.id;
  return recordActivityEvent(repositories, {
    operationId: operationId ?? newActivityOperationId("application"),
    actor: { id: session.actor.id, role: session.actor.role },
    audience: ["candidate", ...(associatedRecruiterId ? ["recruiter" as const] : []), "admin"],
    visibility: "aggregate",
    scope: { candidateId: packet.candidateId, recruiterId: associatedRecruiterId, employerId: packet.employerId, entityId: packet.id, entityType: "application_packet" },
    operation: "application-pipeline",
    status,
    technicalCode,
    title,
    message,
    nextAction,
    retryable: status === "failed",
  });
}

function recordAudit(repositories: ReturnType<typeof getRepositoryBackend>["repositories"], packet: ApplicationPacket, session: AuthSession, action: Parameters<typeof createApplicationAudit>[3], timestamp: string, status: Parameters<typeof createApplicationAudit>[5], options?: Parameters<typeof createApplicationAudit>[6]) {
  repositories.applicationAudit.save(createApplicationAudit(packet, session.actor.id, session.actor.role, action, timestamp, status, options));
}

function candidateCanAct(session: AuthSession, packet: ApplicationPacket): boolean {
  return session.actor.role === "candidate" && session.actor.candidateId === packet.candidateId;
}

function getApplications(request: Request) {
  if (!featureEnabled()) return unavailableResponse();
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);
  const access = requireRole(session, ["candidate", "recruiter", "admin"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const packets = backend.repositories.applicationPackets.list().filter((packet) => visiblePacket(session!, packet, backend.repositories));
  if (session!.actor.role === "admin") {
    return NextResponse.json({ destinations: applicationDestinations, summary: { total: backend.repositories.applicationPackets.list().length, byStatus: Object.fromEntries([...new Set(backend.repositories.applicationPackets.list().map((packet) => packet.status))].map((status) => [status, backend.repositories.applicationPackets.list().filter((packet) => packet.status === status).length])) }, dataMode: backend.config.mode, auth: { mode: session!.mode, role: session!.actor.role }, message: "Admin oversight exposes aggregate application readiness only." });
  }
  const covers = backend.repositories.coverLetterVersions.list().filter((cover) => packets.some((packet) => packet.applicationId === cover.applicationId));
  const applications = backend.repositories.applications.list().filter((application) => session!.actor.role === "recruiter" ? recruiterOwnsApplication(session!, application, backend.repositories) : application.candidateId === session!.actor.candidateId);
  const jobs = backend.repositories.jobs.list().filter((job) => session!.actor.role === "candidate" || (session!.actor.role === "recruiter" && canRecruiterAccessJob(session!, job, backend.repositories)));
  const candidates = backend.repositories.candidates.list().filter((candidate) => session!.actor.role === "recruiter" ? applications.some((application) => application.candidateId === candidate.id) : candidate.id === session!.actor.candidateId);
  const audit = backend.repositories.applicationAudit.list().filter((item) => packets.some((packet) => packet.id === item.applicationId || packet.applicationId === item.applicationId));
  const message = backend.config.mode === "demo"
    ? "Application packets are demo records. External destinations remain user-controlled and are never auto-submitted."
    : "Application packets and audits are durable workflow records. External destinations remain user-controlled and are never auto-submitted.";
  return NextResponse.json({ packets: packets.map((packet) => packetView(packet, covers, backend.repositories)), coverLetters: covers, audit, applications, jobs, candidates, destinations: applicationDestinations, dataMode: backend.config.mode, persistence: backend.persistence, auth: { mode: session!.mode, role: session!.actor.role }, message });
}

async function postApplication(request: Request) {
  if (!featureEnabled()) return unavailableResponse();
  const body = await request.json().catch(() => null);
  const parsed = applicationPipelineRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid application pipeline action", details: parsed.error.flatten() }, { status: 400 });
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  const access = requireRole(session, ["candidate", "recruiter"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const actor = session!;
  const data = parsed.data;
  const timestamp = "occurredAt" in data ? data.occurredAt ?? new Date().toISOString() : "approvedAt" in data ? data.approvedAt ?? new Date().toISOString() : "submittedAt" in data ? data.submittedAt ?? new Date().toISOString() : new Date().toISOString();
  let activePacket: ApplicationPacket | undefined;
  try {
    if (data.action === "create-packet") {
      if (actor.actor.role === "candidate") {
        const ownership = requireCandidateOwnership(actor, data.candidateId);
        if (!ownership.allowed) { const denied = authErrorResponse(ownership); return NextResponse.json(denied.body, { status: denied.status }); }
      }
      if (actor.actor.role === "recruiter" && !recruiterCanUseContext(actor, data.candidateId, data.jobId, repositories)) return NextResponse.json({ error: "This candidate and job are outside your authorized recruiter context", code: "recruiter_context_required" }, { status: 403 });
      const candidate = repositories.candidates.get(data.candidateId);
      if (!candidate) return notFound("candidate", data.candidateId);
      const job = repositories.jobs.get(data.jobId);
      if (!job) return notFound("job", data.jobId);
      if (!job.employerId || !repositories.employers.get(job.employerId)) return NextResponse.json({ error: "This job has no unambiguous employer context", code: "employer_context_required" }, { status: 422 });
      const matchingApplications = repositories.applications.list().filter((item) => item.candidateId === candidate.id && item.jobId === job.id);
      let application = matchingApplications.find((item) => !terminalApplication(item));
      if (!application && matchingApplications.some(terminalApplication)) return NextResponse.json({ error: "A packet cannot be created for a terminal application", code: "terminal_application" }, { status: 422 });
      if (!application && actor.mode === "provider" && actor.actor.role === "candidate") return NextResponse.json({ error: "Live candidate packet creation requires an existing recruiter-owned application context", code: "live_application_context_required" }, { status: 422 });
      if (!application) {
        application = { id: `app-${candidate.id}-${job.id}`, organizationId: job.organizationId ?? actor.actor.organizationId, candidateId: candidate.id, jobId: job.id, stage: "review", appliedAt: timestamp, ownerId: actor.actor.id, notes: ["Application packet prepared from a selected job match."] } satisfies Application;
        repositories.applications.save(application);
      }
      const prior = repositories.applicationPackets.get(`packet-${application.id}`);
      if (prior) return NextResponse.json({ packet: packetView(prior, repositories.coverLetterVersions.list(), repositories), dataMode: backend.config.mode, message: "This application packet is already prepared." });
      const built = buildApplicationPacket(application, candidate, job, candidate.resumeId ? repositories.resumes.get(candidate.resumeId) : undefined, timestamp);
      repositories.applicationPackets.save(built.packet);
      repositories.coverLetterVersions.save(built.coverLetter);
      recordAudit(repositories, built.packet, actor, "prepared", timestamp, "not_started");
      activity(repositories, actor, built.packet, "success", "application_packet_prepared", "Application packet ready for review", "Your application packet is prepared with reviewed profile, resume evidence, and job-match context.", "Review the packet and cover letter before approval.");
      return NextResponse.json({ packet: packetView(built.packet, [built.coverLetter], repositories), dataMode: backend.config.mode, persistence: backend.persistence, message: "Application packet prepared for review." }, { status: 201 });
    }

    const packetId = "packetId" in data ? data.packetId : undefined;
    const packet = packetId ? repositories.applicationPackets.get(packetId) : undefined;
    activePacket = packet;
    if (packetId && !packet) return notFound("packet", packetId);
    if (packet && !visiblePacket(actor, packet, repositories)) return NextResponse.json({ error: "This packet is outside your authorized candidate or recruiter context", code: "authorized_context_required" }, { status: 403 });

    if (data.action === "batch-approve") {
      if (actor.actor.role !== "candidate") return NextResponse.json({ error: "Only a candidate can approve an application batch", code: "candidate_approval_required" }, { status: 403 });
      const selected = [...new Set(data.packetIds)].map((id) => repositories.applicationPackets.get(id));
      if (selected.some((item) => !item)) return NextResponse.json({ error: "One or more selected packets were not found", code: "unknown_packet" }, { status: 404 });
      if (selected.some((item) => !candidateCanAct(actor, item!))) return NextResponse.json({ error: "Batch approval can include only your own packets", code: "candidate_ownership_required" }, { status: 403 });
      if (selected.some((item) => !["draft", "ready_for_review"].includes(item!.status))) return NextResponse.json({ error: "Every selected packet must be ready for review", code: "packet_not_ready" }, { status: 422 });
      const approved = selected.map((item) => approveApplicationPacket(item!, data.approvalSource, timestamp));
      approved.forEach((item) => {
        repositories.applicationPackets.save(item);
        const application = repositories.applications.get(item.applicationId);
        if (application) repositories.applications.save({ ...application, consentStatus: "granted", consentSource: "application_packet_batch_approval", consentActor: actor.actor.id, consentAt: timestamp, consentReason: "Candidate approved the selected application batch." });
        recordAudit(repositories, item, actor, "batch_approved", timestamp, "ready_to_submit", { approvalSource: data.approvalSource });
        activity(repositories, actor, item, "success", "application_batch_approved", "Application batch approved", "The selected application packets have candidate approval recorded.", "Review the destination list and submit only through supported paths.");
      });
      return NextResponse.json({ packets: approved, approvedCount: approved.length, destinations: approved.map((item) => ({ packetId: item.id, destination: item.destination })), dataMode: backend.config.mode, message: `${approved.length} application packet${approved.length === 1 ? "" : "s"} approved.` });
    }

    if (!packet) return NextResponse.json({ error: "A packet is required for this action" }, { status: 400 });
    if (data.action === "save-cover-letter" || data.action === "regenerate-cover-letter") {
      if (["submitted", "cancelled"].includes(packet.status)) return NextResponse.json({ error: "Submitted and cancelled packets cannot be edited", code: "terminal_packet" }, { status: 422 });
      const candidate = repositories.candidates.get(packet.candidateId);
      const job = repositories.jobs.get(packet.jobId);
      if (!candidate || !job) return NextResponse.json({ error: "Packet context is no longer available" }, { status: 404 });
      const resume = candidate.resumeId ? repositories.resumes.get(candidate.resumeId) : undefined;
      const content = data.action === "save-cover-letter" ? data.content : createCoverLetterSuggestion(candidate, job, resume, packet.matchRationale).content;
      const saved = saveCoverLetterVersion(packet, content, data.action === "save-cover-letter" ? data.label : undefined, data.action === "save-cover-letter" ? "candidate_edited" : "deterministic_demo", repositories.coverLetterVersions.list(), timestamp);
      repositories.applicationPackets.save(saved.packet);
      repositories.coverLetterVersions.save(saved.coverLetter);
      recordAudit(repositories, saved.packet, actor, "cover_letter_saved", timestamp, saved.packet.submissionStatus);
      activity(repositories, actor, saved.packet, "success", "application_cover_letter_saved", "Cover letter version saved", "A cover letter version is saved for candidate review.", "Review the wording and approve the packet when ready.");
      return NextResponse.json({ packet: packetView(saved.packet, repositories.coverLetterVersions.list(), repositories), coverLetter: saved.coverLetter, dataMode: backend.config.mode, message: "Cover letter version saved." });
    }
    if (data.action === "request-approval") {
      if (actor.actor.role !== "recruiter") return NextResponse.json({ error: "Recruiters can request approval; candidates approve their own packets", code: "candidate_approval_required" }, { status: 403 });
      if (!["draft", "ready_for_review"].includes(packet.status)) return NextResponse.json({ error: "Only a packet ready for review can be sent for approval" }, { status: 422 });
      repositories.applicationPackets.save({ ...packet, status: "ready_for_review", updatedAt: timestamp });
      recordAudit(repositories, packet, actor, "approval_requested", timestamp, packet.submissionStatus, { approvalSource: "recruiter_request" });
      activity(repositories, actor, packet, "waiting", "application_approval_requested", "Candidate approval is waiting", "A candidate must review and approve this packet before any submission can be recorded.", "Open the packet, review the details, and approve or edit it.");
      return NextResponse.json({ packet: { ...packet, status: "ready_for_review" }, dataMode: backend.config.mode, message: "Candidate approval requested." });
    }
    if (data.action === "approve") {
      if (!candidateCanAct(actor, packet)) return NextResponse.json({ error: "Only the candidate can approve this application packet", code: "candidate_approval_required" }, { status: 403 });
      const approved = approveApplicationPacket(packet, data.approvalSource, timestamp);
      repositories.applicationPackets.save(approved);
      const application = repositories.applications.get(packet.applicationId);
      if (application) repositories.applications.save({ ...application, consentStatus: "granted", consentSource: "application_packet_approval", consentActor: actor.actor.id, consentAt: timestamp, consentReason: "Candidate approved this application packet." });
      recordAudit(repositories, approved, actor, "approved", timestamp, "ready_to_submit", { approvalSource: data.approvalSource });
      activity(repositories, actor, approved, "success", "application_packet_approved", "Application packet approved", "Candidate approval is recorded for this application packet.", "Review the destination readiness before submitting.");
      return NextResponse.json({ packet: approved, dataMode: backend.config.mode, message: "Application packet approved by candidate." });
    }
    if (data.action === "submit" || data.action === "retry") {
      if (!hasCurrentCandidateApproval(packet)) return NextResponse.json({ error: "Candidate approval is required for this exact packet and cover-letter version", code: "candidate_approval_required" }, { status: 422 });
      if (data.action === "submit" && packet.status !== "approved_by_candidate") return NextResponse.json({ error: "A failed packet must use retry when the failure is retryable", code: "retry_required" }, { status: 422 });
      if (data.action === "retry" && !(packet.status === "failed" && packet.retryable)) return NextResponse.json({ error: "Only retryable failed submissions can be retried", code: "retry_not_available" }, { status: 422 });
      const application = repositories.applications.get(packet.applicationId);
      if (!application) return NextResponse.json({ error: "application not found", applicationId: packet.applicationId }, { status: 404 });
      if (validateConsentEvidence(application).length > 0) return NextResponse.json({ error: "Current candidate consent evidence is required before submission", code: "candidate_consent_required" }, { status: 422 });
      const provider = getApplicationDestinationProvider(packet.destination);
      const result = provider.submit(packet);
      const updated = updatePacketSubmission(packet, result.status, timestamp, result.status === "failed" ? result.message : undefined, result.retryable);
      repositories.applicationPackets.save(updated);
      if (result.status === "submitted") {
        const application = repositories.applications.get(packet.applicationId);
        const job = repositories.jobs.get(packet.jobId);
        if (application && job?.employerId && application.stage !== "submitted" && application.stage !== "placed") {
          const authorization = { reason: application.consentReason ?? "Candidate approved application packet submission", actor: packet.candidateId, timestamp: application.consentAt ?? timestamp, consentSource: application.consentSource ?? "application_packet_approval" };
          const next = advanceApplication(application, "submitted", authorization, timestamp);
          repositories.applications.save(next);
          if (!repositories.submissions.list().some((item) => item.applicationId === application.id)) repositories.submissions.save({ id: `submission-${application.id}-${job.employerId}`, applicationId: application.id, employerId: job.employerId, consentAt: next.consentAt, submittedAt: timestamp, status: "submitted", reason: authorization.reason });
        }
        recordAudit(repositories, updated, actor, "submitted", timestamp, "submitted");
        activity(repositories, actor, updated, "success", "application_submission_completed", "Application submitted", backend.config.mode === "demo" ? "A labeled demo submission was recorded after candidate approval." : "A durable workflow submission record was recorded after candidate approval; no live job-board submission occurred.", "Review the submission audit and wait for employer activity.");
      } else if (result.status === "failed") {
        recordAudit(repositories, updated, actor, "failed", timestamp, "failed", { failureReason: result.message, retryable: result.retryable });
        activity(repositories, actor, updated, "failed", "application_submission_failed", "Application submission failed", "The destination did not accept the application through the available path.", result.retryable ? "Retry after confirming the destination is ready." : "Review the failure and use the destination's official process.");
      } else {
        recordAudit(repositories, updated, actor, "submission_attempted", timestamp, "ready_to_submit");
        activity(repositories, actor, updated, "waiting", "application_submission_ready", "Application is ready to submit", "This destination needs a user-controlled step; Telos did not submit the application.", "Complete the guided next action in the destination site.");
      }
      const candidate = repositories.candidates.get(updated.candidateId)!;
      const guide = provider.buildGuide(updated, candidate, repositories.jobs.get(updated.jobId)!, candidate.resumeId ? repositories.resumes.get(candidate.resumeId) : undefined, repositories.coverLetterVersions.get(updated.coverLetterVersionId ?? ""));
      return NextResponse.json({ packet: updated, guide, submission: result, dataMode: backend.config.mode, message: result.message });
    }
    if (data.action === "cancel") {
      if (packet.status === "submitted") return NextResponse.json({ error: "A submitted packet cannot be cancelled" }, { status: 422 });
      const cancelled = updatePacketSubmission({ ...packet, status: "cancelled" }, "cancelled", timestamp);
      repositories.applicationPackets.save(cancelled);
      recordAudit(repositories, cancelled, actor, "cancelled", timestamp, "cancelled");
      activity(repositories, actor, cancelled, "success", "application_packet_cancelled", "Application packet cancelled", "The application packet is cancelled and no submission was made.", "Create a new packet if you want to revisit this role.");
      return NextResponse.json({ packet: cancelled, dataMode: backend.config.mode, message: "Application packet cancelled." });
    }
    return NextResponse.json({ error: "Unsupported application pipeline action" }, { status: 400 });
  } catch (error) {
    const unavailable = repositoryErrorResponse(error);
    if (unavailable) return unavailable;
    if (activePacket) activity(repositories, actor, activePacket, "failed", "application_submission_failed", "Application submission failed", "The application could not be submitted through the available demo path.", "Review the failure state and retry when the destination is ready.");
    return NextResponse.json({ error: safeErrorMessage(error, "Application pipeline action rejected") }, { status: 422 });
  }
}

export const GET = guarded("GET /api/applications", withRepositoryErrorBoundary(getApplications));
export const POST = guarded("POST /api/applications", withRepositoryErrorBoundary(postApplication));
