import type { Application, AuthorizedSubmission, EventFollowUp, PipelineStage, RSVP } from "@/types/domain";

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
    if (!authorization || [authorization.reason, authorization.actor, authorization.timestamp, authorization.consentSource].some((value) => typeof value !== "string" || !value.trim()) || !isValidAuditTimestamp(authorization.timestamp) || !isValidAuditTimestamp(transitionAt) || Date.parse(authorization.timestamp) > Date.parse(transitionAt)) {
      throw new Error("Skipped submission requires an auditable authorization");
    }
    return { ...application, stage: next, authorizedSubmission: authorization };
  }
  if (next === "submitted" && (application.consentStatus !== "granted" || !application.consentSource?.trim() || !application.consentActor?.trim() || !application.consentAt || !isValidAuditTimestamp(application.consentAt) || !isValidAuditTimestamp(transitionAt) || Date.parse(application.consentAt) > Date.parse(transitionAt))) {
    throw new Error("Explicit candidate consent is required before submission");
  }
  return { ...application, stage: next };
}

export function rsvpToEvent(eventId: string, candidateId: string, existing: RSVP[] = []): RSVP {
  const prior = existing.find((rsvp) => rsvp.eventId === eventId && rsvp.candidateId === candidateId);
  return prior ? { ...prior, status: "going" } : { id: `rsvp-${eventId}-${candidateId}`, eventId, candidateId, status: "going", checkedIn: false };
}

export function createFollowUps(eventId: string, contacts: Array<{ contactId: string; contactType: EventFollowUp["contactType"] }>, dueAt: string): EventFollowUp[] {
  return contacts.map(({ contactId, contactType }) => ({ id: `followup-${eventId}-${contactId}`, eventId, contactId, contactType, dueAt, channel: "email", status: "open" }));
}
