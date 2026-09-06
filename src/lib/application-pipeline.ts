import { randomUUID } from "node:crypto";
import { rankJobs } from "@/lib/matching";
import { assertValidDateTime } from "@/lib/validation";
import { getApplicationDestination } from "@/lib/application-providers";
import type {
  Application,
  ApplicationApprovalSource,
  ApplicationAuditRecord,
  ApplicationPacket,
  ApplicationSubmissionStatus,
  CandidateProfile,
  CoverLetterVersion,
  JobPosting,
  Resume,
} from "@/types/domain";

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function createCoverLetterSuggestion(candidate: CandidateProfile, job: JobPosting, resume?: Resume, rationale: string[] = []): Omit<CoverLetterVersion, "id" | "applicationId" | "version" | "createdAt" | "updatedAt"> {
  const evidence = unique([...(resume?.skills ?? []), ...candidate.skills]);
  const matched = unique(job.requiredSkills.filter((skill) => evidence.some((item) => item.toLowerCase() === skill.toLowerCase())));
  const evidencePhrase = evidence.length > 0 ? evidence.slice(0, 5).join(", ") : "the skills documented in my profile";
  const alignment = matched.length > 0
    ? `My documented experience includes ${matched.join(", ")}, which aligns with the role requirements.`
    : "I would welcome the opportunity to discuss how my documented skills align with the role requirements.";
  const rationaleLine = rationale[0] ? `The role is a thoughtful match for my goals because ${rationale[0].toLowerCase()}.` : "I am interested in learning more about the role and its expectations.";
  return {
    label: "Deterministic demo suggestion",
    source: "deterministic_demo",
    evidence,
    content: [
      `Dear ${job.employer} hiring team,`,
      "",
      `I am interested in the ${job.title} opportunity at ${job.employer}. My profile documents skills in ${evidencePhrase}.`,
      alignment,
      rationaleLine,
      `I am targeting ${candidate.targetRoles?.join(" and ") ?? candidate.targetTitle} roles and am open to ${candidate.workModes.join(", ")} work. I would be glad to discuss the role and the documented skills I can bring to your team.`,
      "",
      "Thank you for your consideration.",
      candidate.name,
    ].join("\n"),
  };
}

export function buildApplicationPacket(application: Application, candidate: CandidateProfile, job: JobPosting, resume: Resume | undefined, createdAt = new Date().toISOString()): { packet: ApplicationPacket; coverLetter: CoverLetterVersion } {
  assertValidDateTime(createdAt, "Application packet createdAt");
  if (!job.employerId) throw new Error("An employer is required for application packet creation");
  const destination = getApplicationDestination(job);
  const match = rankJobs(candidate, [job])[0];
  const rationale = match?.explanation ?? ["This role was selected from the available job matches."];
  const evidence = unique(resume?.skills?.length ? resume.skills : candidate.skills);
  const packetId = `packet-${application.id}`;
  const coverId = `${packetId}-cover-1`;
  const suggestion = createCoverLetterSuggestion(candidate, job, resume, rationale);
  const coverLetter: CoverLetterVersion = { id: coverId, applicationId: application.id, version: 1, ...suggestion, createdAt, updatedAt: createdAt };
  const packet: ApplicationPacket = {
    id: packetId,
    applicationId: application.id,
    candidateId: candidate.id,
    jobId: job.id,
    employerId: job.employerId,
    packetVersion: 1,
    status: "ready_for_review",
    destination,
    candidateSummary: { name: candidate.name, email: candidate.email, location: candidate.location, targetRoles: candidate.targetRoles ?? [candidate.targetTitle] },
    resumeEvidenceSummary: evidence.length > 0 ? evidence.map((skill) => `Resume/profile evidence includes ${skill}.`) : ["No resume skills are reviewed yet; review the profile before relying on this packet."],
    reviewedSkills: unique(candidate.skills),
    workPreferences: candidate.workModes,
    salaryExpectation: candidate.salaryTarget || undefined,
    matchRationale: rationale,
    attachments: resume ? [{ kind: "resume", fileName: resume.fileName, source: resume.source === "demo" ? "demo" : "profile", included: true }] : [],
    coverLetterVersionId: coverId,
    submissionStatus: "not_started",
    retryable: false,
    createdAt,
    updatedAt: createdAt,
  };
  return { packet, coverLetter };
}

export function saveCoverLetterVersion(packet: ApplicationPacket, content: string, label: string | undefined, source: CoverLetterVersion["source"], existingVersions: CoverLetterVersion[], updatedAt = new Date().toISOString()): { packet: ApplicationPacket; coverLetter: CoverLetterVersion } {
  assertValidDateTime(updatedAt, "Cover letter updatedAt");
  if (["submitted", "cancelled"].includes(packet.status)) throw new Error("Terminal application packets cannot be edited");
  const cleanContent = content.trim();
  if (!cleanContent) throw new Error("Cover letter content is required");
  const version = Math.max(0, ...existingVersions.filter((item) => item.applicationId === packet.applicationId).map((item) => item.version)) + 1;
  const coverLetter: CoverLetterVersion = {
    id: `${packet.id}-cover-${version}`,
    applicationId: packet.applicationId,
    version,
    label: label?.trim() || (source === "candidate_edited" ? "Candidate-edited version" : "Regenerated demo suggestion"),
    content: cleanContent,
    source,
    evidence: packet.reviewedSkills,
    createdAt: updatedAt,
    updatedAt,
  };
  return { packet: { ...packet, packetVersion: packet.packetVersion + 1, coverLetterVersionId: coverLetter.id, status: "ready_for_review", submissionStatus: "not_started", failureReason: undefined, retryable: false, approvedPacketVersion: undefined, approvedCoverLetterVersionId: undefined, approvedDestinationId: undefined, updatedAt }, coverLetter };
}

export function approveApplicationPacket(packet: ApplicationPacket, source: ApplicationApprovalSource, approvedAt = new Date().toISOString()): ApplicationPacket {
  assertValidDateTime(approvedAt, "Application approval timestamp");
  if (!packet.coverLetterVersionId) throw new Error("A cover letter version is required before approval");
  if (!["draft", "ready_for_review"].includes(packet.status)) throw new Error("Only a packet ready for review can be approved");
  return { ...packet, status: "approved_by_candidate", submissionStatus: "ready_to_submit", approvedPacketVersion: packet.packetVersion, approvedCoverLetterVersionId: packet.coverLetterVersionId, approvedDestinationId: packet.destination.id, updatedAt: approvedAt };
}

export function hasCurrentCandidateApproval(packet: ApplicationPacket): boolean {
  return ["approved_by_candidate", "failed"].includes(packet.status) &&
    packet.approvedPacketVersion === packet.packetVersion &&
    packet.approvedCoverLetterVersionId === packet.coverLetterVersionId &&
    packet.approvedDestinationId === packet.destination.id;
}

export function updatePacketSubmission(packet: ApplicationPacket, status: ApplicationSubmissionStatus, updatedAt = new Date().toISOString(), failureReason?: string, retryable = false): ApplicationPacket {
  assertValidDateTime(updatedAt, "Application submission timestamp");
  const nextStatus = status === "submitted" ? "submitted" : status === "failed" ? "failed" : status === "ready_to_submit" && hasCurrentCandidateApproval(packet) ? "approved_by_candidate" : packet.status;
  return { ...packet, status: nextStatus, submissionStatus: status, failureReason, retryable, updatedAt };
}

export function createApplicationAudit(packet: ApplicationPacket, actorId: string, actorRole: ApplicationAuditRecord["actorRole"], action: ApplicationAuditRecord["action"], timestamp: string, submissionStatus: ApplicationSubmissionStatus, options: { approvalSource?: ApplicationApprovalSource; failureReason?: string; retryable?: boolean } = {}): ApplicationAuditRecord {
  assertValidDateTime(timestamp, "Application audit timestamp");
  if (!packet.employerId) throw new Error("An employer is required for application audit records");
  return {
    id: `application-audit-${randomUUID().replaceAll("-", "").slice(0, 20)}`,
    applicationId: packet.applicationId,
    candidateId: packet.candidateId,
    jobId: packet.jobId,
    employerId: packet.employerId,
    destinationId: packet.destination.id,
    packetVersion: packet.packetVersion,
    coverLetterVersion: packet.coverLetterVersionId,
    actorId,
    actorRole,
    timestamp,
    action,
    approvalSource: options.approvalSource,
    submissionStatus,
    failureReason: options.failureReason,
    retryable: Boolean(options.retryable),
  };
}

export function packetForApplication(application: Application, candidate: CandidateProfile, job: JobPosting, resume: Resume | undefined, createdAt?: string) {
  return buildApplicationPacket(application, candidate, job, resume, createdAt);
}
