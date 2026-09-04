import type { Application, AuthorizedSubmission, EventFollowUp, PipelineStage, RSVP } from "@/types/domain";

export const pipelineStages: PipelineStage[] = ["new", "review", "consent", "submitted", "interview", "offer", "placed", "closed"];

export function advanceApplication(application: Application, next: PipelineStage, authorization?: AuthorizedSubmission): Application {
  const currentIndex = pipelineStages.indexOf(application.stage);
  const nextIndex = pipelineStages.indexOf(next);
  if (nextIndex < currentIndex) throw new Error("Pipeline cannot move backwards");
  if (nextIndex === currentIndex) return application;
  if (next === "submitted" && application.stage !== "consent" && !authorization) throw new Error("Candidate consent is required before submission");
  if (nextIndex !== currentIndex + 1) {
    if (application.stage !== "review" || next !== "submitted") throw new Error("Pipeline stages must advance sequentially");
    if (!authorization || [authorization.reason, authorization.actor, authorization.timestamp, authorization.consentSource].some((value) => typeof value !== "string" || !value.trim()) || Number.isNaN(Date.parse(authorization.timestamp))) {
      throw new Error("Skipped submission requires an auditable authorization");
    }
    return { ...application, stage: next, authorizedSubmission: authorization };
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
