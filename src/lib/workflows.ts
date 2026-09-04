import type { Application, EventFollowUp, PipelineStage, RSVP } from "@/types/domain";

export const pipelineStages: PipelineStage[] = ["new", "review", "consent", "submitted", "interview", "offer", "placed", "closed"];

export function advanceApplication(application: Application, next: PipelineStage): Application {
  if (next === "submitted" && application.stage !== "consent") throw new Error("Candidate consent is required before submission");
  if (pipelineStages.indexOf(next) < pipelineStages.indexOf(application.stage)) throw new Error("Pipeline cannot move backwards");
  return { ...application, stage: next };
}

export function rsvpToEvent(eventId: string, candidateId: string, existing: RSVP[] = []): RSVP {
  const prior = existing.find((rsvp) => rsvp.eventId === eventId && rsvp.candidateId === candidateId);
  return prior ? { ...prior, status: "going" } : { id: `rsvp-${eventId}-${candidateId}`, eventId, candidateId, status: "going", checkedIn: false };
}

export function createFollowUps(eventId: string, contactIds: string[], dueAt: string): EventFollowUp[] {
  return contactIds.map((contactId) => ({ id: `followup-${eventId}-${contactId}`, eventId, contactId, contactType: "candidate", dueAt, channel: "email", status: "open" }));
}
