import type { Application, AuthorizedSubmission, EventAttendee, EventFollowUp, EventOutcome, FollowUpTask, Interview, PipelineStage, PipelineSummary, Placement, RSVP } from "@/types/domain";
import { assertValidConsentEvidence, assertValidDateTime, validateConsentEvidence } from "@/lib/validation";

export const pipelineStages: PipelineStage[] = ["new", "review", "consent", "submitted", "interview", "offer", "placed", "closed"];
const isValidAuditTimestamp = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return false;
  const date = new Date(value);
  const canonical = value.includes(".") ? value : value.replace("Z", ".000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString() === canonical;
};

export function advanceApplication(application: Application, next: PipelineStage, authorization?: AuthorizedSubmission, transitionAt = new Date().toISOString()): Application {
  const currentIndex = pipelineStages.indexOf(application.stage);
  const nextIndex = pipelineStages.indexOf(next);
  if (nextIndex < currentIndex) throw new Error("Pipeline cannot move backwards");
  if (nextIndex === currentIndex) return application;
  if (next === "submitted" && application.stage !== "consent" && !authorization) throw new Error("Candidate consent is required before submission");
  if (nextIndex !== currentIndex + 1) {
    if (application.stage !== "review" || next !== "submitted") throw new Error("Pipeline stages must advance sequentially");
    if (!authorization || [authorization.reason, authorization.actor, authorization.timestamp, authorization.consentSource].some((value) => typeof value !== "string" || !value.trim()) || authorization.actor !== application.candidateId || !isValidAuditTimestamp(authorization.timestamp) || !isValidAuditTimestamp(transitionAt) || Date.parse(authorization.timestamp) > Date.parse(transitionAt)) {
      throw new Error("Skipped submission requires an auditable authorization");
    }
    return { ...application, stage: next, authorizedSubmission: authorization };
  }
  if (next === "submitted" && validateConsentEvidence(application, transitionAt).length > 0) {
    throw new Error("Explicit candidate consent is required before submission");
  }
  if (next === "submitted") {
    const recordedAuthorization = authorization ?? {
      reason: "Candidate consent authorized employer submission",
      actor: application.consentActor!,
      timestamp: application.consentAt!,
      consentSource: application.consentSource!,
    };
    if (recordedAuthorization.actor !== application.candidateId || recordedAuthorization.timestamp !== application.consentAt || recordedAuthorization.consentSource !== application.consentSource) {
      throw new Error("Submission authorization must match candidate consent evidence");
    }
    return { ...application, stage: next, authorizedSubmission: recordedAuthorization };
  }
  return { ...application, stage: next };
}

export function requestCandidateConsent(application: Application): Application {
  if (application.stage !== "review") throw new Error("Consent can be requested only after candidate review");
  return { ...application, stage: "consent", consentStatus: "requested" };
}

export function recordCandidateConsent(application: Application, consentSource: string, consentAt: string, reason: string, transitionAt = new Date().toISOString()): Application {
  if (application.stage !== "consent") throw new Error("Candidate consent can be recorded only after a consent request");
  if (!reason.trim()) throw new Error("Consent reason is required");
  const updated = { ...application, consentStatus: "granted" as const, consentSource: consentSource.trim(), consentActor: application.candidateId, consentAt, consentReason: reason.trim() };
  assertValidConsentEvidence(updated, transitionAt);
  return updated;
}

export function createApplicationFollowUp(application: Application, contactId: string, contactType: FollowUpTask["contactType"], dueAt: string, channel: FollowUpTask["channel"], note: string, createdBy: string, createdAt = new Date().toISOString(), existingTaskIds: string[] = [], requestedId?: string): FollowUpTask {
  assertValidDateTime(dueAt, "Follow-up dueAt");
  assertValidDateTime(createdAt, "Follow-up createdAt");
  if (!note.trim()) throw new Error("Follow-up note is required");
  const baseId = requestedId ?? `task-${application.id}-${contactType}-${contactId}`;
  const usedIds = new Set(existingTaskIds);
  let id = baseId;
  let suffix = 2;
  while (usedIds.has(id)) id = `${baseId}-${suffix++}`;
  return { id, applicationId: application.id, contactId, contactType, dueAt, channel, status: "open", note: note.trim(), createdBy, createdAt };
}

export function rsvpToEvent(eventId: string, candidateId: string, existing: RSVP[] = []): RSVP {
  const prior = existing.find((rsvp) => rsvp.eventId === eventId && rsvp.candidateId === candidateId);
  return prior ? { ...prior, status: "going" } : { id: `rsvp-${eventId}-${candidateId}`, eventId, candidateId, status: "going", checkedIn: false };
}

export function createFollowUps(eventId: string, contacts: Array<{ contactId: string; contactType: EventFollowUp["contactType"] }>, dueAt: string): EventFollowUp[] {
  const uniqueContacts = new Map(contacts.map((contact) => [`${contact.contactType}:${contact.contactId}`, contact]));
  return [...uniqueContacts.values()].map(({ contactId, contactType }) => ({ id: `followup-${eventId}-${contactType}-${contactId}`, eventId, contactId, contactType, dueAt, channel: "email", status: "open" }));
}

const nextActionByStage: Partial<Record<PipelineStage, string>> = {
  new: "Review candidate profile",
  review: "Request explicit consent before submission",
  consent: "Confirm consent evidence and submit to employer",
  submitted: "Coordinate interview availability",
  interview: "Capture interview outcome",
  offer: "Confirm offer and start date",
  placed: "Track guarantee period and invoice",
};

export function summarizePipeline(applications: Application[]): PipelineSummary {
  const counts = Object.fromEntries(pipelineStages.map((stage) => [stage, 0])) as Record<PipelineStage, number>;
  applications.forEach((application) => { counts[application.stage] += 1; });
  return {
    counts,
    total: applications.length,
    active: applications.filter((application) => !["closed", "placed"].includes(application.stage)).length,
    nextActions: applications
      .filter((application) => nextActionByStage[application.stage])
      .map((application) => ({ applicationId: application.id, stage: application.stage, action: nextActionByStage[application.stage]! })),
  };
}

export function summarizeEventOutcome(eventId: string, attendees: EventAttendee[], interviews: Pick<Interview, "eventId">[], placements: Pick<Placement, "eventId">[]): EventOutcome {
  const eventAttendees = attendees.filter((attendee) => attendee.eventId === eventId);
  return {
    eventId,
    attendeeCount: eventAttendees.length,
    employerLeads: eventAttendees.filter((attendee) => attendee.contactType === "employer" && attendee.tags.includes("lead")).length,
    candidateReferrals: eventAttendees.filter((attendee) => attendee.contactType === "candidate" && attendee.tags.includes("referral")).length,
    interviewsScheduled: interviews.filter((interview) => interview.eventId === eventId).length,
    placementsAttributed: placements.filter((placement) => placement.eventId === eventId).length,
  };
}

export function tagAttendee(attendee: EventAttendee, tag: string): EventAttendee {
  const normalizedTag = tag.trim().toLowerCase();
  if (!normalizedTag) throw new Error("Attendee tag must not be empty");
  return attendee.tags.includes(normalizedTag) ? attendee : { ...attendee, tags: [...attendee.tags, normalizedTag] };
}
